import { Inject, Injectable } from '@nestjs/common';
import type {
  AdminLookRequest,
  AdminLookRequestList,
  LookRequestCreate,
  LookRequestCreated,
  LookRequestStatus,
} from '@tatva/contracts';
import { screenContact } from '@tatva/core';
import type { DbHandle } from '@tatva/db';
import { sql, type SQL } from 'drizzle-orm';
import type { StaffActor, UserActor } from '../../common/access/current-user.decorator';
import { AuditService } from '../../common/audit/audit.service';
import type { Tx } from '../../common/database/transaction';
import { ApiError } from '../../common/errors/api-error';
import {
  IdempotencyService,
  type IdempotentResult,
} from '../../common/idempotency/idempotency.service';
import { DB } from '../../infra/infra.module';
import { FeatureFlagsService } from '../settings/feature-flags.service';

const LIST_MAX = 200;
const iso = (d: string | Date) => new Date(d).toISOString();

interface Row extends Omit<AdminLookRequest, 'member'> {
  user_id: string;
  member_name: string | null;
}

/**
 * INT-03 FR-8: what a homeowner needs when nobody fits their look, kept for staff. No professional
 * is told and nothing is sent to one. The note may hold no contact details; staff reach the member
 * through the person record, which has its own access reason and audit.
 */
@Injectable()
export class LookRequestsService {
  constructor(
    @Inject(DB) private readonly db: DbHandle,
    private readonly flags: FeatureFlagsService,
    private readonly idempotency: IdempotencyService,
    private readonly audit: AuditService,
  ) {}

  async create(
    actor: UserActor,
    body: LookRequestCreate,
    key: string | undefined,
  ): Promise<IdempotentResult<LookRequestCreated>> {
    await this.flags.assertOn('mvx_look_search');
    if (body.note && screenContact(body.note) !== null) throw new ApiError('BLOCKED_TEXT');
    const styleIds = [...new Set(body.style_ids)];
    return this.db.db.transaction((tx) =>
      this.idempotency.run(
        tx,
        { userId: actor.userId, scope: 'POST /discovery/look-requests', key, body },
        async () => {
          const ids = sql`${`{${styleIds.join(',')}}`}::uuid[]`;
          const [known] = (await tx.execute(
            sql`SELECT count(*)::int AS n FROM styles WHERE id = ANY(${ids})`,
          )) as unknown as { n: number }[];
          if (known!.n !== styleIds.length)
            throw new ApiError('VALIDATION_FAILED', { field: 'style_ids', rule: 'unknown' });
          if (body.trade) {
            const [trade] = (await tx.execute(
              sql`SELECT 1 FROM categories WHERE slug = ${body.trade}`,
            )) as unknown as unknown[];
            if (!trade)
              throw new ApiError('VALIDATION_FAILED', { field: 'trade', rule: 'unknown' });
          }
          const [row] = (await tx.execute(sql`
            INSERT INTO look_requests (user_id, style_ids, trade, budget_band, city, note)
            VALUES (${actor.userId}, ${ids}, ${body.trade ?? null}, ${body.budget_band ?? null}, ${body.city ?? null},
                    ${body.note ?? null})
            RETURNING id`)) as unknown as { id: string }[];
          const id = row!.id;
          return { status: 201, resourceType: 'look_request', resourceId: id, body: { id } };
        },
        (_type, id) => Promise.resolve({ id }),
      ),
    );
  }

  private async rows(runner: Pick<Tx, 'execute'>, where: SQL): Promise<AdminLookRequest[]> {
    const rows = (await runner.execute(sql`
      SELECT r.id, r.user_id, u.name AS member_name, r.budget_band, r.city, r.note, r.status,
             s.name AS handled_by, r.handled_at, r.created_at,
             (SELECT c.name FROM categories c WHERE c.slug = r.trade) AS trade,
             ARRAY(SELECT st.name FROM styles st WHERE st.id = ANY(r.style_ids)
                    ORDER BY array_position(r.style_ids, st.id)) AS styles
        FROM look_requests r
        JOIN users u ON u.id = r.user_id
        LEFT JOIN staff s ON s.id = r.handled_by
       WHERE ${where}
       ORDER BY r.created_at, r.id
       LIMIT ${LIST_MAX}`)) as unknown as Row[];
    return rows.map(({ user_id, member_name, ...r }) => ({
      ...r,
      member: { id: user_id, name: member_name },
      handled_at: r.handled_at ? iso(r.handled_at) : null,
      created_at: iso(r.created_at),
    }));
  }

  async list(status: LookRequestStatus): Promise<AdminLookRequestList> {
    const [data, [counts]] = await Promise.all([
      this.rows(this.db.db, sql`r.status = ${status}`),
      this.db.db.execute(sql`
        SELECT count(*) FILTER (WHERE status = 'new')::int AS new,
               count(*) FILTER (WHERE status = 'contacted')::int AS contacted,
               count(*) FILTER (WHERE status = 'closed')::int AS closed
          FROM look_requests`) as unknown as Promise<AdminLookRequestList['counts'][]>,
    ]);
    return { data, counts: counts! };
  }

  /** Audited with the staff reason; the row holds the states only, never the member's words. */
  async setStatus(
    staff: StaffActor,
    id: string,
    status: LookRequestStatus,
    reason: string,
  ): Promise<AdminLookRequest> {
    return this.db.db.transaction(async (tx) => {
      const [before] = (await tx.execute(
        sql`SELECT status FROM look_requests WHERE id = ${id} FOR UPDATE`,
      )) as unknown as { status: LookRequestStatus }[];
      if (!before) throw new ApiError('NOT_FOUND');
      if (before.status !== status) {
        const open = status === 'new';
        await tx.execute(sql`
          UPDATE look_requests
             SET status = ${status}, handled_by = ${open ? null : staff.staffId},
                 handled_at = ${open ? null : sql`now()`}
           WHERE id = ${id}`);
        await this.audit.write(tx, {
          actor: { actorType: 'staff', actorId: staff.staffId, reason },
          action: 'look_request.update',
          entityType: 'look_request',
          entityId: id,
          before: { status: before.status },
          after: { status },
        });
      }
      return (await this.rows(tx, sql`r.id = ${id}`))[0]!;
    });
  }
}

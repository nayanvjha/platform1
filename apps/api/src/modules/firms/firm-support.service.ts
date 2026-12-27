import { Inject, Injectable } from '@nestjs/common';
import type { FirmSupportAccess, FirmSupportOpen, FirmSupportView } from '@tatva/contracts';
import { setScope, type DbHandle } from '@tatva/db';
import { sql } from 'drizzle-orm';
import type { StaffActor } from '../../common/access/current-user.decorator';
import { AuditService } from '../../common/audit/audit.service';
import type { Tx } from '../../common/database/transaction';
import { ApiError } from '../../common/errors/api-error';
import { DB } from '../../infra/infra.module';
import { FeatureFlagsService } from '../settings/feature-flags.service';
import { invalid, rowsOf } from './firms.service';

const REASON_MAX = 300;
const JOBS_SHOWN = 200;

interface Grant {
  reason: string;
  expires_at: Date | string;
}

/**
 * A Tatva staff member looks into one firm. It is off by default, needs a written reason,
 * ends by itself within the hour, and every opening, look and ending is audited with that reason.
 * The access is the staff member's own: nobody else can use its id. The database opens the firm for
 * reading only (migration 0465), and never its clients, rate book or AI projects.
 */
@Injectable()
export class FirmSupportService {
  constructor(
    @Inject(DB) private readonly handle: DbHandle,
    private readonly flags: FeatureFlagsService,
    private readonly audit: AuditService,
  ) {}

  private async assertOn(): Promise<void> {
    await this.flags.assertFirms();
    await this.flags.assertOn('lab_firm_support');
  }

  /** A transaction that sees this staff member's own accesses, and no firm yet. */
  private asStaff<T>(actor: StaffActor, work: (tx: Tx) => Promise<T>): Promise<T> {
    return this.handle.db.transaction(async (tx) => {
      await tx.execute(sql`SELECT set_config('app.staff_id', ${actor.staffId}, true)`);
      return work(tx);
    });
  }

  private log(
    tx: Tx,
    actor: StaffActor,
    action: string,
    firmId: string,
    reason: string,
    id: string,
  ) {
    return this.audit.write(tx, {
      actor: { actorType: 'staff', actorId: actor.staffId, reason },
      action,
      entityType: 'firm',
      entityId: firmId,
      after: { support_access_id: id },
    });
  }

  async open(
    actor: StaffActor,
    firmId: string,
    body: FirmSupportOpen,
    reason: string,
  ): Promise<FirmSupportAccess> {
    await this.assertOn();
    if (reason.length > REASON_MAX) throw invalid('X-Action-Reason', 'max_length');
    try {
      return await this.asStaff(actor, async (tx) => {
        const [row] = await rowsOf<{ id: string; expires_at: Date | string }>(
          tx,
          sql`INSERT INTO firm_support_access (firm_id, staff_id, reason, expires_at)
              VALUES (${firmId}, ${actor.staffId}, ${reason},
                      now() + make_interval(mins => ${body.minutes}::int))
              RETURNING id, expires_at`,
        );
        await this.log(tx, actor, 'firm.support_open', firmId, reason, row!.id);
        return {
          id: row!.id,
          firm_id: firmId,
          expires_at: new Date(row!.expires_at).toISOString(),
        };
      });
    } catch (error) {
      // Staff cannot see whether a firm exists before the access is open: its key says so.
      const cause = (error as { cause?: { code?: string } }).cause ?? (error as { code?: string });
      if (cause.code === '23503') throw new ApiError('NOT_FOUND');
      throw error;
    }
  }

  async read(actor: StaffActor, firmId: string, id: string): Promise<FirmSupportView> {
    await this.assertOn();
    return this.asStaff(actor, async (tx) => {
      const [grant] = await rowsOf<Grant>(
        tx,
        sql`SELECT reason, expires_at FROM firm_support_access
             WHERE id = ${id} AND firm_id = ${firmId} AND staff_id = ${actor.staffId}
               AND ended_at IS NULL AND expires_at > now()`,
      );
      if (!grant) throw new ApiError('NOT_FOUND');
      await this.log(tx, actor, 'firm.support_read', firmId, grant.reason, id);
      // From here the transaction is read only and sees this one firm.
      await setScope(tx, { support: { id, staffId: actor.staffId } });
      const [firm] = await rowsOf<FirmSupportView['firm']>(
        tx,
        sql`SELECT id, business_name AS name FROM firms WHERE id = ${firmId}`,
      );
      if (!firm) throw new ApiError('NOT_FOUND');
      return {
        firm,
        expires_at: new Date(grant.expires_at).toISOString(),
        staff: await rowsOf<FirmSupportView['staff'][number]>(
          tx,
          sql`SELECT role, status, count(*)::int AS people FROM firm_members
               WHERE firm_id = ${firmId} GROUP BY role, status ORDER BY role, status`,
        ),
        jobs: await rowsOf<FirmSupportView['jobs'][number]>(
          tx,
          sql`SELECT p.id, p.title, p.status::text AS status,
                     (SELECT count(*)::int FROM home_plans h
                       WHERE h.firm_job_id = p.id AND h.deleted_at IS NULL) AS plans,
                     (SELECT count(*)::int FROM project_estimates e
                       WHERE e.project_id = p.id) AS quotes
                FROM projects p WHERE p.firm_id = ${firmId}
               ORDER BY p.created_at DESC, p.id LIMIT ${JOBS_SHOWN}`,
        ),
      };
    });
  }

  async end(actor: StaffActor, firmId: string, id: string): Promise<void> {
    await this.assertOn();
    await this.asStaff(actor, async (tx) => {
      const [row] = await rowsOf<{ reason: string }>(
        tx,
        sql`UPDATE firm_support_access SET ended_at = now()
             WHERE id = ${id} AND firm_id = ${firmId} AND staff_id = ${actor.staffId}
               AND ended_at IS NULL AND expires_at > now()
            RETURNING reason`,
      );
      if (!row) throw new ApiError('NOT_FOUND');
      await this.log(tx, actor, 'firm.support_end', firmId, row.reason, id);
    });
  }
}

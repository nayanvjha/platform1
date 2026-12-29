import { Inject, Injectable } from '@nestjs/common';
import { removalDueAt } from '@tatva/core';
import {
  CLIENT_FEATURE,
  RIGHTS_NOTICE_RECEIVED_MESSAGE,
  type CounterNotice,
  type CounterNoticeSent,
  type MemberRightsCase,
  type MemberRightsCaseList,
  type PublicRightsNotice,
  type RemovalTargetKind,
  type RightsNoticeReceived,
} from '@tatva/contracts';
import type { DbHandle } from '@tatva/db';
import { sql } from 'drizzle-orm';
import { AuditService } from '../../common/audit/audit.service';
import { hmacHex } from '../../common/crypto';
import { ApiError } from '../../common/errors/api-error';
import { clientHasFeature } from '../../common/request-context';
import { ENV, type Env } from '../../config/env';
import { DB } from '../../infra/infra.module';
import { SETTING } from '../settings/keys';
import { SettingsService } from '../settings/settings.service';
import { removalOwnerSql } from './removal-sql';

type Tx = Parameters<Parameters<DbHandle['db']['transaction']>[0]>[0];

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const UNIQUE_VIOLATION = '23505';

const pgCode = (err: unknown): string | undefined => {
  let e: unknown = err;
  for (let i = 0; i < 3 && e && typeof e === 'object'; i += 1) {
    const code = (e as { code?: unknown }).code;
    if (typeof code === 'string') return code;
    e = (e as { cause?: unknown }).cause;
  }
  return undefined;
};

/** The first id in a Tatva link or a bare id; null when there is none. */
export function contentRefId(ref: string): string | null {
  const match = UUID.exec(ref);
  return match ? match[0].toLowerCase() : null;
}

/**
 * PT-10 part 2: rights notices from people who are not members, and the publisher's
 * counter-notice (FR-5, FR-6, section 11).
 *
 * - The reply to a notice is the same whatever happened (unknown content, an open case already,
 *   or a new case), so the form never reveals whether content exists.
 * - A notice never holds content on arrival. It opens a `rights_holder` case with its clocks
 *   from settings (AC-8) and no staff member; staff validate it and hold or remove from the
 *   console. A form with no sign-in must not be able to take content down by itself (P9).
 * - The acknowledgement email is a queued row (`ack_state = 'queued'`) while the email channel
 *   is cut (MVP-D-119, D-RM-10).
 * - The IP is kept only as a keyed hash, for the rate control and for staff to see repeats.
 */
@Injectable()
export class RightsNoticesService {
  constructor(
    @Inject(DB) private readonly db: DbHandle,
    @Inject(ENV) private readonly env: Env,
    private readonly audit: AuditService,
    private readonly settings: SettingsService,
  ) {}

  ipHash(ip: string): string {
    return hmacHex(this.env.OTP_HMAC_KEY, `rights-notice-ip:v1:${ip}`);
  }

  private async clocks() {
    const [ack, resolve] = await Promise.all([
      this.settings.get(SETTING.rightsAckHours.key, SETTING.rightsAckHours.schema),
      this.settings.get(SETTING.rightsResolveHours.key, SETTING.rightsResolveHours.schema),
    ]);
    return { rightsAckHours: ack, rightsResolveHours: resolve };
  }

  /** The live item a reference names, as a removal target; null when nothing live matches. */
  private async resolveTarget(
    tx: Tx,
    targetId: string,
  ): Promise<{ kind: RemovalTargetKind; id: string } | null> {
    // An idea id is a portfolio photo; its file is what a removal acts on.
    const [idea] = (await tx.execute(sql`
      SELECT pi.file_id FROM portfolio_images pi
        JOIN files f ON f.id = pi.file_id AND f.deleted_at IS NULL
       WHERE pi.id = ${targetId}`)) as unknown as { file_id: string }[];
    if (idea) return { kind: 'file', id: idea.file_id };
    const [file] = (await tx.execute(
      sql`SELECT 1 FROM files WHERE id = ${targetId} AND deleted_at IS NULL`,
    )) as unknown as unknown[];
    if (file) return { kind: 'file', id: targetId };
    const [project] = (await tx.execute(
      sql`SELECT 1 FROM portfolio_projects WHERE id = ${targetId} AND deleted_at IS NULL`,
    )) as unknown as unknown[];
    if (project) return { kind: 'portfolio_project', id: targetId };
    const [board] = (await tx.execute(
      sql`SELECT 1 FROM boards WHERE id = ${targetId} AND deleted_at IS NULL`,
    )) as unknown as unknown[];
    if (board) return { kind: 'board', id: targetId };
    return null;
  }

  async submit(
    body: PublicRightsNotice,
    ip: string,
    now = new Date(),
  ): Promise<RightsNoticeReceived> {
    const received: RightsNoticeReceived = {
      status: 'received',
      message: RIGHTS_NOTICE_RECEIVED_MESSAGE,
    };
    const { dueAt, acknowledgeDueAt } = removalDueAt('rights_holder', now, await this.clocks());
    const ipHash = this.ipHash(ip);
    const refId = contentRefId(body.content_ref);
    await this.db.db.transaction(async (tx) => {
      const target = refId ? await this.resolveTarget(tx, refId) : null;
      let removalId: string | null = null;
      let reused = false;
      if (target) {
        // A savepoint, so a second notice on an open case joins it instead of failing the
        // transaction (one open case per target and kind, 0018).
        try {
          const [row] = (await tx.transaction(
            async (sp) =>
              (await sp.execute(sql`
                INSERT INTO removal_requests (target_kind, target_id, kind, reference, received_at,
                                              due_at, acknowledge_due_at, claimant_name,
                                              claimant_email, statement_signed_at)
                VALUES (${target.kind}::removal_target_kind, ${target.id}, 'rights_holder',
                        'public notice', ${now.toISOString()}, ${dueAt.toISOString()},
                        ${acknowledgeDueAt?.toISOString() ?? null}, ${body.name}, ${body.email},
                        ${now.toISOString()})
                RETURNING id`)) as unknown as { id: string }[],
          )) as { id: string }[];
          removalId = row!.id;
        } catch (err) {
          if (pgCode(err) !== UNIQUE_VIOLATION) throw err;
          const [open] = (await tx.execute(sql`
            SELECT id FROM removal_requests
             WHERE target_kind = ${target.kind}::removal_target_kind AND target_id = ${target.id}
               AND kind = 'rights_holder' AND status <> 'resolved'`)) as unknown as {
            id: string;
          }[];
          removalId = open?.id ?? null;
          reused = true;
        }
      }
      const [notice] = (await tx.execute(sql`
        INSERT INTO rights_notices_public (removal_request_id, ip_hash, claimant_name, claimant_email,
                                           work_description, content_ref, signature,
                                           statement_signed_at)
        VALUES (${removalId}, ${ipHash}, ${body.name}, ${body.email}, ${body.work},
                ${body.content_ref}, ${body.signature}, ${now.toISOString()})
        RETURNING id`)) as unknown as { id: string }[];
      // No personal values in the audit row: ids and the outcome only.
      await this.audit.write(tx, {
        actor: { actorType: 'system', reason: 'public rights notice' },
        action: 'rights_notice.receive',
        entityType: 'rights_notice_public',
        entityId: notice!.id,
        after: {
          removal_request_id: removalId,
          matched: target !== null,
          joined_open_case: reused,
          ack_state: 'queued',
          due_at: removalId ? dueAt.toISOString() : null,
        },
      });
    });
    return received;
  }

  /**
   * GET /me/rights-cases: exactly the cases `counterNotice` below takes an answer to, and those already
   * answered while staff decide. Only the content and two dates are read: never the claimant, their
   * words, the reference, the staff member or a deadline (section 11).
   */
  async mine(userId: string): Promise<MemberRightsCaseList> {
    const rows = (await this.db.db.execute(sql`
      SELECT rr.id,
             CASE rr.target_kind WHEN 'file' THEN 'photo' WHEN 'board' THEN 'board'
                                 ELSE 'project' END AS content,
             CASE rr.target_kind
               WHEN 'board' THEN (SELECT name FROM boards WHERE id = rr.target_id)
               WHEN 'portfolio_project' THEN
                 (SELECT title FROM portfolio_projects WHERE id = rr.target_id)
               ELSE (SELECT pp.title FROM portfolio_images pi
                       JOIN portfolio_projects pp ON pp.id = pi.project_id
                      WHERE pi.file_id = rr.target_id ORDER BY pp.created_at, pp.id LIMIT 1)
             END AS title,
             rr.received_at, rr.counter_notice_at, rr.rights_held_at IS NOT NULL AS held
        FROM removal_requests rr
       WHERE rr.kind = 'rights_holder' AND rr.status <> 'resolved'
         AND ${removalOwnerSql('rr')} = ${userId}
       ORDER BY (rr.counter_notice_at IS NOT NULL), rr.received_at DESC, rr.id
       LIMIT 100`)) as unknown as {
      id: string;
      content: MemberRightsCase['content'];
      title: string | null;
      received_at: string | Date;
      counter_notice_at: string | Date | null;
      held: boolean;
    }[];
    const saysHeld = clientHasFeature(CLIENT_FEATURE.rightsHeld);
    return {
      data: rows.map((r) => ({
        id: r.id,
        content: r.content,
        title: r.title,
        received_at: new Date(r.received_at).toISOString(),
        answered_at: r.counter_notice_at ? new Date(r.counter_notice_at).toISOString() : null,
        ...(saysHeld ? { held: r.held } : {}),
      })),
    };
  }

  /** The publisher's one answer to a rights notice on their own content; back to staff. */
  async counterNotice(
    userId: string,
    removalId: string,
    body: CounterNotice,
    now = new Date(),
  ): Promise<CounterNoticeSent> {
    return this.db.db.transaction(async (tx) => {
      const [row] = (await tx.execute(sql`
        SELECT rr.id, rr.status, rr.counter_notice_at,
               ${removalOwnerSql('rr')} AS owner
          FROM removal_requests rr
         WHERE rr.id = ${removalId} AND rr.kind = 'rights_holder'
         FOR UPDATE OF rr`)) as unknown as {
        id: string;
        status: 'open' | 'acknowledged' | 'resolved';
        counter_notice_at: string | null;
        owner: string | null;
      }[];
      // Someone else's case answers as an unknown one.
      if (!row || row.owner !== userId) throw new ApiError('NOT_FOUND');
      if (row.status === 'resolved') throw new ApiError('REMOVAL_RESOLVED');
      if (row.counter_notice_at) throw new ApiError('COUNTER_NOTICE_EXISTS');
      await tx.execute(sql`
        UPDATE removal_requests
           SET counter_notice_at = ${now.toISOString()}, counter_notice_text = ${body.text},
               counter_notice_by = ${userId}
         WHERE id = ${removalId}`);
      await this.audit.write(tx, {
        actor: { actorType: 'user', actorId: userId },
        action: 'removal.counter_notice',
        entityType: 'removal_request',
        entityId: removalId,
        after: { counter_notice_at: now.toISOString() },
      });
      return {
        removal_id: removalId,
        counter_notice_at: now.toISOString(),
        status: 'with_staff' as const,
      };
    });
  }
}

import { randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import {
  RemovalKind,
  ReportReason,
  ReportTarget,
  type ModerationCase,
  type ModerationCaseList,
  type ModerationCasesQuery,
} from '@tatva/contracts';
import type { DbHandle } from '@tatva/db';
import { sql } from 'drizzle-orm';
import { decodeCursor, encodeCursor, inputHash } from '../../common/pagination/cursor';
import { ENV, type Env } from '../../config/env';
import { DB } from '../../infra/infra.module';
import { earlierRightsNoticesSql, removalOwnerSql } from '../safety/removal-sql';
import { SETTING } from '../settings/keys';
import { SettingsService } from '../settings/settings.service';

const PAGE = 20;
const iso = (d: string | Date) => new Date(d).toISOString();
const isoOrNull = (d: string | Date | null) => (d === null ? null : iso(d));

interface CaseRow {
  kind: 'report' | 'removal';
  id: string;
  target_type: string;
  target_id: string;
  reason: string;
  status: string;
  received_at: string;
  due_at: string;
  overdue: boolean;
  subject_user_id: string | null;
  severity: string | null;
  open_reports: number | null;
  acknowledge_due_at: string | null;
  counter_notice_at: string | null;
  earlier_rights_notices: number | null;
}

/**
 * PT-10 part 3 (FR-7): open reports and open removal requests in one list, nearest clock first.
 * Reports: one row per target, on the clock of its oldest open report, `moderation.sla_hours` from
 * settings. Removals: the `due_at` stored when the case opened. No period is written here (AC-8),
 * and no row says who reported or claimed. The two older lists stay as they are.
 */
@Injectable()
export class ModerationQueueService {
  private readonly cursorKey: Buffer;

  constructor(
    @Inject(DB) private readonly db: DbHandle,
    @Inject(ENV) env: Env,
    private readonly settings: SettingsService,
  ) {
    this.cursorKey = env.DISCOVERY_CURSOR_KEY
      ? Buffer.from(env.DISCOVERY_CURSOR_KEY, 'base64')
      : randomBytes(32);
  }

  async list(query: ModerationCasesQuery, now = new Date()): Promise<ModerationCaseList> {
    const { cursor, limit = PAGE, ...filters } = query;
    const hash = inputHash(filters);
    const after = cursor ? decodeCursor(this.cursorKey, cursor, hash) : null;
    const sla = await this.settings.get(
      SETTING.moderationSlaHours.key,
      SETTING.moderationSlaHours.schema,
    );
    const at = now.toISOString();
    const { kind, target_type: type, reason, overdue } = filters;
    const reports = kind !== 'removal' && !(type && !isIn(ReportTarget.options, type));
    const removals = kind !== 'report';
    const reasonOf = (options: readonly string[], column: ReturnType<typeof sql>) =>
      !reason ? sql`TRUE` : isIn(options, reason) ? sql`${column} = ${reason}` : sql`FALSE`;
    const cases = sql`
      WITH open_reports AS (
        SELECT r.*, count(*) OVER t AS open_reports, min(r.created_at) OVER t AS first_at,
               min(CASE r.severity WHEN 'high' THEN 0 WHEN 'normal' THEN 1 ELSE 2 END) OVER t AS rank
          FROM reports r WHERE r.status IN ('open', 'in_review') AND ${reports}
        WINDOW t AS (PARTITION BY r.target_type, r.target_id)
      ), report_cases AS (
        SELECT DISTINCT ON (o.target_type, o.target_id) o.*
          FROM open_reports o WHERE ${reasonOf(ReportReason.options, sql`o.reason::text`)}
         ORDER BY o.target_type, o.target_id, o.created_at, o.id
      ), cases AS (
        SELECT 'report' AS kind, o.id, o.target_type::text AS target_type, o.target_id,
               o.reason::text AS reason, o.status::text AS status, o.first_at AS received_at,
               date_trunc('milliseconds', o.first_at + ${sla}::float8 * interval '1 hour') AS due_at,
               o.subject_user_id,
               (ARRAY['high', 'normal', 'low'])[o.rank + 1] AS severity,
               o.open_reports::int AS open_reports,
               NULL::timestamptz AS acknowledge_due_at, NULL::timestamptz AS counter_notice_at
          FROM report_cases o
        UNION ALL
        SELECT 'removal', rr.id, rr.target_kind::text, rr.target_id, rr.kind::text, rr.status::text,
               rr.received_at, date_trunc('milliseconds', rr.due_at), ${removalOwnerSql('rr')},
               NULL, NULL, rr.acknowledge_due_at, rr.counter_notice_at
          FROM removal_requests rr
         WHERE rr.status <> 'resolved' AND ${removals}
           AND ${reasonOf(RemovalKind.options, sql`rr.kind::text`)}
      ), filtered AS (
        SELECT c.*, c.due_at < ${at}::timestamptz AS overdue FROM cases c
         WHERE ${type ? sql`c.target_type = ${type}` : sql`TRUE`}
      )`;
    const rows = (await this.db.db.execute(sql`
      ${cases}
      SELECT f.*, CASE WHEN f.kind = 'removal' THEN (
               SELECT ${earlierRightsNoticesSql('rr')} FROM removal_requests rr WHERE rr.id = f.id)
             END AS earlier_rights_notices
        FROM filtered f
       WHERE ${overdue ? sql`f.overdue = ${overdue === 'true'}` : sql`TRUE`}
         AND ${after ? sql`(f.due_at, f.id) > (${String(after.k[0])}::timestamptz, ${after.id}::uuid)` : sql`TRUE`}
       ORDER BY f.due_at, f.id
       LIMIT ${limit + 1}`)) as unknown as CaseRow[];
    const [late] = (await this.db.db.execute(sql`
      ${cases} SELECT count(*)::int AS n FROM filtered WHERE overdue`)) as unknown as {
      n: number;
    }[];
    const page = rows.slice(0, limit);
    const last = page.at(-1);
    return {
      data: page.map(toCase),
      next_cursor:
        rows.length > limit && last
          ? encodeCursor(this.cursorKey, { k: [iso(last.due_at)], id: last.id }, hash)
          : null,
      overdue_count: late?.n ?? 0,
    };
  }
}

const isIn = (options: readonly string[], value: string) => options.includes(value);

function toCase(r: CaseRow): ModerationCase {
  const base = {
    id: r.id,
    target_type: r.target_type,
    target_id: r.target_id,
    reason: r.reason,
    status: r.status,
    received_at: iso(r.received_at),
    due_at: iso(r.due_at),
    overdue: r.overdue,
    subject_user_id: r.subject_user_id,
  };
  return (
    r.kind === 'report'
      ? {
          kind: 'report',
          ...base,
          severity: r.severity,
          open_reports_on_target: r.open_reports,
        }
      : {
          kind: 'removal',
          ...base,
          acknowledge_due_at: isoOrNull(r.acknowledge_due_at),
          counter_notice_at: isoOrNull(r.counter_notice_at),
          earlier_rights_notices: r.earlier_rights_notices,
        }
  ) as ModerationCase;
}

import type { ReportTarget } from '@tatva/contracts';
import { sql, type SQL } from 'drizzle-orm';
import type { Sql } from 'postgres';
import type { Actor } from '../../common/access/access.guard';

/**
 * PT-10 FR-3: what a member reported leaves that member's own LIST reads while the report is open or
 * in review. Nobody else's reads change, a detail stays readable, and a dismissed or decided report
 * stops applying. The status list is written out so `reports_dedupe_uq` serves the lookup.
 */
export function notReported(
  viewer: string,
  target: ReportTarget | readonly ReportTarget[],
  id: SQL,
): SQL {
  const types = typeof target === 'string' ? [target] : target;
  return sql`NOT EXISTS (SELECT 1 FROM reports rp
                          WHERE rp.reporter_user_id = ${viewer}
                            AND rp.target_type IN (${sql.join(
                              types.map((t) => sql`${t}::report_target`),
                              sql`, `,
                            )})
                            AND rp.target_id = ${id} AND rp.status IN ('open', 'in_review'))`;
}

/** The same as an `AND` clause; nothing at all for a guest, so their SQL is unchanged. */
export function andNotReported(
  viewer: string | null,
  target: ReportTarget | readonly ReportTarget[],
  id: SQL,
): SQL {
  return viewer ? sql`AND ${notReported(viewer, target, id)}` : sql``;
}

/** `notReported` for the postgres.js reads, for an actor or a member id. `column` is written in code, never input. */
export function notReportedSql(
  sql: Sql,
  viewer: Actor | string | null | undefined,
  target: 'portfolio_project' | 'portfolio_image',
  column: 'pp.id' | 'pi.id' | 'ci.id',
) {
  const me = typeof viewer === 'string' ? viewer : viewer?.kind === 'user' ? viewer.userId : null;
  if (!me) return sql`TRUE`;
  return sql`NOT EXISTS (
    SELECT 1 FROM reports rp
     WHERE rp.reporter_user_id = ${me} AND rp.target_type = ${target}::report_target
       AND rp.target_id = ${sql.unsafe(column)} AND rp.status IN ('open', 'in_review'))`;
}

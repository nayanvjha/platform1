import { pipelineSwitchOn } from '@tatva/db';
import type { Sql } from 'postgres';
import { runnerOf } from '../media/portfolio-hook';
import { runFirstReplyStats } from './first-reply';

/**
 * HZ-10: every night, work the response figures out again, because a 90 day window moves even when
 * nobody replies. Does nothing while `mvx_pro_pipeline` is off. Idempotent.
 */
export const REPLY_METRICS_JOB = 'hz10-reply-metrics';

export async function runReplyMetrics(sql: Sql): Promise<{ professionals: number }> {
  if (!(await sql.begin((tx) => pipelineSwitchOn(runnerOf(tx))))) return { professionals: 0 };
  const rows = await sql<{ id: string }[]>`
    SELECT pr.id FROM professionals pr
     WHERE pr.deleted_at IS NULL
       AND (EXISTS (SELECT 1 FROM conversations c WHERE c.professional_id = pr.id)
            OR pr.first_reply_sample_size > 0)`;
  for (const r of rows) await runFirstReplyStats(sql, r.id);
  return { professionals: rows.length };
}

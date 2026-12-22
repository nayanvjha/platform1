import { pipelineSwitchOn, REPLY_MIN_SAMPLE, replyFigures, requestFigures } from '@tatva/db';
import type { Sql } from 'postgres';
import { runnerOf } from '../media/portfolio-hook';

/**
 * J-19 first-reply statistics (D-P9-14, DISCOVERY-007): the median seconds from an enquiry (or
 * its reopening) to the professional's first reply, and the sample size. The median is stored only
 * from 10 replies (`professionals_reply_ck`). It covers every conversation, except while
 * `mvx_pro_pipeline` is on (HZ-10): then it is the last 90 days, the same figure the professional's
 * own panel shows, and the other figures are kept in `professional_metrics`. Idempotent.
 */
export async function runFirstReplyStats(
  sql: Sql,
  professionalId: string,
): Promise<{ sample: number; medianS: number | null }> {
  return await sql.begin(async (tx) => {
    const run = runnerOf(tx);
    const windowed = await pipelineSwitchOn(run);
    const { reply_sample: sample, median_s } = await replyFigures(run, professionalId, windowed);
    const medianS = sample >= REPLY_MIN_SAMPLE ? median_s : null;
    await tx`
      UPDATE professionals
         SET first_reply_sample_size = ${sample}, first_reply_median_s = ${medianS}
       WHERE id = ${professionalId}`;
    if (windowed) {
      const r = await requestFigures(run, professionalId);
      const rate =
        r.rate_sample >= REPLY_MIN_SAMPLE ? Math.round((r.answered / r.rate_sample) * 100) : null;
      await tx`
        INSERT INTO professional_metrics
          (professional_id, computed_at, reply_sample, median_first_reply_s, rate_sample,
           reply_rate_percent, requests_received_30d, jobs_won_90d)
        SELECT id, now(), ${sample}, ${medianS}, ${r.rate_sample}, ${rate}, ${r.received},
               ${r.jobs_won}
          FROM professionals WHERE id = ${professionalId} AND deleted_at IS NULL
        ON CONFLICT (professional_id) DO UPDATE SET
          computed_at = now(), reply_sample = EXCLUDED.reply_sample,
          median_first_reply_s = EXCLUDED.median_first_reply_s,
          rate_sample = EXCLUDED.rate_sample, reply_rate_percent = EXCLUDED.reply_rate_percent,
          requests_received_30d = EXCLUDED.requests_received_30d,
          jobs_won_90d = EXCLUDED.jobs_won_90d`;
    }
    return { sample, medianS };
  });
}

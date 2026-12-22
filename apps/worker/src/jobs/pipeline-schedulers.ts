import { pipelineSwitchOn } from '@tatva/db';
import type { Queue } from 'bullmq';
import type { Sql } from 'postgres';
import { runnerOf } from '../media/portfolio-hook';
import { SCHEDULE } from '../queues';
import { LEAD_NUDGE_JOB } from './lead-nudge';
import { REPLY_METRICS_JOB } from './reply-metrics';

/**
 * HZ-10: a scheduler lives in Valkey and outlasts the worker that made it, so the two HZ-10
 * schedules exist only while `mvx_pro_pipeline` is on. Off removes them and their next job: nothing
 * is queued under those names, and an older worker (which throws `unknown job`) sees none. Not a
 * job of its own, for the same reason.
 */
export const PIPELINE_SYNC_MS = 60_000;

export async function syncPipelineSchedulers(sql: Sql, queue: Queue): Promise<boolean> {
  const on = await sql.begin((tx) => pipelineSwitchOn(runnerOf(tx)));
  for (const [name, pattern] of [
    [REPLY_METRICS_JOB, SCHEDULE.daily],
    [LEAD_NUDGE_JOB, SCHEDULE.hourly],
  ] as const) {
    if (!on) await queue.removeJobScheduler(name);
    else
      await queue.upsertJobScheduler(
        name,
        { pattern, tz: 'UTC' },
        { name, opts: { removeOnComplete: 100, removeOnFail: 500 } },
      );
  }
  return on;
}

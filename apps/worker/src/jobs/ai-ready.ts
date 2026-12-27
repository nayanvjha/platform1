import {
  AI_READY_CHECK_MS,
  awayWhenReady,
  memberSeenKey,
  ntf67AiRunReady,
  ntf67DedupeKey,
} from '@tatva/core';
import { AI_COMPLETION_NOTICE, type AiCapability } from '@tatva/contracts';
import { journeyNoticesOn } from '@tatva/db';
import type { Queue } from 'bullmq';
import type { Redis } from 'ioredis';
import type { Sql, TransactionSql } from 'postgres';
import { runnerOf } from '../media/portfolio-hook';
import { emitMemberNotice } from '../push/member-notice';

/**
 * INT-08 FR-5: "Your design is ready", only for a member who left the app for 15 seconds or more. The
 * API keeps the time of each member's last request (`memberSeenKey`); a finished run is looked at 20
 * seconds later, when an open screen would already have asked for its result. Once per run. Nothing
 * while `mvx_journey_notices` is off.
 */
export const AI_READY_JOB = 'int08-ai-ready';
export interface AiReadyData {
  runId: string;
}

/** What a member waits for. Everything else (a search, a plan step, a checker) is never announced. */
const READY_TEXT: Partial<Record<AiCapability, { title: string; body: string }>> = {
  ...AI_COMPLETION_NOTICE,
  room_edit: AI_COMPLETION_NOTICE.room_redesign,
  image_generate: { title: 'Your Tatva AI picture is ready', body: 'Open Tatva to see it.' },
};

/** Called when a run ends well. A failure here never touches the run. */
export async function enqueueAiReady(
  sql: Sql,
  queue: Pick<Queue, 'add'>,
  runId: string,
): Promise<boolean> {
  if (!(await journeyNoticesOn(runnerOf(sql as unknown as TransactionSql)))) return false;
  await queue.add(AI_READY_JOB, { runId } satisfies AiReadyData, {
    jobId: `ntf67-${runId}`,
    delay: AI_READY_CHECK_MS,
    attempts: 3,
    backoff: { type: 'exponential', delay: 5_000 },
    removeOnComplete: 1_000,
    removeOnFail: 1_000,
  });
  return true;
}

export type AiReadyResult = 'sent' | 'off' | 'here' | 'not_ready' | 'told';

export async function runAiReady(
  sql: Sql,
  seen: Pick<Redis, 'get'>,
  { runId }: AiReadyData,
  now: Date = new Date(),
): Promise<{ outcome: AiReadyResult }> {
  // The runs the member's own list shows (`GET /ai/runs`), finished with something to see.
  const [run] = await sql<{ user_id: string; capability: AiCapability; finished_at: Date }[]>`
    SELECT r.user_id, r.capability::text AS capability, r.finished_at FROM ai_runs r
     WHERE r.id = ${runId} AND r.status IN ('done', 'partial') AND r.finished_at IS NOT NULL
       AND r.deleted_at IS NULL AND r.output->>'usage_returned' IS NULL
       AND NOT (r.params @> '{"stage":"intake"}'::jsonb)
       AND NOT (r.params @> '{"kind":"board_brief"}'::jsonb)
       AND NOT EXISTS (
         SELECT 1 FROM room_redesigns rr JOIN design_projects dp ON dp.id = rr.project_id
          WHERE rr.run_id = r.id AND dp.deleted_at IS NOT NULL)`;
  const text = run && READY_TEXT[run.capability];
  if (!text) return { outcome: 'not_ready' };
  const last = await seen.get(memberSeenKey(run.user_id));
  if (
    !awayWhenReady(
      last === null ? null : Number(last),
      new Date(run.finished_at).getTime(),
      now.getTime(),
    )
  )
    return { outcome: 'here' };
  return sql.begin(async (tx) => {
    if (!(await journeyNoticesOn(runnerOf(tx)))) return { outcome: 'off' as const };
    const wrote = await emitMemberNotice(tx, {
      userId: run.user_id,
      copy: ntf67AiRunReady(text),
      entity: { type: 'ai_run', id: runId },
      dedupeKey: ntf67DedupeKey(runId),
    });
    return { outcome: wrote ? ('sent' as const) : ('told' as const) };
  });
}

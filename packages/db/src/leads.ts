import { blockedBetweenSql } from './blocks';
import type { SqlRunner } from './portfolio-hold';

/**
 * HZ-10: the lead and response rules the API and the worker share, so the figure on the
 * professional's panel and the one on their public card cannot drift apart.
 */

/** The median first reply is over this many days while `mvx_pro_pipeline` is on. */
export const REPLY_WINDOW_DAYS = 90;
/** A median is stored, and a median or rate shown, only from this many requests. */
export const REPLY_MIN_SAMPLE = 10;

export async function pipelineSwitchOn(run: SqlRunner): Promise<boolean> {
  const [row] = await run(
    `SELECT coalesce((value->>'enabled')::boolean, false) AS enabled
       FROM settings WHERE key = 'features.mvx_pro_pipeline'`,
    [],
  );
  return row?.enabled === true;
}

/** A figure older than this is not shown on a card: the nightly job should have replaced it. */
const METRIC_STALE_AFTER = '2 days';

const SWITCH_ON_SQL = `coalesce((SELECT (value->>'enabled')::boolean FROM settings
                                    WHERE key = 'features.mvx_pro_pipeline'), false)`;

/**
 * The median first reply a public card shows, for the professional's row `pr`. The one place that
 * chooses: while `mvx_pro_pipeline` is on, the 90 day figure in `professional_metrics` when it is
 * fresh (which may be none); otherwise the all-time figure on `professionals`, which the switch
 * never changes.
 */
export const cardMedianReplySql = (pr: string): string => {
  const fresh = `FROM professional_metrics pm
      WHERE pm.professional_id = ${pr}.id
        AND pm.computed_at > now() - interval '${METRIC_STALE_AFTER}'
        AND ${SWITCH_ON_SQL}`;
  return `CASE WHEN EXISTS (SELECT 1 ${fresh})
       THEN (SELECT pm.median_first_reply_s ${fresh})
       WHEN ${pr}.first_reply_sample_size >= ${REPLY_MIN_SAMPLE}
       THEN ${pr}.first_reply_median_s END`;
};

/**
 * When the client started waiting for the professional (null when they are not): the request itself
 * until the first reply, afterwards the client's oldest message since the professional last wrote.
 * `c` is the conversation alias and `pr` the professional's row.
 */
export const waitingSinceSql = (c: string, pr: string): string => `
  CASE WHEN ${c}.status::text IN ('declined', 'closed') THEN NULL
       WHEN ${c}.first_reply_at IS NULL THEN coalesce(${c}.reopened_at, ${c}.created_at)
       ELSE (SELECT min(wm.created_at) FROM messages wm
              WHERE wm.conversation_id = ${c}.id AND wm.sender_user_id = ${c}.homeowner_user_id
                AND wm.created_at > coalesce(
                      (SELECT max(pm.created_at) FROM messages pm
                        WHERE pm.conversation_id = ${c}.id AND pm.sender_user_id = ${pr}.user_id),
                      ${c}.first_reply_at))
  END`;

export interface ReplyFigures {
  reply_sample: number;
  /** Median seconds to the first reply, whatever the sample size; callers apply the minimum. */
  median_s: number | null;
}

/** First replies: over the last 90 days when `windowed`, else every conversation (D-P9-14). */
export async function replyFigures(
  run: SqlRunner,
  professionalId: string,
  windowed: boolean,
): Promise<ReplyFigures> {
  const [r] = await run(
    `SELECT count(*)::int AS n,
            round(percentile_cont(0.5) WITHIN GROUP (ORDER BY greatest(
              extract(epoch FROM first_reply_at - coalesce(reopened_at, created_at)), 0)))::int AS median_s
       FROM conversations
      WHERE professional_id = $1::uuid AND first_reply_at IS NOT NULL
        ${windowed ? `AND coalesce(reopened_at, created_at) > now() - interval '${REPLY_WINDOW_DAYS} days'` : ''}`,
    [professionalId],
  );
  return {
    reply_sample: Number(r?.n ?? 0),
    median_s: r?.median_s == null ? null : Number(r.median_s),
  };
}

export interface RequestFigures {
  /** Requests received in 30 days. */
  received: number;
  /** Of those, the ones that can be judged: answered, or already older than 48 hours. */
  rate_sample: number;
  answered: number;
  jobs_won: number;
}

export async function requestFigures(
  run: SqlRunner,
  professionalId: string,
): Promise<RequestFigures> {
  const [r] = await run(
    `WITH req AS (
       SELECT coalesce(reopened_at, created_at) AS at, first_reply_at
         FROM conversations
        WHERE professional_id = $1::uuid
          AND coalesce(reopened_at, created_at) > now() - interval '30 days')
     SELECT count(*)::int AS received,
            count(*) FILTER (WHERE first_reply_at IS NOT NULL
                                OR at <= now() - interval '48 hours')::int AS rate_sample,
            count(*) FILTER (WHERE first_reply_at - at <= interval '48 hours')::int AS answered,
            (SELECT count(*)::int FROM projects p
              WHERE p.professional_id = $1::uuid
                AND p.accepted_at > now() - interval '90 days') AS jobs_won
       FROM req`,
    [professionalId],
  );
  return {
    received: Number(r?.received ?? 0),
    rate_sample: Number(r?.rate_sample ?? 0),
    answered: Number(r?.answered ?? 0),
    jobs_won: Number(r?.jobs_won ?? 0),
  };
}

/**
 * Leads whose client has waited 48 hours (and under 7 days): one reminder each (FR-8). Never
 * across a block, never once the professional has answered or marked the lead Won or Lost. With a
 * conversation id, that lead only.
 */
export async function leadsToNudge(
  run: SqlRunner,
  conversationId: string | null = null,
): Promise<{ conversation_id: string; user_id: string }[]> {
  return (await run(
    `SELECT w.conversation_id, w.user_id
       FROM (SELECT c.id AS conversation_id, pr.user_id, lp.stage,
                    ${waitingSinceSql('c', 'pr')} AS since
               FROM conversations c
               JOIN professionals pr ON pr.id = c.professional_id AND pr.deleted_at IS NULL
               JOIN users pu ON pu.id = pr.user_id AND pu.status = 'active'
               JOIN users ho ON ho.id = c.homeowner_user_id AND ho.deleted_at IS NULL
               LEFT JOIN lead_pipeline lp ON lp.conversation_id = c.id
              WHERE NOT ${blockedBetweenSql('c.homeowner_user_id', 'pr.user_id')}
                AND ($1::uuid IS NULL OR c.id = $1::uuid)) w
      WHERE w.since <= now() - interval '48 hours' AND w.since > now() - interval '7 days'
        AND coalesce(w.stage, '') NOT IN ('won', 'lost')`,
    [conversationId],
  )) as { conversation_id: string; user_id: string }[];
}

import type { PipelineStage } from '@tatva/contracts';
import type { SqlRunner } from './portfolio-hold';

/**
 * HZ-10 FR-2: the stage a lead's facts say, when a hand move stands, and the record of the moves
 * the facts make. The API shows the stage and the worker records it, so the rule lives here.
 */

export interface LeadFacts {
  status: 'new' | 'active' | 'declined' | 'closed';
  firstReplyAt: Date | null;
  /** When an estimate of a job from this conversation was last sent. */
  estimateSentAt: Date | null;
  /** A job from this conversation is accepted (active, handover or closed). */
  jobAccepted: boolean;
  declinedAt: Date | null;
  /** When the last job was cancelled, if every job from this conversation is cancelled. */
  jobCancelledAt: Date | null;
}

export interface HandMove {
  stage: PipelineStage;
  at: Date;
}

/**
 * The stage the facts say (FR-2). Won beats everything; a decline or a cancelled job is lost; then
 * a sent estimate; then a first reply; else new. `site_visit` and `negotiating` are only ever set by
 * hand: no fact in the system says them.
 */
export function derivedStage(f: LeadFacts): PipelineStage {
  return derived(f).stage;
}

function derived(f: LeadFacts): { stage: PipelineStage; at: Date | null } {
  if (f.jobAccepted) return { stage: 'won', at: null };
  if (f.status === 'declined') return { stage: 'lost', at: f.declinedAt };
  if (f.jobCancelledAt) return { stage: 'lost', at: f.jobCancelledAt };
  if (f.estimateSentAt) return { stage: 'quote_sent', at: f.estimateSentAt };
  if (f.firstReplyAt) return { stage: 'contacted', at: f.firstReplyAt };
  return { stage: 'new', at: null };
}

/**
 * The stage to show. A hand move stands until something newer happens: a decline, a cancellation or
 * a sent estimate moves it on; a first reply moves it only if it is still New. An accepted job is a
 * fact nobody can move away from.
 */
export function leadStage(
  f: LeadFacts,
  hand: HandMove | null,
): { stage: PipelineStage; manual: boolean } {
  const fact = derived(f);
  if (!hand || fact.stage === 'won') return { stage: fact.stage, manual: false };
  const newer = fact.at !== null && fact.at.getTime() > hand.at.getTime();
  if (newer && (fact.stage !== 'contacted' || hand.stage === 'new'))
    return { stage: fact.stage, manual: false };
  return { stage: hand.stage, manual: true };
}

/** The facts as SQL, for the conversation alias `c`. Shared by the pipeline and the recorder. */
export const estimateSentAtSql = (c: string): string =>
  `(SELECT max(e.sent_at) FROM projects p JOIN project_estimates e ON e.project_id = p.id
     WHERE p.conversation_id = ${c}.id)`;

export const acceptedJobSql = (c: string, column: 'id' | 'accepted_at'): string =>
  `(SELECT p.${column} FROM projects p WHERE p.conversation_id = ${c}.id
       AND p.status IN ('active', 'handover', 'closed')
     ORDER BY p.accepted_at DESC NULLS LAST LIMIT 1)`;

/** A lateral row (`cancelled_at`, `cancel_code`) when every job of the conversation is cancelled. */
export const cancelledJobSql = (c: string): string =>
  `(SELECT p.cancelled_at, p.cancel_code FROM projects p
     WHERE p.conversation_id = ${c}.id AND p.status = 'cancelled'
       AND NOT EXISTS (SELECT 1 FROM projects q WHERE q.conversation_id = ${c}.id
                        AND q.status <> 'cancelled')
     ORDER BY p.cancelled_at DESC LIMIT 1)`;

interface StageRow {
  id: string;
  professional_id: string;
  status: LeadFacts['status'];
  first_reply_at: string | Date | null;
  declined_at: string | Date | null;
  estimate_sent_at: string | Date | null;
  job_id: string | null;
  accepted_at: string | Date | null;
  cancelled_at: string | Date | null;
  manual_stage: PipelineStage | null;
  changed_at: string | Date | null;
  recorded_stage: PipelineStage | null;
}

const date = (v: string | Date | null) => (v ? new Date(v) : null);

async function stageRows(run: SqlRunner, conversationId: string | null): Promise<StageRow[]> {
  return (await run(
    `SELECT c.id, c.professional_id, c.status::text AS status, c.first_reply_at, c.declined_at,
            ${estimateSentAtSql('c')} AS estimate_sent_at,
            ${acceptedJobSql('c', 'id')} AS job_id,
            ${acceptedJobSql('c', 'accepted_at')} AS accepted_at,
            cx.cancelled_at, lp.stage AS manual_stage, lp.changed_at,
            (SELECT e.to_stage FROM lead_stage_events e WHERE e.conversation_id = c.id
              ORDER BY e.created_at DESC LIMIT 1) AS recorded_stage
       FROM conversations c
       JOIN professionals pr ON pr.id = c.professional_id AND pr.deleted_at IS NULL
       JOIN users ho ON ho.id = c.homeowner_user_id AND ho.deleted_at IS NULL
       LEFT JOIN lead_pipeline lp ON lp.conversation_id = c.id
       LEFT JOIN LATERAL ${cancelledJobSql('c')} cx ON true
      WHERE $1::uuid IS NULL OR c.id = $1::uuid`,
    [conversationId],
  )) as unknown as StageRow[];
}

/** The automatic move not yet recorded, or null. A hand move records itself. */
function unrecorded(r: StageRow) {
  const facts: LeadFacts = {
    status: r.status,
    firstReplyAt: date(r.first_reply_at),
    estimateSentAt: date(r.estimate_sent_at),
    jobAccepted: r.job_id !== null,
    declinedAt: date(r.declined_at),
    jobCancelledAt: date(r.cancelled_at),
  };
  const hand =
    r.manual_stage && r.changed_at ? { stage: r.manual_stage, at: new Date(r.changed_at) } : null;
  const shown = leadStage(facts, hand);
  const from = r.recorded_stage ?? 'new';
  if (shown.manual || shown.stage === from) return null;
  const at = facts.jobAccepted ? date(r.accepted_at) : derived(facts).at;
  return { from, to: shown.stage, at: at?.toISOString() ?? null };
}

/** Leads whose shown stage differs from the last one recorded. */
export async function leadsWithUnrecordedStage(run: SqlRunner): Promise<string[]> {
  return (await stageRows(run, null)).filter((r) => unrecorded(r) !== null).map((r) => r.id);
}

/**
 * Records the automatic move of one lead as a `system` event: ids and stages only, never a note or
 * a reason. It is stamped with the time of the fact, or now when that is older than the last event.
 * Two facts between two calls become one event. Call it inside a transaction: the lock keeps two
 * callers from writing the same move twice.
 */
export async function recordFactStage(run: SqlRunner, conversationId: string): Promise<boolean> {
  await run(`SELECT pg_advisory_xact_lock(hashtext('lead_stage:' || $1::text))`, [conversationId]);
  const [r] = await stageRows(run, conversationId);
  const move = r ? unrecorded(r) : null;
  if (!r || !move) return false;
  await run(
    `INSERT INTO lead_stage_events
       (conversation_id, professional_id, from_stage, to_stage, actor, created_at)
     VALUES ($1::uuid, $2::uuid, $3, $4, 'system',
             CASE WHEN $5::timestamptz > coalesce(
                    (SELECT max(created_at) FROM lead_stage_events WHERE conversation_id = $1::uuid),
                    '-infinity')
                  THEN $5::timestamptz ELSE now() END)`,
    [r.id, r.professional_id, move.from, move.to, move.at],
  );
  return true;
}

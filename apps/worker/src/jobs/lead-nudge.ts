import { ntf28DedupeKey, ntf28LeadWaiting } from '@tatva/core';
import {
  leadsToNudge,
  leadsWithUnrecordedStage,
  pipelineSwitchOn,
  recordFactStage,
} from '@tatva/db';
import type { Sql } from 'postgres';
import { emitMemberNotice } from '../push/member-notice';
import { runnerOf } from '../media/portfolio-hook';

/**
 * HZ-10 FR-8: one reminder to the professional for a lead whose client has waited 48 hours. The
 * dedupe key is the conversation, so it is never sent twice. Does nothing while
 * `mvx_pro_pipeline` is off.
 */
export const LEAD_NUDGE_JOB = 'hz10-lead-nudge';

/** The same hourly pass records the stage moves the facts made (FR-2, `recordFactStage`). */
export async function runStageRecords(sql: Sql): Promise<{ recorded: number }> {
  const ids = await sql.begin(async (tx) => {
    const run = runnerOf(tx);
    return (await pipelineSwitchOn(run)) ? await leadsWithUnrecordedStage(run) : [];
  });
  let recorded = 0;
  for (const id of ids)
    if (await sql.begin((tx) => recordFactStage(runnerOf(tx), id))) recorded += 1;
  return { recorded };
}

export async function runLeadNudges(sql: Sql): Promise<{ sent: number }> {
  return await sql.begin(async (tx) => {
    const run = runnerOf(tx);
    if (!(await pipelineSwitchOn(run))) return { sent: 0 };
    let sent = 0;
    for (const lead of await leadsToNudge(run)) {
      const wrote = await emitMemberNotice(tx, {
        userId: lead.user_id,
        copy: ntf28LeadWaiting(lead.conversation_id),
        entity: { type: 'conversation', id: lead.conversation_id },
        dedupeKey: ntf28DedupeKey(lead.conversation_id),
      });
      if (wrote) sent += 1;
    }
    return { sent };
  });
}

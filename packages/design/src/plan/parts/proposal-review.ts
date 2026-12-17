import type { PartProposalResult, PlanScene } from '@tatva/contracts';
import { applyPlanCommands } from '../commands';
import { partProposalCommand, type PartCommand } from './commands';
import { partChangeSummary } from './summary';

/**
 * AHS-P08.4: the pure rules both the web 3D editor's Tatva AI panel (AHS-P05.9) and the phone's
 * review screen use to show a stored part proposal, so the two read one rule and no second copy
 * exists. No words and no icons live here: each client keeps its own copy and styling. Nothing
 * here takes a number from Tatva AI; the change lines are code (`partChangeSummary`) on a copy of
 * the plan with the proposal's command run on it.
 */

/** An answer from the API that is not a success, as a closed set a client has words for. */
export type PartAssistError =
  | 'offline'
  | 'unavailable'
  | 'limit'
  | 'conflict'
  | 'expired'
  | 'checks_failed'
  | 'failed'
  | 'no_longer_fits';

/**
 * The API's error (status and code) as one of those. 404 is the route while `part_model` is off
 * on the server; 503 `AI_DISABLED` is the capability switched off (or no model key); status 0 is
 * no answer at all (offline).
 */
export function partAssistError(status: number, code: string): PartAssistError {
  if (status === 0) return 'offline';
  if (code === 'DESIGN_VERSION_CONFLICT' || code === 'PLAN_VERSION_NOT_FOUND') return 'conflict';
  if (code === 'PART_PROPOSAL_EXPIRED') return 'expired';
  if (code === 'PART_CHECKS_FAILED') return 'checks_failed';
  if (code === 'AI_LIMIT_REACHED' || code === 'RATE_LIMITED' || status === 429) return 'limit';
  if (
    code === 'AI_DISABLED' ||
    code === 'AI_PAUSED' ||
    code === 'AI_CONSENT_REQUIRED' ||
    status === 404 ||
    status === 503
  )
    return 'unavailable';
  return 'failed';
}

/**
 * A question is written by code on the server, and a Tatva AI question has its measurements
 * stripped there. The client checks again: a question with any digit in it is not shown; the
 * client's fixed question is, so no number from Tatva AI ever reaches the screen uncited. A param
 * the engine named by its key reads as words ("overall_depth" is "overall depth").
 */
export const safePartQuestion = (text: string, fallback: string): string =>
  /\d/.test(text) ? fallback : text.replace(/(?<=[a-z])_(?=[a-z])/g, ' ');

/** A proposal ready to show: its command, the plan with it applied, and the change in words. */
export interface ShownPartProposal {
  result: Extract<PartProposalResult, { kind: 'proposal' }>;
  command: PartCommand;
  preview: PlanScene;
  /** Code-written change lines ("Table length 1,200 mm to 1,500 mm"); empty when nothing moves. */
  lines: string[];
}

/**
 * The proposal on a copy of the plan as it is now. Null when it no longer applies (the piece is
 * gone, its family changed, or the engine refuses it): the plan is never changed here.
 */
export function showPartProposal(
  doc: PlanScene,
  result: Extract<PartProposalResult, { kind: 'proposal' }>,
  units: 'metric' | 'imperial' = 'metric',
): ShownPartProposal | null {
  const r = partProposalCommand(doc, result.proposal);
  if (!r.ok) return null;
  let preview: PlanScene;
  try {
    preview = applyPlanCommands(doc, [r.command]);
  } catch {
    return null;
  }
  // The lines in the person's units, not the plan file's.
  const said = partChangeSummary(
    { ...doc, display_units: units },
    { ...preview, display_units: units },
  );
  return { result, command: r.command, preview, lines: said ? said.split('; ') : [] };
}

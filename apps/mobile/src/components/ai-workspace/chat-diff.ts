/*
 * Design parity P1.7 (054 to 056): the rules of the chat's "Working on" chip and of the change
 * list under each reply, kept free of React so they are tested directly. Both read only what the
 * Tatva AI turn already returns (`WorkspaceTurn.intent`, `planned_changes`, `keep`, `action`) and
 * the live project payload; nothing is guessed.
 *
 * Not built here, on purpose: per-item "Added" or "Changed" tags (a planned change is a plain line
 * with no kind of its own), Accept or Accept all (ARD 10: a chat edit makes its version directly,
 * there is no accept step on the server), and a box drawn over the picture. The server keeps an
 * edit's drawn area (`workspace_edits.selection`, `mask_file_id`) but `WorkspaceEdit` does not
 * return it, and the payload's segment boxes belong to the current version's tap-to-select run,
 * tied to no turn; matching a turn's part name to a segment label would be a guess.
 */

import type { WorkspaceProject, WorkspaceTurn } from '@tatva/contracts';
import { chatAction, workingTurnId } from './chat-model';
import { CHAT_DIFF } from './chat-diff-copy';

type Payload = Pick<WorkspaceProject, 'versions' | 'runs' | 'edits'>;

/** The words of the "Working on" chip while a turn's image step runs, or null when none does. */
export function workingOnLine(turns: readonly WorkspaceTurn[], p: Payload): string | null {
  const id = workingTurnId(turns, p);
  if (!id) return null;
  const turn = turns.find((x) => x.id === id);
  const intent = turn?.intent ?? null;
  if (intent?.kind === 'edit') {
    return 'label' in intent.target
      ? CHAT_DIFF.workingOnPart(intent.target.label)
      : CHAT_DIFF.workingOnSelection;
  }
  if (intent?.kind === 'generate' || turn?.action?.kind === 'generation')
    return CHAT_DIFF.workingOnDesigns;
  return CHAT_DIFF.workingOnChange;
}

/**
 * Where a reply's planned changes stand: `applied` (an edit finished and made a version), `designs`
 * (a generation finished: new designs to choose from, nothing applied), `making` (its image step is
 * running, the same signal as the progress bubble), `saved` (a settings change, nothing made until
 * Generate), `not_made` (the turn failed) or `planned` (anything else: an answer that started
 * nothing, a blocked turn, an edit that stopped without a version). Only `planned` shows no tag.
 */
export type DiffState = 'applied' | 'designs' | 'making' | 'saved' | 'not_made' | 'planned';

export interface ChatDiff {
  changes: string[];
  keep: string[];
  state: DiffState;
  /** The number of the version a finished edit made ("New version N"), else null. */
  newVersion: number | null;
}

/** The change list of one assistant reply, or null when it plans no change and keeps nothing. */
export function chatDiff(turn: WorkspaceTurn, p: Payload): ChatDiff | null {
  if (turn.role !== 'assistant') return null;
  const changes = turn.planned_changes ?? [];
  const keep = turn.keep ?? [];
  if (changes.length === 0 && keep.length === 0) return null;
  const action = chatAction(turn, p);
  const a = turn.status === 'blocked' ? null : (turn.action ?? null);
  let state: DiffState = 'planned';
  if (action.failed) state = 'not_made';
  else if (a?.kind === 'settings') state = 'saved';
  else if (a?.kind === 'edit' && action.done && action.seeVersion) state = 'applied';
  else if (a?.kind === 'generation' && action.done) state = 'designs';
  else if (action.working) state = 'making';
  return {
    changes,
    keep,
    state,
    newVersion: state === 'applied' ? (action.seeVersion?.number ?? null) : null,
  };
}

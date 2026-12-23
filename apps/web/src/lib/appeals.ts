import type {
  AdminAppeal,
  AppealContentState,
  AppealOutcome,
  ModerationCase,
} from '@tatva/contracts';
import { REMOVAL_KIND } from './content-model';
import { CODE_WORD, REASON_WORD, TARGET_WORD } from './moderation';

/** PT-10 part 3: staff words for appeals and the one moderation queue. */

export const caseTargetWord = (t: ModerationCase['target_type']) =>
  t === 'file' ? 'Image' : TARGET_WORD[t];

/** The removal kind or the reason code of the hide, in staff words. */
export function decisionWord(a: Pick<AdminAppeal, 'kind' | 'decision_reason'>): string {
  const word =
    a.kind === 'removal'
      ? (REMOVAL_KIND as Record<string, string>)[a.decision_reason]
      : CODE_WORD[a.decision_reason];
  const w = word ?? a.decision_reason;
  return w.charAt(0).toUpperCase() + w.slice(1);
}

export const caseReasonWord = (c: ModerationCase) =>
  c.kind === 'removal' ? REMOVAL_KIND[c.reason] : REASON_WORD[c.reason];

/** Why this appeal cannot be decided by the reader; null when it can. */
export function blockedLine(
  a: Pick<AdminAppeal, 'can_decide' | 'original_staff' | 'outcome'>,
  role: 'ops' | 'support' | 'super_admin',
): string | null {
  if (a.outcome) return null;
  if (role === 'support') return 'Requires Ops role';
  if (a.can_decide) return null;
  return a.original_staff
    ? 'You made the first decision, so someone else must decide this appeal.'
    : 'The record does not say who made the first decision, so this appeal cannot be decided here.';
}

export const OUTCOME_WORD: Record<AppealOutcome, string> = {
  upheld: 'Decision kept',
  overturned: 'Decision changed',
};

/** What happened to the content, said after the decision. */
export const CONTENT_STATE_LINE: Record<AppealContentState, string> = {
  hidden: 'Decision kept. The content stays hidden and the member has been told.',
  restored: 'Content restored. The member has been told.',
  restoring:
    'The content is being put back. This can take a few minutes. The member has been told.',
  restored_not_public:
    'The hold is gone, but the project is not public yet. The member has been told.',
};

const RESTORE_REFUSED: Record<string, string> = {
  kind_not_restorable: 'This kind of content cannot be put back from here. Nothing was changed.',
  state_not_recorded:
    'The removal was made before Tatva recorded what it changed, so it cannot be undone here. Nothing was changed.',
  content_gone: 'The content no longer exists, so it cannot be put back. Nothing was changed.',
  other_decision_stands:
    'Another decision still keeps this content down. Decide that one first, or try again in a few minutes. Nothing was changed.',
};

/** A refused appeal decision in one line, or null for the shared save-failed line. */
export function appealRefusal(code: string, details: Record<string, unknown>): string | null {
  switch (code) {
    case 'APPEAL_DECIDED':
      return 'Someone already decided this appeal. Reload to see the outcome.';
    case 'APPEAL_SAME_STAFF':
      return 'You made the first decision, so someone else must decide this appeal.';
    case 'APPEAL_ORIGINAL_STAFF_UNKNOWN':
      return 'The record does not say who made the first decision, so this appeal cannot be decided here.';
    case 'APPEAL_RESTORE_UNAVAILABLE':
      return (
        RESTORE_REFUSED[String(details.reason)] ?? 'This cannot be put back. Nothing was changed.'
      );
    default:
      return null;
  }
}

/** FR-9: how many earlier rights notices stand on this member's content. */
export const noticesText = (n: number) =>
  `${n} earlier rights notice${n === 1 ? '' : 's'} on this member's content`;

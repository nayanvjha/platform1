import { LABELS } from './copy/labels';

/**
 * AI-12: the one wording of the label every Tatva AI concept picture carries when it is saved,
 * shared, sent or put on a project record. A concept picture is not a plan, not a quote and not a
 * measured design, so the label says so in the same words in the app, on the web, in exports and in
 * messages. Words only: no figure, no colour, no layout.
 */
export const AI_CONCEPT_LABEL = LABELS['labels.ai_concept.text'].en;
export const AI_CONCEPT_NOT_TO_SCALE = 'Not to scale';

/** AI-12: the words of "Save and share" that the phone and the web both say. */
export const SAVE_SHARE_COPY = {
  days: { 1: '1 day', 7: '7 days', 14: '14 days' },
  stopAll: 'Stop every link and send',
  stoppedAll: 'Every link and send of this design is stopped.',
  noneOpen: 'Nothing of this design is shared now.',
  /** FR-10: said wherever sharing stops. */
  copiesStay: 'Copies already sent are not removed.',
  offline: 'You are offline. Connect to save, share or download this picture.',
  ask: 'Ask a professional',
  askSays:
    'See professionals for this look. Check what they will see before you send it. It is a concept picture, not a plan.',
  /** FR-10: deleting one picture of a design. */
  remove: 'Delete this picture',
  removeSays: 'Takes it off this design and your home project, and stops its links.',
  removeTitle: 'Delete this picture?',
  removeBody:
    'It leaves this design, its results and your home project, and every link and send of it stops. Copies already sent are not removed. A moodboard you put it on keeps it. This cannot be undone.',
  removeYes: 'Delete picture',
  removeNo: 'Keep it',
  removed: 'Picture deleted.',
  removeFailed: 'We could not delete the picture. Try again.',
  removeRefused: {
    approved: 'You approved this picture. Withdraw your approval first, then delete it.',
    published: 'This picture is published. Withdraw its page first, then delete it.',
    under_review: 'This picture is being reviewed, so it cannot be deleted now.',
    original: 'This is your own photo. Delete the whole design to remove it.',
  } as Readonly<Record<string, string>>,
  moodboard: 'Make a moodboard',
  moodboardSays: 'Puts this picture and its colours on a moodboard, with its label.',
} as const;

/** FR-10: why a picture was not deleted, from the server's `details.reason`. */
export const removeRefusal = (details: Record<string, unknown>): string =>
  SAVE_SHARE_COPY.removeRefused[String(details.reason)] ?? SAVE_SHARE_COPY.removeFailed;

/** India is 5 h 30 min ahead of UTC all year. */
const IST_MS = 330 * 60_000;

/**
 * "Tatva AI concept, not measured. Not to scale. 19 Dec 2026" (the date is the picture's own, the
 * day it was in India, as every other date a member reads).
 */
export function aiConceptLabelLine(isoDate: string | null): string {
  const base = `${AI_CONCEPT_LABEL}. ${AI_CONCEPT_NOT_TO_SCALE}.`;
  if (!isoDate) return base;
  const d = new Date(new Date(isoDate).getTime() + IST_MS);
  if (Number.isNaN(d.getTime())) return base;
  const MONTHS = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
  ];
  return `${base} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

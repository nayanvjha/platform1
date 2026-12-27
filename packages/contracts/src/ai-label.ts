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
  ask: 'Ask a professional',
  askSays:
    'See professionals for this look. On your request, tick this picture to send it. It is a concept picture, not a plan.',
  moodboard: 'Make a moodboard',
  moodboardSays: 'Puts this picture and its colours on a moodboard, with its label.',
} as const;

/** "Tatva AI concept, not measured. Not to scale. 19 Dec 2026" (the date is the picture's own). */
export function aiConceptLabelLine(isoDate: string | null): string {
  const base = `${AI_CONCEPT_LABEL}. ${AI_CONCEPT_NOT_TO_SCALE}.`;
  if (!isoDate) return base;
  const d = new Date(isoDate);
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

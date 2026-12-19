/**
 * AI-12: the one wording of the label every Tatva AI concept picture carries when it is saved,
 * shared, sent or put on a project record. A concept picture is not a plan, not a quote and not a
 * measured design, so the label says so in the same words in the app, on the web, in exports and in
 * messages. Words only: no figure, no colour, no layout.
 */
export const AI_CONCEPT_LABEL = 'Tatva AI concept, not measured';
export const AI_CONCEPT_NOT_TO_SCALE = 'Not to scale';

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

/**
 * UX-03: the honest labels and the state strings, built from the copy catalogue (`./copy/labels`
 * and `./copy/states`, UX-09), where the words are changed and reviewed. Web, phone, share cards
 * and exports read these words; no model writes or changes them (UX-03 section 9). Every string
 * that names the assistant says "Tatva AI". Counsel has not reviewed the wording of `ai_concept` for public
 * claims, so it states what the picture is and is not, nothing about accuracy (North Star P5).
 *
 * `icon` is a name from `@tatva/icons`. A label always shows its icon and its text, never colour
 * alone, and is never removable (North Star P4).
 */
import type { CopyEntry } from './copy';
import { LABELS } from './copy/labels';
import { STATES } from './copy/states';

export const HONESTY_LABEL_KINDS = [
  'ai_concept',
  'estimate',
  'measured',
  'inferred',
  'verified',
] as const;
export type HonestyLabelKind = (typeof HONESTY_LABEL_KINDS)[number];

const LABEL_ICONS: Record<HonestyLabelKind, string> = {
  ai_concept: 'ai',
  estimate: 'estimate',
  measured: 'measure',
  inferred: 'status-info',
  verified: 'verified',
};

const eachLabel = <T>(of: (kind: HonestyLabelKind) => T) =>
  Object.fromEntries(HONESTY_LABEL_KINDS.map((k) => [k, of(k)])) as Record<HonestyLabelKind, T>;

export const HONESTY_LABELS = eachLabel<{ text: string; hint: string; icon: string }>((k) => ({
  text: LABELS[`labels.${k}.text`].en,
  hint: LABELS[`labels.${k}.hint`].en,
  icon: LABEL_ICONS[k],
}));

/** The five states every surface needs (UX-03 FR-2). */
export const STATE_KINDS = ['loading', 'empty', 'error', 'offline', 'denied'] as const;
export type StateKind = (typeof STATE_KINDS)[number];

const stateCopy = (locale: 'en' | 'hi') => {
  const w = (id: keyof typeof STATES): string => STATES[id][locale];
  return {
    loading: { label: w('states.loading.label') },
    empty: { title: w('states.empty.title') },
    error: {
      title: w('states.error.title'),
      line: w('states.error.line'),
      retry: w('states.error.retry'),
      retrying: w('states.error.retrying'),
      /** For a failed Tatva AI run where no allowance was used (SH-F20). */
      notCharged: w('states.error.not_charged'),
    },
    offline: { line: w('states.offline.line') },
    /** The same line for a browser. */
    offlineWeb: { line: w('states.offline.line_web') },
    denied: {
      title: w('states.denied.title'),
      line: w('states.denied.line'),
      request: w('states.denied.request'),
      back: w('states.denied.back'),
    },
  } as const;
};

/**
 * Default copy per state (UX-03 sections 6 and FR-8): what failed in plain words, whether the
 * member's work is safe, and one action. No codes are shown to members.
 */
export const STATE_COPY = stateCopy('en');

/** Words are reviewed only with the reviewer's name and the day (YYYY-MM-DD): never without both. */
export type CopyReview =
  | { state: 'draft' }
  | { state: 'reviewed'; reviewed_by: string; reviewed_on: `${number}-${number}-${number}` };

/** `draft` while any entry is; else the latest review among them. */
export function reviewOf(entries: readonly CopyEntry[]): CopyReview {
  let last: CopyReview = { state: 'draft' };
  for (const e of entries) {
    if (e.review === 'draft') return { state: 'draft' };
    if (last.state === 'draft' || e.reviewed_on > last.reviewed_on)
      last = { state: 'reviewed', reviewed_by: e.reviewed_by, reviewed_on: e.reviewed_on };
  }
  return last;
}

/**
 * UX-09: the review state of the Hindi words below, from their entries. `draft` until a native
 * speaker reviews them (the reviewer is a founder decision not yet recorded), so they show only
 * where the phone's Hindi preview is on and `REVIEWED_LOCALES` stays English only.
 */
export const LABELS_HI_REVIEW: CopyReview = reviewOf([
  ...Object.values(LABELS),
  ...Object.values(STATES),
]);

/** Hindi for the honest labels (draft, UX-09). Same keys as `HONESTY_LABELS`, icons unchanged. */
export const HONESTY_LABELS_HI = eachLabel<{ text: string; hint: string }>((k) => ({
  text: LABELS[`labels.${k}.text`].hi,
  hint: LABELS[`labels.${k}.hint`].hi,
}));

/** Hindi for the state copy (draft, UX-09). Same keys as `STATE_COPY`. */
export const STATE_COPY_HI = stateCopy('hi');

/**
 * "Last synced 14:05" for the offline strip; no clock, no suffix when the time is unknown.
 * `locale` 'hi' writes the Hindi draft (UX-09); anything else writes English.
 */
export function offlineLine(
  lastSync?: Date | null,
  where: 'phone' | 'web' = 'phone',
  locale: 'en' | 'hi' = 'en',
): string {
  const copy = locale === 'hi' ? STATE_COPY_HI : STATE_COPY;
  const base = where === 'web' ? copy.offlineWeb.line : copy.offline.line;
  if (!lastSync || Number.isNaN(lastSync.getTime())) return base;
  const hh = String(lastSync.getHours()).padStart(2, '0');
  const mm = String(lastSync.getMinutes()).padStart(2, '0');
  const synced = STATES['states.offline.last_synced'][locale];
  return `${base} ${synced.replace('{time}', `${hh}:${mm}`)}`;
}

/**
 * UX-03: the one catalogue of honest-label and state strings. Web, phone, share cards and exports
 * read these words; no model writes or changes them (UX-03 section 9). Every string that names the
 * assistant says "Tatva AI". Counsel has not reviewed the wording of `ai_concept` for public
 * claims, so it states what the picture is and is not, nothing about accuracy (North Star P5).
 *
 * `icon` is a name from `@tatva/icons`. A label always shows its icon and its text, never colour
 * alone, and is never removable (North Star P4).
 */
export const HONESTY_LABEL_KINDS = [
  'ai_concept',
  'estimate',
  'measured',
  'inferred',
  'verified',
] as const;
export type HonestyLabelKind = (typeof HONESTY_LABEL_KINDS)[number];

export const HONESTY_LABELS: Record<
  HonestyLabelKind,
  { text: string; hint: string; icon: string }
> = {
  ai_concept: {
    text: 'Tatva AI concept, not measured',
    hint: 'Tatva AI drew this as an idea. It is not a building drawing and its sizes are not checked.',
    icon: 'ai',
  },
  estimate: {
    text: 'Estimate, not a quote',
    hint: 'An indicative price to help you plan. The final price depends on the agreed scope and is confirmed by your professional.',
    icon: 'estimate',
  },
  measured: {
    text: 'Measured',
    hint: 'These sizes were taken from a measurement, not guessed.',
    icon: 'measure',
  },
  inferred: {
    text: 'Inferred, please check',
    hint: 'Worked out from other information. Check it against the room.',
    icon: 'status-info',
  },
  verified: {
    text: 'Verified',
    hint: 'Tatva checked the details marked here, such as identity or documents. It is not a guarantee of workmanship, quality or safety.',
    icon: 'verified',
  },
};

/** The five states every surface needs (UX-03 FR-2). */
export const STATE_KINDS = ['loading', 'empty', 'error', 'offline', 'denied'] as const;
export type StateKind = (typeof STATE_KINDS)[number];

/**
 * Default copy per state (UX-03 sections 6 and FR-8): what failed in plain words, whether the
 * member's work is safe, and one action. No codes are shown to members.
 */
export const STATE_COPY = {
  loading: { label: 'Loading' },
  empty: { title: 'Nothing here yet' },
  error: {
    title: 'Could not load this',
    line: 'Your work is safe.',
    retry: 'Retry',
    retrying: 'Trying again',
    /** For a failed Tatva AI run where no allowance was used (SH-F20). */
    notCharged: 'Not charged.',
  },
  offline: { line: 'You are offline. Showing what was saved on this phone.' },
  /** The same line for a browser. */
  offlineWeb: { line: 'You are offline. Showing what was saved on this device.' },
  denied: {
    title: 'You do not have access to this project',
    line: 'Ask the owner to invite you.',
    request: 'Request access',
    back: 'Back',
  },
} as const;

/** "Last saved 14:05" for the offline strip; no clock, no suffix when the time is unknown. */
export function offlineLine(lastSync?: Date | null, where: 'phone' | 'web' = 'phone'): string {
  const base = where === 'web' ? STATE_COPY.offlineWeb.line : STATE_COPY.offline.line;
  if (!lastSync || Number.isNaN(lastSync.getTime())) return base;
  const hh = String(lastSync.getHours()).padStart(2, '0');
  const mm = String(lastSync.getMinutes()).padStart(2, '0');
  return `${base} Last synced ${hh}:${mm}.`;
}

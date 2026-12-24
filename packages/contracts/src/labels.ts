/**
 * UX-03: the one catalogue of honest-label and state strings. Web, phone, share cards and exports
 * read these words; no model writes or changes them (UX-03 section 9). Every string that names the
 * assistant says "Tatva AI". Counsel has not reviewed the wording of `ai_concept` for public
 * claims, so it states what the picture is and is not, nothing about accuracy (North Star P5).
 *
 * `icon` is a name from `@tatva/icons`. A label always shows its icon and its text, never colour
 * alone, and is never removable (North Star P4).
 */
import { AI_CONCEPT_LABEL } from './ai-label';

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
    text: AI_CONCEPT_LABEL,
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

/**
 * UX-09: the review state of the Hindi words below. `draft` until a native speaker reviews them
 * (the reviewer is a founder decision not yet recorded), so they show only where the phone's Hindi
 * preview is on and `REVIEWED_LOCALES` stays English only. Product words people say in English
 * (Tatva AI, project, Verified) stay in English or Latin script where that is how they are said.
 */
export const LABELS_HI_REVIEW: CopyReview = { state: 'draft' };

/** Words are reviewed only with the reviewer's name and the day (YYYY-MM-DD): never without both. */
export type CopyReview =
  | { state: 'draft' }
  | { state: 'reviewed'; reviewed_by: string; reviewed_on: `${number}-${number}-${number}` };

type Strings<T> = { [K in keyof T]: T[K] extends string ? string : Strings<T[K]> };

/** Hindi for the honest labels (draft, UX-09). Same keys as `HONESTY_LABELS`, icons unchanged. */
export const HONESTY_LABELS_HI: Record<HonestyLabelKind, { text: string; hint: string }> = {
  ai_concept: {
    text: 'Tatva AI कॉन्सेप्ट, नापा हुआ नहीं',
    hint: 'Tatva AI ने इसे एक आइडिया की तरह बनाया है। यह बिल्डिंग ड्रॉइंग नहीं है और इसके साइज़ जाँचे नहीं गए हैं।',
  },
  estimate: {
    text: 'अनुमान, कोटेशन नहीं',
    hint: 'प्लान करने में मदद के लिए एक अंदाज़न कीमत। आख़िरी कीमत तय हुए काम पर निर्भर है और आपके प्रोफ़ेशनल उसे पक्का करते हैं।',
  },
  measured: {
    text: 'नापा हुआ',
    hint: 'ये साइज़ नाप कर लिए गए हैं, अंदाज़े से नहीं।',
  },
  inferred: {
    text: 'अंदाज़ा, कृपया जाँच लें',
    hint: 'दूसरी जानकारी से निकाला गया है। कमरे से मिलाकर जाँच लें।',
  },
  verified: {
    text: 'Verified',
    hint: 'Tatva ने यहाँ बताई गई बातें जाँची हैं, जैसे पहचान या दस्तावेज़। यह कारीगरी, क्वालिटी या सुरक्षा की गारंटी नहीं है।',
  },
};

/** Hindi for the state copy (draft, UX-09). Same keys as `STATE_COPY`. */
export const STATE_COPY_HI: Strings<typeof STATE_COPY> = {
  loading: { label: 'लोड हो रहा है' },
  empty: { title: 'अभी यहाँ कुछ नहीं है' },
  error: {
    title: 'यह लोड नहीं हो सका',
    line: 'आपका काम सुरक्षित है।',
    retry: 'फिर से कोशिश करें',
    retrying: 'फिर से कोशिश हो रही है',
    notCharged: 'कोई चार्ज नहीं लगा।',
  },
  offline: { line: 'आप ऑफ़लाइन हैं। इस फ़ोन पर सेव की हुई चीज़ें दिख रही हैं।' },
  offlineWeb: { line: 'आप ऑफ़लाइन हैं। इस डिवाइस पर सेव की हुई चीज़ें दिख रही हैं।' },
  denied: {
    title: 'आपके पास इस प्रोजेक्ट का एक्सेस नहीं है',
    line: 'मालिक से कहें कि वे आपको इनवाइट करें।',
    request: 'एक्सेस माँगें',
    back: 'वापस',
  },
};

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
  return locale === 'hi' ? `${base} आख़िरी सिंक ${hh}:${mm}।` : `${base} Last synced ${hh}:${mm}.`;
}

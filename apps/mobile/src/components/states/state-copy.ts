import { catalogued } from '@/lib/t';

/**
 * UX-09: the states kit's words on the phone, from the shared catalogue. Hindi shows only when the
 * person picks it (the preview Language row); a phone set to Hindi still opens in English until
 * the review is recorded (`REVIEWED_LOCALES`). Read inside render so a language change shows on
 * the next screen.
 */
export const STATE_TEXT = catalogued({
  loading: { label: 'states.loading.label' },
  empty: { title: 'states.empty.title' },
  error: {
    title: 'states.error.title',
    line: 'states.error.line',
    retry: 'states.error.retry',
    retrying: 'states.error.retrying',
    notCharged: 'states.error.not_charged',
  },
  offline: { line: 'states.offline.line' },
  denied: {
    title: 'states.denied.title',
    line: 'states.denied.line',
    request: 'states.denied.request',
    back: 'states.denied.back',
  },
  requested: 'states.denied.requested',
  /** A part of Tatva that is switched off, in the words of `NotAvailableScreen`. */
  off: { title: 'states.not_available.title', line: 'states.not_available.body' },
});

/** The honest labels' text and hint per locale; the icon stays `HONESTY_LABELS[kind].icon`. */
export const LABEL_TEXT = catalogued({
  ai_concept: { text: 'labels.ai_concept.text', hint: 'labels.ai_concept.hint' },
  estimate: { text: 'labels.estimate.text', hint: 'labels.estimate.hint' },
  measured: { text: 'labels.measured.text', hint: 'labels.measured.hint' },
  inferred: { text: 'labels.inferred.text', hint: 'labels.inferred.hint' },
  verified: { text: 'labels.verified.text', hint: 'labels.verified.hint' },
});

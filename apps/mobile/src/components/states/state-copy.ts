import { HONESTY_LABELS, HONESTY_LABELS_HI, STATE_COPY, STATE_COPY_HI } from '@tatva/contracts';
import { localised } from '@/lib/i18n';

const LABEL_WORDS = Object.fromEntries(
  Object.entries(HONESTY_LABELS).map(([k, l]) => [k, { text: l.text, hint: l.hint }]),
) as Record<keyof typeof HONESTY_LABELS, { text: string; hint: string }>;

/**
 * UX-09: the states kit's words on the phone, English from the shared catalogue with the Hindi
 * draft laid over it. Hindi shows only when the person picks it (the preview Language row); a
 * phone set to Hindi still opens in English until the review is recorded (`REVIEWED_LOCALES`).
 * Read inside render so a language change shows on the next screen.
 */
export const STATE_TEXT = localised({
  en: {
    ...STATE_COPY,
    requested: 'Asked. The owner has been told.',
  },
  hi: {
    ...STATE_COPY_HI,
    requested: 'माँग भेज दी गई। मालिक को बता दिया गया है।',
  },
});

/** The honest labels' text and hint per locale; the icon stays `HONESTY_LABELS[kind].icon`. */
export const LABEL_TEXT = localised({ en: LABEL_WORDS, hi: HONESTY_LABELS_HI });

import { localised } from '@/lib/i18n';

/** SMC-10: a sentence read into filters before anything is searched (the website says the same). */
export const UNDERSTOOD = localised({
  en: {
    title: 'What we understood',
    /** With no filter, found or left, "Show results" sends the sentence itself. */
    nothing: 'No filters. Show results searches your words as you typed them.',
    fromTatvaAi: 'From Tatva AI',
    fromWords: 'From your words',
    unknown: 'Not understood',
    amount: 'Budget is chosen by band, not by amount',
    notHere: 'Not used here',
    simple: 'Simple search used',
    show: 'Show results',
  },
});

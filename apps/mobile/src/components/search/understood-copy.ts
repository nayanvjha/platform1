import { localised } from '@/lib/i18n';

/** SMC-10: a sentence read into filters before anything is searched (the website says the same). */
export const UNDERSTOOD = localised({
  en: {
    title: 'What we understood',
    /** With no filter, found or left, "Show results" sends the sentence itself. */
    nothing: 'No filters. Show results searches your words as you typed them.',
    fromTatvaAi: 'From Tatva AI',
    fromWords: 'From your words',
    fromAmount: 'From your amount',
    /** A budget band shows itself and the words it came from. */
    fromSaid: (words: string) => `From “${words}”`,
    /** A band always says what it rests on (D-SMC-12). */
    amountBasis: (n: number, date: string) =>
      `From your amount, using ${n} Tatva ${n === 1 ? 'quotation' : 'quotations'} as of ${date}`,
    unknown: 'Not understood',
    amount: 'Budget is chosen by band, not by amount',
    notHere: 'Not used here',
    /** PT-06 FR-6: Tatva AI did not read this sentence; the word lists did. */
    simple: 'Matched by words',
    show: 'Show results',
  },
});

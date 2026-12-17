/** G-04 task 6: the site search page (`docs/05_WEBSITE.md` 4.5). No photo search. */
export const SEARCH_COPY = {
  title: 'Search',
  label: 'Search designs, products and professionals',
  placeholder: 'For example, pooja corner',
  submit: 'Search',
  /** SMC-07, while suggestions are on. It never names Tatva AI: the website has no place to ask yet. */
  placeholderSuggest: 'Search ideas, products, materials',
  suggest: {
    title: 'Suggestions',
    count: (n: number) => (n === 1 ? '1 suggestion' : `${n} suggestions`),
  },
  groups: { designs: 'Designs', products: 'Products', professionals: 'Professionals' },
  seeAll: 'See all',
  empty: (q: string) => `No results for "${q}"`,
  suggestions: 'Popular searches',
  failed: "Search isn't working right now. Try again in a moment.",
  photo: 'Search by photo is not set up.',
  /** SMC-10: a sentence read into filters, shown before anything is searched. */
  describe: {
    toggle: 'Describe it',
    label: 'Describe the room you have in mind',
    hint: 'For example: warm minimal living room with teak and beige',
    submit: 'See filters',
    reading: 'Reading your words',
    understood: 'What we understood',
    /** With no filter, found or left, "Show results" sends the sentence itself. */
    nothing: 'No filters. Show results searches your words as you typed them.',
    remove: (label: string) => `Remove ${label}`,
    fromTatvaAi: 'From Tatva AI',
    fromWords: 'From your words',
    fromAmount: 'From your amount',
    /** A band always says what it rests on (D-SMC-12). */
    amountBasis: (n: number, date: string) =>
      `From your amount, using ${n} Tatva ${n === 1 ? 'quotation' : 'quotations'} as of ${date}`,
    unknown: 'Not understood',
    amount: 'Budget is chosen by band, not by amount',
    notHere: 'Not used here',
    simple: 'Simple search used',
    show: 'Show results',
    results: 'Ideas that match',
    count: (n: number, more: boolean) =>
      more ? `${n} ideas shown, more below` : n === 1 ? '1 idea' : `${n} ideas`,
    more: 'More ideas',
    empty: 'No ideas for that yet. Remove a filter to see more.',
    products: 'Search products instead',
    offline: "You're offline. Try again when connected.",
    refused: 'Use 2 to 100 characters, in words, without a phone number.',
    busy: 'Too many searches. Try again in a minute.',
    failed: "We couldn't read that. Try again.",
    failedResults: "We couldn't load ideas. Try again.",
  },
} as const;

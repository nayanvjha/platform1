/** G-04 task 6: the site search page (`docs/05_WEBSITE.md` 4.5). No photo search. */
export const SEARCH_COPY = {
  title: 'Search',
  label: 'Search designs, products and professionals',
  placeholder: 'For example, pooja corner',
  submit: 'Search',
  /** PT-06: one search with a scope. */
  scope: {
    label: 'Search in',
    names: {
      all: 'All',
      ideas: 'Ideas',
      professionals: 'Professionals',
      boards: 'My boards',
    },
  },
  shown: (n: number) => (n === 1 ? '1 result shown' : `${n} results shown`),
  relax: (label: string, n: number) => `Remove ${label} to see ${n} more`,
  boards: {
    label: 'Search my boards',
    placeholder: 'Search notes, sections and saved ideas',
    prompt: 'Find anything on your boards by a note, a section, a title or what you liked.',
    searching: 'Searching your boards',
    results: 'Boards that match',
    count: (n: number) => (n === 1 ? '1 board' : `${n} boards`),
    empty: (q: string) => `Nothing on your boards matches "${q}"`,
    line: (items: number, shared: boolean) =>
      [
        items > 0 ? `${items} ${items === 1 ? 'match' : 'matches'}` : 'Matches the name',
        shared ? 'shared with you' : null,
      ]
        .filter(Boolean)
        .join(', '),
    more: (n: number) => `and ${n} more on this board`,
    match: {
      note: (text: string) => `Note: ${text}`,
      title: (text: string) => `Saved: ${text}`,
      section: (text: string) => `Section: ${text}`,
      liked: (text: string) => `You liked: ${text}`,
    },
    offline: "You're offline. Try again when connected.",
    busy: 'Too many searches. Try again in a minute.',
    failed: "We couldn't search your boards. Try again.",
    retry: 'Try again',
  },
  /** SMC-07, while suggestions are on. It never names Tatva AI: the website has no place to ask yet. */
  placeholderSuggest: 'Search ideas, products, materials',
  suggest: {
    title: 'Suggestions',
    count: (n: number) => (n === 1 ? '1 suggestion' : `${n} suggestions`),
    groups: {
      rooms: 'Rooms',
      styles: 'Styles',
      professionals: 'Professionals',
      cities: 'Cities',
      details: 'Materials and details',
    },
  },
  groups: {
    ideas: 'Ideas',
    designs: 'Designs',
    products: 'Products',
    professionals: 'Professionals',
  },
  seeAll: 'See all',
  empty: (q: string) => `No results for "${q}"`,
  suggestions: 'Popular searches',
  sample: 'Sample',
  /** PT-06 FR-4: what a sentence about a professional was read as, above the results. */
  readAs: (parts: readonly string[]) => `Searched for: ${parts.join('; ')}.`,
  notUsedHere: (parts: readonly string[]) => `Not used here: ${parts.join(', ')}.`,
  noPicture: 'No photo yet',
  failed: "Search isn't working right now. Try again in a moment.",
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
    /** PT-06 FR-7: a budget band and the words it came from. */
    fromSaid: (words: string) => `From "${words}"`,
    /** A band always says what it rests on (D-SMC-12). */
    amountBasis: (n: number, date: string) =>
      `From your amount, using ${n} Tatva ${n === 1 ? 'quotation' : 'quotations'} as of ${date}`,
    unknown: 'Not understood',
    amount: 'Budget is chosen by band, not by amount',
    notHere: 'Not used here',
    /** PT-06 FR-6: Tatva AI did not read this sentence; the word lists did. */
    simple: 'Matched by words',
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

/** The id of the box that searches My boards: read by the page on the server and by the box itself. */
export const BOARDS_FIELD = 'boards-q';

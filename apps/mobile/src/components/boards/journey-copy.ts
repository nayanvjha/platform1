/** SMC-26: the words of the links from a board to its project, its products and their suppliers. */
export const JOURNEY_BOARD = {
  useInProject: 'Use in project',
  /** INT-01 AC-6: the one-tap save on the board itself. */
  saveTo: (project: string) => `Save to ${project}`,
  inProject: (projects: readonly string[]) => `Saved in ${projects.join(', ')}`,
  startProject: 'Start project',
  startProjectLine: 'You have no home project yet. Start one and this board goes into it.',
  startIdeaLine: 'You have no home project yet. Start one, then save this idea into it.',
  /** The project was made and the board was not added: say both, so nothing is made twice. */
  boardNotAdded: (project: string) =>
    `${project} is ready, but this board was not added. Tap the project to add it.`,
  didNotOpen: 'That didn’t open. Try again.',

  compare: 'Compare materials',
  comparePick: (max: number) => `Choose two or three. ${max} fit side by side.`,
  compareNow: (n: number) => (n < 2 ? 'Compare' : `Compare ${n} products`),
  compareTwo: 'Choose at least two products.',
  compareNeedsTwo: 'Save two or more products to this board to compare them.',

  quotes: 'Request supplier quotes',
  quotesTitle: 'Request quotes',
  /** No price here (D-EC-0601), no cart (D-EC-12): each question is one supplier's, sent by hand. */
  quotesLine:
    'Ask about one product at a time. You read each question and agree before it is sent. Any price comes from the supplier, not from Tatva.',
  quoteText: (product: string) => `Please send me a quote for ${product}.`,
  quoteAsk: 'Ask for a quote',
  quoteChecking: 'Checking the supplier',
  quoteAsked: 'You have asked about this. See your question',
  quoteClosed: 'This supplier cannot take questions on Tatva yet.',
  quoteGone: 'No longer listed on Tatva',
  quoteNone: 'No products on this board yet',
  quoteNoneBody: 'Save products to the board, then ask their suppliers here.',
  quoteFailed: 'We couldn’t load this board’s products',
  quoteFailedBody: 'Check your connection and try again.',
} as const;

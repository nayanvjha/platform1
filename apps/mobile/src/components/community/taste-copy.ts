import type { TasteBudgetBand, TasteRoom } from '@tatva/contracts';
import { localised } from '@/lib/i18n';

/**
 * PT-01 and PT-02 words (FR-8, AC-6): every room and style tile label has its own string key here,
 * so the Hindi review can translate them; a style the taxonomy adds later falls back to its own
 * name until it has a key. Product copy follows the naming rule; no em dashes.
 */
export const TASTE = localised({
  en: {
    stepTitle: 'What are you looking for?',
    stepIntro: 'Pick rooms and styles you like. We use them only to order your Ideas.',
    privacy: 'Used only to order your Ideas. Never shown to anyone else.',
    rooms: 'Rooms',
    styles: 'Styles',
    trades: 'What you do',
    count: (n: number, min: number) =>
      n < min ? `${n} chosen, pick at least ${min}` : `${n} chosen`,
    full: (max: number) => `${max} chosen, the most you can pick`,
    continue: 'Continue',
    skip: 'Skip',
    back: 'Back',
    finish: 'Finish',
    cityTitle: 'Where is your home?',
    cityLabel: 'Search your city',
    cityNone: 'No city matches that',
    budgetTitle: 'Budget feel',
    roleProfessional: 'I am a professional looking for ideas',
    roleHomeowner: 'I am a homeowner',
    loading: 'Loading choices',
    loadFailedTitle: 'Could not load the choices',
    loadFailedMessage: 'Your picks are kept. Try again.',
    offline: "You're offline. Connect to change your taste.",
    savedOffline: 'Saved when you are online',
    saveFailed: 'Could not save. Your picks are kept.',
    saved: 'Your taste is saved',
    yourTaste: 'Your taste',
    notSet: 'Not set',
    chosenCount: (n: number) => `${n} chosen`,
    cityGroup: 'City',
    budgetGroup: 'Budget feel',
    seeFewerGroup: 'You see fewer of',
    none: 'Nothing yet',
    remove: (label: string) => `Remove ${label}`,
    stopSeeingFewer: (label: string) => `See ${label} again`,
    change: 'Change my picks',
    reset: 'Reset my taste',
    resetTitle: 'Reset your taste?',
    resetBody: 'Every pick, your city, budget feel and See fewer answers are deleted.',
    resetConfirm: 'Reset',
    resetDone: 'Your taste was reset',
    keepThree: 'Keep at least 3 picks, or reset your taste',
    cardTitle: 'Tell us your taste',
    cardBody: 'Pick a few rooms and styles and Ideas will lead with them.',
    cardAction: 'Pick my taste',
    cardDismiss: 'Not now',
    cardNever: 'Do not show again',
    selected: 'selected',
  } as const,
});

/** FR-1 room tiles (12), each with its own key. */
export const TASTE_ROOM = localised({
  en: {
    living: 'Living room',
    bedroom: 'Bedroom',
    master_bedroom: 'Master bedroom',
    kids_bedroom: 'Kids bedroom',
    kitchen: 'Kitchen',
    dining: 'Dining room',
    bathroom: 'Bathroom',
    balcony: 'Balcony',
    study: 'Study',
    pooja: 'Pooja room',
    foyer: 'Foyer',
    utility: 'Utility',
  } satisfies Record<TasteRoom, string>,
});

/** FR-1 style tiles: the taxonomy's styles, each with its own key (AC-6). */
export const TASTE_STYLE: Record<string, string> = localised({
  en: {
    'warm-modern': 'Warm modern',
    japandi: 'Japandi',
    contemporary: 'Contemporary',
    'contemporary-indian': 'Contemporary Indian',
    'modern-indian': 'Modern Indian',
    'contemporary-luxury': 'Contemporary luxury',
    scandinavian: 'Scandinavian',
    minimal: 'Minimal',
    'mid-century-modern': 'Mid-century modern',
    industrial: 'Industrial',
    mediterranean: 'Mediterranean',
    'traditional-indian': 'Traditional Indian',
    transitional: 'Transitional',
    'art-deco': 'Art deco',
    rustic: 'Rustic',
    'contemporary-classic': 'Contemporary classic',
    biophilic: 'Biophilic',
  },
});

/** FR-2: the four HZ-01 bands plus "Not sure". */
export const TASTE_BUDGET = localised({
  en: {
    under_5l: 'Under 5 lakh',
    '5_to_15l': '5 to 15 lakh',
    '15_to_40l': '15 to 40 lakh',
    '40l_plus': '40 lakh and above',
    not_sure: 'Not sure',
  } satisfies Record<TasteBudgetBand, string>,
});

export const styleLabel = (slug: string, fallback?: string) =>
  TASTE_STYLE[slug] ?? fallback ?? slug;

/** PT-02 words: the tile menu, Why and See fewer. */
export const FEED_WHY = localised({
  en: {
    why: 'Why am I seeing this',
    seeFewer: 'See fewer like this',
    whyTitle: 'Why you see this',
    becauseStyle: (style: string) => `Because you like ${style}`,
    becauseRoom: (room: string) => `Because you like ${room}`,
    followed: 'From a professional you follow',
    inCity: (city: string) => `In your city, ${city}`,
    different: 'Something different',
    notPersonal: 'Your Ideas are in the newest order. Pick your taste to change that.',
    changeTaste: 'Change my taste',
    rulePersonal: 'Ordered by your picks, then newest work. No one pays to appear in Ideas.',
    rulePublished: 'Newest work first. No one pays to appear in Ideas.',
    whyFailed: 'Could not load the reason. Try again.',
    seeFewerTitle: 'What is not right?',
    notMyStyle: 'Not my style',
    wrongRoom: 'Wrong room',
    tooExpensive: 'Too expensive',
    alreadySeen: 'Already seen',
    seeingFewer: 'You will see fewer like this',
    undo: 'Undo',
    seeFewerFailed: 'Could not save that. Try again.',
  } as const,
});

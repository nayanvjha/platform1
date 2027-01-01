/**
 * Discovery copy (P8), exact from the main sheets (tatva-discover, tatva-professional-profile,
 * tatva-trust-safety). Lines the sheets mark PROPOSED are marked here too.
 *
 * P3.1 (design parity 114, 119): HOME, PROFILE, CONTACT and the reply-time line carry Hindi
 * (P0.1 convention, `packages/core/src/i18n/README.md`). Every Hindi word here needs a native
 * speaker's review before Hindi is switched on for real users (TODO(P3.1-hi-review)). Legal,
 * privacy and verification wording stays English until counsel signs it off (TODO(P3.1-hi-legal)).
 */
import { localised } from '@/lib/i18n';

export const ANYWHERE = 'Anywhere in Gurugram';

export const AREA_SHEET = {
  title: 'Choose an area', // PROPOSED
  noSavedArea: 'This changes what you see now. To set your home area, go to Account.', // PROPOSED
  search: 'Search areas', // PROPOSED
  noMatch: (q: string) => `No Gurugram area matches '${q}'.`,
  noMatchHelp: 'Check the spelling.',
  failed: "We couldn't load the list of areas.",
  failedHelp: 'Try again.',
  retry: 'Try again',
} as const;

export const ORDERING = {
  title: 'How results are ordered',
  missing: "We couldn't load this explanation. Close this and try again.", // PROPOSED
  close: 'Close',
} as const;

export const TRADES = {
  showAll: 'Show all trades', // PROPOSED
  showFewer: 'Show fewer trades', // PROPOSED
} as const;

export const FILTERS = {
  title: 'Filters',
  clearAll: 'Clear all',
  trade: 'Trade',
  area: 'Area',
  areaLimit: 'Choose up to 5.', // PROPOSED
  showAllAreas: 'Show all areas', // PROPOSED
  experience: 'Experience',
  any: 'Any',
  years: (n: 3 | 5 | 10) => `${n}+ years`,
  show: (n: number) => `Show ${n} ${n === 1 ? 'professional' : 'professionals'}`,
  counting: 'Show professionals',
  countFailed: 'Show results',
  none: 'No matches',
  /** Names the choices to loosen (H-31 "Filter sheet, zero with advice"). */
  zeroAdvice: (f: {
    categoryId: string | null;
    localityIds: readonly string[];
    minYears: number | null;
  }) => {
    const ways = [
      f.minYears ? 'removing Experience' : null,
      f.localityIds.length > 0 ? 'choosing Anywhere in Gurugram' : null,
      f.categoryId && !f.minYears && f.localityIds.length === 0 ? 'choosing another trade' : null,
    ].filter(Boolean);
    return `No verified professionals match all of these.${ways.length ? ` Try ${ways.join(' or ')}.` : ''}`;
  },
  offline: 'Search needs a connection.',
} as const;

const CONTACT_EN = {
  never: (first: string) => `Tatva never shares phone numbers. Message ${first} here to start.`,
  message: (first: string) => `Message ${first}`,
  offline: (first: string) => `Connect to contact ${first}.`,
  restricted: "Your account is restricted, so you can't send messages right now.", // PROPOSED
} as const;

export const CONTACT = localised({
  en: CONTACT_EN,
  hi: {
    // TODO(P3.1-hi-legal): `never` is a privacy promise; it stays English until counsel signs off.
    // `restricted` stays English too: the Idea screen shares it, and only the six screens change.
    message: (first: string) => `${first} को संदेश भेजें`,
    offline: (first: string) => `${first} से संपर्क करने के लिए इंटरनेट से जुड़ें।`,
  },
});

// TODO(P3.1-hi-legal): what verification checks and does not guarantee stays English in Hindi
// until counsel signs off the wording (reference 119 draws it in Hindi).
export const FACTS = {
  title: 'What Tatva checked',
  intro: (first: string, month: string) =>
    `Our team checked these before ${first}'s profile appeared on Tatva. Verified ${month}.`, // PROPOSED
  /** With no check to list, never "these". */
  introNone: (first: string, month: string) => `Tatva verified ${first}'s profile in ${month}.`, // PROPOSED
  limitEyebrow: "What verification doesn't mean",
  limitBody:
    "We check who someone is and that their business is real. We don't inspect or guarantee the quality of their work. Look at their projects and ask questions before you hire.",
  limitLine: 'Verification is not a guarantee of work quality.', // counsel placeholder (QA-27)
  ordering:
    'Our team checks professionals before they appear. Profiles marked Sample are examples. No one pays to appear higher.',
  orderingLink: 'How results are ordered',
  howItWorks: 'How verification works',
  close: 'Close',
  failed: "We couldn't load what was checked. Close this and try again.", // PROPOSED
  rowLabel: 'Verified by Tatva. See what was checked',
} as const;

export const PAIR = { before: 'Before', after: 'After' } as const;

/** "Interior Designer" to "ID", "Carpenter" to "Ca", "Civil/Site" to "CS" (the sheet's marks). */
export function monogram(name: string): string {
  const words = name.split(/[\s/]+/).filter(Boolean);
  if (words.length >= 2) return `${words[0]![0]}${words[1]![0]}`.toUpperCase();
  const w = words[0] ?? '';
  return `${w.charAt(0).toUpperCase()}${w.charAt(1).toLowerCase()}`;
}

/** A first name for "Message {first name}" (QA-13): the display name's first word. */
export function firstName(displayName: string): string {
  return displayName.trim().split(/\s+/)[0] ?? displayName;
}

/** "Sector 56", "Sector 56, DLF Phase 2", "Sector 56, DLF Phase 2 +3" (DISCOVERY-007). */
export function shortList(names: readonly string[], max = 2): string {
  const shown = names.slice(0, max).join(', ');
  return names.length > max ? `${shown} +${names.length - max}` : shown;
}

/** The reply-time line's words, one function per unit (P3.1). */
export const REPLIES = localised({
  en: {
    minutes: (n: number) => `Usually replies in ${n} ${n === 1 ? 'minute' : 'minutes'}`,
    hours: (n: number) => `Usually replies in ${n} ${n === 1 ? 'hour' : 'hours'}`,
    days: (n: number) => `Usually replies in ${n} ${n === 1 ? 'day' : 'days'}`,
  },
  hi: {
    minutes: (n: number) => `आम तौर पर ${n} मिनट में जवाब देते हैं`,
    hours: (n: number) => `आम तौर पर ${n} ${n === 1 ? 'घंटे' : 'घंटों'} में जवाब देते हैं`,
    days: (n: number) => `आम तौर पर ${n} ${n === 1 ? 'दिन' : 'दिनों'} में जवाब देते हैं`,
  },
});

/** "Usually replies in 3 hours" only when the server sends a median (DISCOVERY-007). */
export function repliesIn(seconds: number | null): string | null {
  if (seconds === null) return null;
  const minutes = Math.max(1, Math.round(seconds / 60));
  if (minutes < 60) return REPLIES.minutes(minutes);
  const hours = Math.round(minutes / 60);
  if (hours < 24) return REPLIES.hours(hours);
  const days = Math.round(hours / 24);
  return REPLIES.days(days);
}

/** H-30 Discover (tatva-discover). */
export const DISCOVER = {
  title: 'Discover',
  search: 'Search professionals',
  /** H-30: the 44 filter IconButton beside the search field (discover sheet). */
  filters: 'Filters',
  tradesGroup: 'Trades',
  allTrades: 'All trades',
  tradesFailed: "The list of trades didn't load.",
  tradesRetry: 'Load the trades again',
  /** With a sample in the list, the heading does not call everyone in it verified. */
  heading: (area: string | null, samples = false) =>
    `${samples ? 'Professionals' : 'Verified professionals'} in ${area ?? 'Gurugram'}`,
  loading: 'Loading professionals',
  loadMore: 'Load more',
  loadingMore: 'Loading',
  moreFailed: "We couldn't load more. Try again.", // PROPOSED
  verifiedOnly: 'Only verified professionals appear on Tatva.',
  withSamples: 'Profiles marked Sample are examples and do not reply. Everyone else is verified.',
  ordering: 'How results are ordered',
  seenBoth: (area: string, samples = false) =>
    `You've seen both ${samples ? '' : 'verified '}professionals in ${area}.`, // PROPOSED
  showAllGurugram: 'Show all of Gurugram',
  zeroTrade: (trade: string, area: string | null) =>
    `No verified ${trade} professionals in ${area ?? 'Gurugram'} yet.`,
  related: 'Related trades:',
  searchAll: (n: number) => `Search all of Gurugram (${n})`,
  clearFilters: 'Clear filters',
  emptyArea: (area: string) => `We're verifying professionals in ${area}.`,
  emptyAreaBody: 'Nobody in this area has finished verification yet.', // PROPOSED
  refreshFailed: "We couldn't refresh results.",
  refreshFailedBody: 'Showing what we last loaded.',
  loadFailed: "We couldn't load professionals.", // PROPOSED
  loadFailedBody: 'Check your connection and try again.',
  retry: 'Try again',
  invalid: "Some filters weren't valid and were cleared.",
  waitCaption: (s: number) => `You can search again in ${s} ${s === 1 ? 'second' : 'seconds'}.`, // PROPOSED
  waitBanner: (s: number) =>
    `You're searching very quickly. Please wait ${s} ${s === 1 ? 'second' : 'seconds'} and try again.`,
  offline: 'Search needs a connection.',
  lastUpdated: (time: string) => `Last updated ${time}`,
} as const;

/** H-31 results and the search field (tatva-discover). */
export const RESULTS = {
  label: 'Search professionals',
  placeholder: 'Search by name, business, trade or service',
  byTrade: 'Search by trade', // PROPOSED
  /** The search typed but not run yet: the keyboard's Search key is not the only way to run it. */
  searchFor: (text: string) => `Search for "${text}"`, // PROPOSED
  /** A budget filter read from a sentence says the words it came from (PT-06 FR-7). */
  budgetFrom: (band: string, words: string) => `${band}, from "${words}"`, // PROPOSED
  short: 'Type at least 2 characters.', // PROPOSED
  tooLong: 'Searches can be up to 80 characters.', // PROPOSED
  digits: 'Search by name, trade or service',
  count: (n: number) => `${n} verified ${n === 1 ? 'professional' : 'professionals'}`,
  loading: 'Loading results',
  noText: (q: string) => `No professionals match '${q}'.`,
  noTextHelp: "Check the spelling or search by trade, like 'carpenter' or 'false ceiling'.",
  noFilters: 'No verified professionals match all of this.',
  clearAllFilters: 'Clear all filters',
  clearAll: 'Clear all',
  failed: "We couldn't run this search.", // PROPOSED
  failedBody: 'Check your connection and try again.',
  keptFailed: "We couldn't refresh results. Try again.",
  seenOne: (sample = false) =>
    sample ? "You've seen the 1 professional." : "You've seen the 1 verified professional.", // PROPOSED
  seenAll: (n: number, samples = false) =>
    `You've seen all ${n} ${samples ? '' : 'verified '}professionals.`, // PROPOSED
  years: (n: number) => `${n}+ years`,
  /** Over results kept on the phone, opened with no connection (HZ-06 section 6). */
  saved: 'Saved results',
  relax: (filter: string, more: number) => `Remove ${filter} to see ${more} more`,
} as const;

/** H-32 profile (tatva-professional-profile, tatva-global-states). */
const PROFILE_EN = {
  /** On a staging sample: it was never checked, so it never says Verified. */
  sampleNote: 'This is a sample profile, for trying the app. Nobody will answer it.',
  loading: 'Loading the profile',
  share: 'Share profile',
  back: 'Back',
  worksIn: (names: string) => `Works in ${names}`,
  andMore: (n: number) => `and ${n} more`, // PROPOSED
  areasTitle: 'Works in', // PROPOSED
  years: (n: number) => `${n} ${n === 1 ? 'year' : 'years'} of experience`,
  team: (n: number) => `Team of ${n}`,
  work: 'Work',
  noWork: (first: string) => `${first} hasn't published any projects right now.`,
  showAllProjects: (n: number) => `Show all ${n} projects`, // PROPOSED
  photos: (n: number) => `${n} ${n === 1 ? 'photo' : 'photos'}`,
  aiShort: 'Edited or created with AI',
  about: 'About',
  readMore: 'Read more', // PROPOSED
  services: 'Services',
  failed: "We couldn't load this profile",
  failedBody: 'Check your connection and try again.',
  goneTitle: 'This professional is no longer available',
  goneBody: 'You can find other verified professionals on Tatva.', // PROPOSED
  backToDiscover: 'Back to professionals',
  ownTitle: 'This is how homeowners see your profile', // PROPOSED
  editProfile: 'Edit profile',
  messagingSoon: 'Messaging opens in the next update.', // PROPOSED (D-P8-34)
  signInContext: (first: string) => `Sign in to message ${first}`,
  switchTitle: 'Switch to your homeowner profile', // PROPOSED
  switchBody: 'Switch to your homeowner profile to send enquiries.',
  switchRole: 'Switch role',
  addTitle: 'Add a homeowner profile', // PROPOSED
  addBody: "You don't have a homeowner profile yet. Add one to switch.",
  addAction: 'Add a homeowner profile',
  notNow: 'Not now',
  howItWorksOffline: 'Connect to open this page.', // PROPOSED
  lastUpdated: (time: string) => `Last updated ${time}`,
} as const;

export const PROFILE = localised({
  en: PROFILE_EN,
  hi: {
    loading: 'प्रोफ़ाइल खुल रही है',
    share: 'प्रोफ़ाइल शेयर करें',
    back: 'वापस',
    worksIn: (names: string) => `${names} में काम करते हैं`,
    // Follows the whole "... में काम करते हैं" line, so it is a clause of its own.
    andMore: (n: number) => `और ${n} इलाकों में भी`,
    areasTitle: 'कहाँ काम करते हैं',
    years: (n: number) => `${n} साल का अनुभव`,
    team: (n: number) => `${n} लोगों की टीम`,
    work: 'काम',
    noWork: (first: string) => `${first} ने अभी कोई प्रोजेक्ट प्रकाशित नहीं किया है।`,
    showAllProjects: (n: number) => `सभी ${n} प्रोजेक्ट देखें`,
    photos: (n: number) => `${n} फ़ोटो`,
    // A professional's own declaration about any AI tool, not Tatva AI, so the bare word stays.
    aiShort: 'AI से एडिट किया या बनाया गया',
    about: 'परिचय',
    readMore: 'और पढ़ें',
    services: 'सेवाएँ',
    failed: 'यह प्रोफ़ाइल नहीं खुल सकी',
    failedBody: 'अपना इंटरनेट कनेक्शन देखें और फिर कोशिश करें।',
    goneTitle: 'यह प्रोफ़ेशनल अब उपलब्ध नहीं है',
    goneBody: 'खोज में आपको दूसरे सत्यापित प्रोफ़ेशनल मिल सकते हैं।',
    backToDiscover: 'खोज पर वापस जाएँ',
    ownTitle: 'घर के मालिक आपकी प्रोफ़ाइल ऐसे देखते हैं',
    editProfile: 'प्रोफ़ाइल बदलें',
    messagingSoon: 'संदेश अगले अपडेट में शुरू होंगे।',
    signInContext: (first: string) => `${first} को संदेश भेजने के लिए साइन इन करें`,
    switchTitle: 'अपनी घर-मालिक प्रोफ़ाइल पर जाएँ',
    switchBody: 'पूछताछ भेजने के लिए अपनी घर-मालिक प्रोफ़ाइल पर जाएँ।',
    switchRole: 'भूमिका बदलें',
    addTitle: 'घर-मालिक प्रोफ़ाइल जोड़ें',
    addBody: 'आपकी अभी कोई घर-मालिक प्रोफ़ाइल नहीं है। बदलने के लिए एक जोड़ें।',
    addAction: 'घर-मालिक प्रोफ़ाइल जोड़ें',
    notNow: 'अभी नहीं',
    howItWorksOffline: 'यह पेज खोलने के लिए इंटरनेट से जुड़ें।',
    lastUpdated: (time: string) => `आख़िरी अपडेट ${time}`,
  },
});

/** H-34 project (tatva-professional-profile). */
export const PROJECT = {
  loading: 'Loading the project',
  share: 'Share project',
  aiLong: 'Edited or created with AI, as declared by the professional', // D-P8-42
  photoFailed: "This photo didn't load. Tap to try again.",
  photoOffline: 'Connect to load this photo.',
  failed: "We couldn't load this project",
  failedBody: 'Check your connection and try again.',
  goneTitle: 'This project is no longer available',
  goneBody: 'The professional may have hidden or removed it.',
  seeProfile: (first: string) => `See ${first}'s profile`,
  strip: (name: string, trade: string, sample = false) =>
    `${name}, ${trade}, ${sample ? 'sample' : 'verified'}. View profile`,
  viewProfile: 'View profile',
  photoAlt: (n: number, total: number, title: string) => `Photo ${n} of ${total}, ${title}`,
} as const;

/** H-10 basic face (prompt 07.1; tatva-home-navigation shared parts). */
const HOME_EN = {
  hello: (first: string | null) => (first ? `Hello, ${first}` : 'Hello'),
  welcome: (first: string | null) => (first ? `Welcome to Tatva, ${first}.` : 'Welcome to Tatva.'), // PROPOSED
  line: 'Find a verified professional for your home in Gurugram.',
  /** With Canvas on and Shop not built (70.1 purpose line without "materials"). */
  lineIdeas: 'Find verified professionals and ideas for your home in Gurugram.', // PROPOSED
  tilesLabel: 'Explore Tatva',
  /** Door copy from the kit (FT, tatva-components-commerce). */
  tiles: {
    professionals: {
      title: 'Professionals',
      body: 'Architects, designers and trades, checked by our team before they appear.',
    },
    canvas: {
      title: 'Ideas',
      body: 'Real rooms by verified professionals. Save what you love to a board.',
    },
    ai: {
      title: 'Design with Tatva AI',
      body: 'Photograph your room and explore concepts to discuss with a professional.',
    },
  },
  /** The Design with AI band's line when AI cannot run now (H-10 "Tatva AI unavailable", D-A1-05). */
  aiUnavailable: 'Not available right now.',
  /** EC-003 (spec 7.5): AI is on for testing but no real provider is set up yet. */
  aiNotSetUp: 'Not set up yet in this test version.',
  /** Only with a real `remaining` 0 and `reset_at` from GET /ai/status (OD-08: never invented). */
  aiLimit: (date: string) => `You've used your Tatva AI designs for now. They renew on ${date}.`,
  aiOffline: 'Needs a connection.',
  welcomeLine: 'Here are professionals who work in Gurugram.', // PROPOSED
  search: 'Search by name, trade or service',
  searchLabel: 'Search professionals',
  areaTitle: 'Where is your home?', // PROPOSED
  areaBody: 'Tell us your area to see professionals who work there first.', // PROPOSED
  areaAction: 'Choose your area', // PROPOSED
  trades: 'Trades',
  near: (locality: string, samples = false) =>
    `${samples ? 'Professionals' : 'Verified professionals'} near ${locality}`,
  inGurugram: (samples = false) =>
    samples ? 'Professionals in Gurugram' : 'Verified professionals in Gurugram',
  reason: 'They work in your area.', // PROPOSED
  seeAll: 'See all',
  empty: (locality: string) => `We're still verifying professionals near ${locality}.`,
  seeAllGurugram: 'See all of Gurugram',
  failed: "We couldn't load professionals near you",
  failedBody: 'You can still search for professionals.',
  retry: 'Try again',
  loading: 'Loading professionals near you',
  howTitle: 'How Tatva works',
  how: [
    'Our team checks every professional before they appear.', // PROPOSED
    'See their real work, then message them on Tatva.', // PROPOSED
  ],
  /** The first of the two while a sample stands in the list above it. */
  howSamples:
    'Profiles marked Sample are examples. Our team checks everyone else before they appear.',
  howLink: 'How verification works',
  lastUpdated: (time: string) => `Last updated ${time}`,
} as const;

export const HOME = localised({
  en: HOME_EN,
  hi: {
    hello: (first: string | null) => (first ? `नमस्ते, ${first}` : 'नमस्ते'),
    welcome: (first: string | null) =>
      first ? `Tatva में आपका स्वागत है, ${first}।` : 'Tatva में आपका स्वागत है।',
    line: 'Gurugram में अपने घर के लिए सत्यापित प्रोफ़ेशनल खोजें।',
    lineIdeas: 'Gurugram में अपने घर के लिए सत्यापित प्रोफ़ेशनल और आइडिया खोजें।',
    tilesLabel: 'Tatva देखें',
    tiles: {
      professionals: {
        title: 'प्रोफ़ेशनल',
        body: 'आर्किटेक्ट, डिज़ाइनर और कारीगर, जिन्हें दिखने से पहले हमारी टीम जाँचती है।',
      },
      canvas: {
        title: 'आइडिया',
        body: 'सत्यापित प्रोफ़ेशनल के बनाए असली कमरे। जो पसंद आए उसे बोर्ड में सहेजें।',
      },
      ai: {
        title: 'Tatva AI से डिज़ाइन करें',
        body: 'अपने कमरे की फ़ोटो लें और ऐसे आइडिया देखें जिन पर आप प्रोफ़ेशनल से बात कर सकें।',
      },
    },
    aiUnavailable: 'अभी उपलब्ध नहीं है।',
    aiNotSetUp: 'इस टेस्ट संस्करण में अभी शुरू नहीं हुआ है।',
    aiLimit: (date: string) =>
      `आपने इस महीने के डिज़ाइन इस्तेमाल कर लिए हैं। ये ${date} को फिर मिलेंगे।`,
    aiOffline: 'इंटरनेट कनेक्शन चाहिए।',
    welcomeLine: 'ये प्रोफ़ेशनल Gurugram में काम करते हैं।',
    search: 'नाम, काम या सेवा से खोजें',
    searchLabel: 'प्रोफ़ेशनल खोजें',
    areaTitle: 'आपका घर कहाँ है?',
    areaBody: 'अपना इलाका बताएँ, ताकि वहाँ काम करने वाले प्रोफ़ेशनल पहले दिखें।',
    areaAction: 'अपना इलाका चुनें',
    trades: 'काम के प्रकार',
    near: (locality: string, samples = false) =>
      `${locality} के पास ${samples ? '' : 'सत्यापित '}प्रोफ़ेशनल`,
    inGurugram: (samples = false) => `Gurugram में ${samples ? '' : 'सत्यापित '}प्रोफ़ेशनल`,
    reason: 'ये आपके इलाके में काम करते हैं।',
    seeAll: 'सभी देखें',
    empty: (locality: string) => `हम अभी ${locality} के पास के प्रोफ़ेशनल की जाँच कर रहे हैं।`,
    seeAllGurugram: 'पूरा Gurugram देखें',
    failed: 'आपके पास के प्रोफ़ेशनल नहीं दिख सके',
    failedBody: 'आप फिर भी प्रोफ़ेशनल खोज सकते हैं।',
    retry: 'फिर कोशिश करें',
    loading: 'आपके पास के प्रोफ़ेशनल खुल रहे हैं',
    howTitle: 'Tatva कैसे काम करता है',
    how: [
      'हमारी टीम हर प्रोफ़ेशनल को दिखने से पहले जाँचती है।',
      'उनका असली काम देखें, फिर Tatva पर उन्हें संदेश भेजें।',
    ],
    howSamples:
      'Sample लिखी प्रोफ़ाइल केवल उदाहरण हैं। बाकी सबको दिखने से पहले हमारी टीम जाँचती है।',
    howLink: 'सत्यापन कैसे होता है',
    lastUpdated: (time: string) => `आख़िरी अपडेट ${time}`,
  },
});

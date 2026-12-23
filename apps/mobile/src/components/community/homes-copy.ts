import type { PhotoQuestionStatus, QuestionDeclineReason } from '@tatva/contracts';
import type { CommunityProblem } from '@/lib/community-follows';
import { localised } from '@/lib/i18n';

/** PT-09 words, PROPOSED. Hindi needs a native speaker's review before it is switched on. */
export const HOMES = localised({
  en: {
    homes: 'Homes',
    following: 'Following',
    questions: 'My questions',
    segments: 'Community sections',

    // Homes
    findProfessional: 'Find a professional',
    findProfessionalBody: 'Search verified professionals by trade and area',
    city: 'City',
    room: 'Room',
    style: 'Style',
    allCities: 'All cities',
    allRooms: 'All rooms',
    allStyles: 'All styles',
    filterName: (group: string, value: string) => `${group}: ${value}`,
    clear: 'Clear filters',
    loading: 'Loading homes',
    failedTitle: "Homes didn't load",
    failedBody: 'Check your connection and try again.',
    emptyTitle: 'No homes yet',
    emptyBody: 'Homes appear here when a verified professional publishes their work.',
    noMatchTitle: 'No homes match',
    noMatchBody: 'Try another city, room or style.',
    more: 'Show more',
    moreFailed: "Couldn't load more. Try again.",
    by: (name: string) => `by ${name}`,
    new: 'New',
    sample: 'Sample',

    // Story
    photosTitle: 'Photos',
    photo: (n: number, total: number, title: string) => `Photo ${n} of ${total}, ${title}`,
    before: 'Before',
    after: 'After',
    save: 'Save',
    follow: 'Follow',
    followingState: 'Following',
    followName: (name: string) => `Follow ${name}`,
    unfollowName: (name: string) => `Following ${name}. Tap to stop`,
    followPrivate: 'Only you can see who you follow.',
    followFailed: "Couldn't follow. Try again.",
    unfollowFailed: "Couldn't stop following. Try again.",
    followLimit: (n: number) => `You can follow up to ${n}. Stop following one to add another.`,
    signInFollow: 'Sign in to follow',
    signInAsk: 'Sign in to ask about a photo',
    offlineAction: "You're offline. Connect to do this.",
    consult: 'Request a consultation',
    askPhoto: 'Ask about this photo',
    askName: (photo: string) => `Ask about this photo. ${photo}`,
    consultName: (photo: string) => `Request a consultation. ${photo}`,
    answersTitle: 'Questions answered',

    // Ask sheet
    askTitle: 'Ask about this photo',
    question: 'Your question',
    questionHelper: 'Do not put a phone number, email or link here.',
    onlyThey: (name: string) => `Only ${name} can answer.`,
    answersShown: 'Answers they publish are shown to everyone.',
    answerPrivate: 'The answer is private to you.',
    send: 'Send',
    sending: 'Sending',
    sent: 'Sent. You can find it in My questions.',

    // Following
    signInFollowingTitle: 'Sign in to follow professionals',
    signInFollowingBody: 'Their new homes then show here.',
    signInQuestionsTitle: 'Sign in to see your questions',
    signInQuestionsBody: 'Questions you ask about a photo show here with their answers.',
    signIn: 'Sign in',
    loadingFollowing: 'Loading what you follow',
    followingFailed: "Following didn't load",
    followingEmptyTitle: 'Nothing here yet',
    followingEmptyBody: 'Follow a professional to see their new projects here.',
    noNewTitle: 'No homes from them yet',
    noNewBody: 'New homes from the professionals you follow show here.',
    suggested: 'Professionals to follow',
    youFollow: 'Professionals you follow',
    boards: 'Boards you follow',

    // My questions
    loadingQuestions: 'Loading your questions',
    questionsFailed: "Your questions didn't load",
    questionsEmptyTitle: 'No questions yet',
    questionsEmptyBody: 'Open a home and tap Ask about this photo.',
    seeHomes: 'See homes',
    to: (name: string) => `To ${name}`,
    waitingUntil: (when: string) => `They have until ${when} to answer.`,
    answerFrom: (name: string) => `${name} answered`,
    declinedPlain: 'They did not answer.',
    declinedBecause: (why: string) => `They did not answer. ${why}.`,
    expired: 'This question was not answered in time.',
    questionHeld: 'Your question is hidden while our team reviews a report about it.',
    answerHeld: 'The answer is hidden while our team reviews a report about it.',
    answerPublic: 'Shown under the photo to everyone, without your name.',
    openHome: 'Open the home',
    photoGone: 'This photo is no longer shown.',
    reportAnswer: 'Report this answer',

    // Professional side
    proTitle: 'Questions',
    proEntry: 'Questions about your photos',
    proEntryBody: 'Answer or decline within the time shown.',
    proWaiting: (n: number, more: boolean) =>
      `${n}${more ? ' or more' : ''} waiting for your answer`,
    proNoneWaiting: 'None waiting',
    proOff: 'Not available yet',
    proOffBody: 'Questions about your photos will show here.',
    proFilter: 'Show',
    filterWaiting: 'Waiting',
    filterAll: 'All',
    proEmptyTitle: 'No questions waiting',
    proEmptyBody: 'When a homeowner asks about one of your photos, it shows here.',
    proEmptyAllTitle: 'No questions yet',
    asked: (name: string | null) => `${name ?? 'A member'} asked`,
    answerBy: (when: string) => `Answer by ${when}`,
    proQuestionHeld: 'This question is hidden while our team reviews a report about it.',
    proAnswerHeld: 'Your answer is hidden while our team reviews a report about it.',
    yourAnswer: 'Your answer',
    proAnswerPublic: 'Shown under the photo to everyone.',
    proAnswerPrivate: 'Only they can read this answer.',
    proExpired: 'Time ran out. They were offered a consultation.',
    proDeclined: (why: string) => `You declined. ${why}.`,
    answer: 'Answer',
    decline: 'Decline',
    answerSheet: 'Answer the question',
    publish: 'Publish this answer',
    publishHelper: 'The question and your answer show under the photo. They are not named.',
    privateOnly: 'Only the person who asked can read your answer.',
    sendAnswer: 'Send answer',
    answered: 'Answer sent.',
    declineSheet: 'Decline the question',
    declineLead: 'They see the reason you choose.',
    chooseReason: 'Choose a reason.',
    declineDone: 'Declined. They have been told.',
    options: 'Report or block',
    reportQuestion: 'Report this question',
    blockAsker: 'Block this person',
    thisPerson: 'this person',
    suspended: 'Your account is suspended. Questions are read only.',
    offlineList: 'You are offline. This list may be out of date.',

    // Refusals
    offlineSend: 'You are offline. Connect to send this.',
    blockedText: 'Take out the phone number, email or link, then send it again.',
    tooShort: (n: number) => `Write at least ${n} characters.`,
    tooLong: (n: number) => `Keep it to ${n} characters.`,
    questionLimit: (n: number, wait: string) =>
      `You can ask ${n} ${n === 1 ? 'question' : 'questions'} a day. Try again in ${wait}.`,
    hours: (n: number) => (n === 1 ? 'about 1 hour' : `about ${n} hours`),
    minutes: (n: number) => (n === 1 ? '1 minute' : `${n} minutes`),
    closed: 'This professional is not taking questions now. You can request a consultation.',
    closedNoConsult: 'This professional is not taking questions now.',
    gone: 'This is no longer available.',
    settled: 'This question is already closed. The list is up to date now.',
    accountSuspended: 'Your account cannot do this right now.',
    busy: 'Too many tries. Wait a minute, then try again.',
    failed: 'Could not send. Your words are kept here. Try again.',
  },
  // UX-09: Hindi draft; shows only after the person picks Hindi on the preview Language row.
  hi: {
    homes: 'घर',
    following: 'फ़ॉलो किए',
    questions: 'मेरे सवाल',
    segments: 'समुदाय के हिस्से',
    findProfessional: 'प्रोफ़ेशनल खोजें',
    city: 'शहर',
    room: 'कमरा',
    style: 'स्टाइल',
    allCities: 'सभी शहर',
    allRooms: 'सभी कमरे',
    allStyles: 'सभी स्टाइल',
    clear: 'फ़िल्टर हटाएँ',
    loading: 'घर लोड हो रहे हैं',
    failedTitle: 'घर लोड नहीं हुए',
    failedBody: 'अपना कनेक्शन जाँचें और फिर से कोशिश करें।',
    emptyTitle: 'अभी कोई घर नहीं है',
    noMatchTitle: 'कोई घर नहीं मिला',
    noMatchBody: 'दूसरा शहर, कमरा या स्टाइल चुनें।',
    more: 'और दिखाएँ',
    by: (name: string) => `${name} द्वारा`,
    new: 'नया',
    save: 'सेव करें',
    follow: 'फ़ॉलो करें',
    followingState: 'फ़ॉलो कर रहे हैं',
    followPrivate: 'आप किसे फ़ॉलो करते हैं, यह सिर्फ़ आप देख सकते हैं।',
    consult: 'सलाह के लिए अनुरोध करें',
    askPhoto: 'इस फ़ोटो के बारे में पूछें',
    askTitle: 'इस फ़ोटो के बारे में पूछें',
    question: 'आपका सवाल',
    onlyThey: (name: string) => `जवाब सिर्फ़ ${name} दे सकते हैं।`,
    answersShown: 'जो जवाब वे पब्लिश करते हैं, वे सबको दिखते हैं।',
    answerPrivate: 'जवाब सिर्फ़ आपको दिखेगा।',
    send: 'भेजें',
    sending: 'भेज रहे हैं',
    signIn: 'साइन इन करें',
    followingEmptyTitle: 'अभी यहाँ कुछ नहीं है',
    followingEmptyBody: 'किसी प्रोफ़ेशनल को फ़ॉलो करें, उनके नए प्रोजेक्ट यहाँ दिखेंगे।',
    questionsEmptyTitle: 'अभी कोई सवाल नहीं',
    seeHomes: 'घर देखें',
    answer: 'जवाब दें',
    decline: 'मना करें',
  },
});

export const STATUS_LABEL = localised({
  en: {
    waiting: 'Waiting',
    answered: 'Answered',
    declined: 'Declined',
    expired: 'Expired',
  } satisfies Record<PhotoQuestionStatus, string>,
  hi: {
    waiting: 'इंतज़ार में',
    answered: 'जवाब मिला',
    declined: 'मना किया',
    expired: 'समय समाप्त',
  },
});

/** The reasons as the professional picks them; the asker reads `QUESTION_DECLINE_LABELS`. */
export const PRO_DECLINE_LABEL = localised({
  en: {
    not_my_work: 'This part was not my work',
    cannot_share: 'I cannot share this detail',
    too_specific: 'This needs a proper conversation',
    no_time: 'I cannot answer right now',
  } satisfies Record<QuestionDeclineReason, string>,
});

/** "about 5 hours", from the server's seconds; never sooner than it says. */
export function waitWords(seconds: number): string {
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  return minutes < 60 ? HOMES.minutes(minutes) : HOMES.hours(Math.ceil(minutes / 60));
}

/** The plain words for a refusal; `consult` when a consultation can be offered instead. */
export function problemWords(p: CommunityProblem, consult = false): string {
  switch (p.kind) {
    case 'offline':
      return HOMES.offlineSend;
    case 'blocked_text':
      return HOMES.blockedText;
    case 'too_short':
      return HOMES.tooShort(p.min);
    case 'too_long':
      return HOMES.tooLong(p.max);
    case 'question_limit':
      return HOMES.questionLimit(p.limit, waitWords(p.retryAfterS));
    case 'follow_limit':
      return HOMES.followLimit(p.limit);
    case 'closed':
      return consult ? HOMES.closed : HOMES.closedNoConsult;
    case 'gone':
      return HOMES.gone;
    case 'settled':
      return HOMES.settled;
    case 'suspended':
      return HOMES.accountSuspended;
    case 'busy':
      return HOMES.busy;
    case 'failed':
      return HOMES.failed;
  }
}

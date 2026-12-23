import type { PhotoQuestionStatus, QuestionDeclineReason } from '@tatva/contracts';

/** PT-09 words on the web, PROPOSED; the same sense as the phone's `homes-copy.ts`. */
export const HOMES = {
  homes: 'Homes',
  following: 'Following',
  questions: 'My questions',
  homesTitle: 'Homes by verified professionals',
  city: 'City',
  room: 'Room',
  style: 'Style',
  allCities: 'All cities',
  allRooms: 'All rooms',
  allStyles: 'All styles',
  filters: 'Filter homes',
  apply: 'Show homes',
  clear: 'Clear filters',
  emptyTitle: 'No homes yet',
  emptyBody: 'Homes appear here when a verified professional publishes their work.',
  noMatchTitle: 'No homes match',
  noMatchBody: 'Try another city, room or style.',
  failedTitle: "Homes didn't load",
  failedBody: 'Check your connection and try again.',
  retry: 'Try again',
  next: 'More homes',
  first: 'Back to the newest',
  by: (name: string) => `by ${name}`,
  new: 'New',
  sample: 'Sample',

  follow: 'Follow',
  followingState: 'Following',
  followName: (name: string) => `Follow ${name}`,
  unfollowName: (name: string) => `Following ${name}. Press to stop`,
  followPrivate: 'Only you can see who you follow.',
  followFailed: "Couldn't follow. Try again.",
  unfollowFailed: "Couldn't stop following. Try again.",

  consult: 'Request a consultation',
  askPhoto: 'Ask about this photo',
  answersTitle: 'Questions answered',
  question: 'Your question',
  noContact: 'Do not put a phone number, email or link here.',
  count: (n: number, max: number) => `${n} of ${max}`,
  onlyThey: (name: string) => `Only ${name} can answer.`,
  answersShown: 'Answers they publish are shown to everyone.',
  answerPrivate: 'The answer is private to you.',
  send: 'Send',
  sending: 'Sending',
  sent: 'Your question is sent.',
  seeMine: 'See my questions',

  signIn: 'Sign in',
  signInFollowingTitle: 'Sign in to follow professionals',
  signInFollowingBody: 'Their new homes then show here.',
  signInQuestionsTitle: 'Sign in to see your questions',
  signInQuestionsBody: 'Questions you ask about a photo show here with their answers.',
  loadingFollowing: 'Loading what you follow',
  followingFailed: "Following didn't load",
  followingEmptyTitle: 'Nothing here yet',
  followingEmptyBody: 'Follow a professional to see their new projects here.',
  noNewTitle: 'No homes from them yet',
  noNewBody: 'New homes from the professionals you follow show here.',
  suggested: 'Professionals to follow',
  youFollow: 'Professionals you follow',
  boards: 'Boards you follow',
  more: 'Show more',
  moreFailed: "Couldn't load more. Try again.",

  loadingQuestions: 'Loading questions',
  questionsFailed: "Questions didn't load",
  questionsEmptyTitle: 'No questions yet',
  questionsEmptyBody: 'Open a home and choose Ask about this photo.',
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

  proTitle: 'Questions about your photos',
  proOff: 'Questions are not available for this account.',
  proFilter: 'Show',
  filterWaiting: 'Waiting',
  filterAll: 'All',
  proEmptyTitle: 'No questions waiting',
  proEmptyAllTitle: 'No questions yet',
  proEmptyBody: 'When a homeowner asks about one of your photos, it shows here.',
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
  cancel: 'Cancel',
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

  closed: 'This professional is not taking questions now.',
  closedConsult: 'This professional is not taking questions now. You can request a consultation.',
} as const;

export const STATUS_LABEL: Record<PhotoQuestionStatus, string> = {
  waiting: 'Waiting',
  answered: 'Answered',
  declined: 'Declined',
  expired: 'Expired',
};

/** The decline reasons as the professional chooses them. */
export const PRO_DECLINE_LABEL: Record<QuestionDeclineReason, string> = {
  not_my_work: 'This part was not my work',
  cannot_share: 'I cannot share this detail',
  too_specific: 'This needs a proper conversation',
  no_time: 'I cannot answer right now',
};

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** How long to wait, rounded up, never "0 minutes". */
export function waitWords(seconds: number): string {
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  return minutes < 60
    ? plural(minutes, 'minute')
    : `about ${plural(Math.ceil(minutes / 60), 'hour')}`;
}

export interface Refusal {
  status: number;
  code: string;
  details: Record<string, unknown>;
}

/** A refusal in plain words. `fallback` is what this action says when nothing more is known. */
export function refusalWords(r: Refusal, fallback: string, consult = false): string {
  const n = (key: string, or: number) => (typeof r.details[key] === 'number' ? r.details[key] : or);
  switch (r.code) {
    case 'NETWORK':
      return 'You are offline. Connect to send this.';
    case 'BLOCKED_TEXT':
      return 'Take out the phone number, email or link, then send it again.';
    case 'VALIDATION_FAILED':
      if ('min' in r.details) return `Write at least ${n('min', 5)} characters.`;
      if ('max' in r.details) return `Keep it to ${n('max', 280)} characters.`;
      return fallback;
    case 'QUESTION_LIMIT_REACHED':
      return `You can ask ${plural(n('limit', 3), 'question')} a day. Try again in ${waitWords(n('retry_after_s', 86_400))}.`;
    case 'FOLLOW_LIMIT_REACHED':
      return `You can follow up to ${n('limit', 200)}. Stop following one to add another.`;
    case 'QUESTIONS_CLOSED':
      return consult ? HOMES.closedConsult : HOMES.closed;
    case 'NOT_FOUND':
    case 'SELF_TARGET':
      return 'This is no longer available.';
    case 'INVALID_STATE':
      return 'This question is already closed. The list is up to date now.';
    case 'ACCOUNT_SUSPENDED':
      return 'Your account cannot do this right now.';
    case 'RATE_LIMITED':
      return 'Too many tries. Wait a minute, then try again.';
    default:
      return fallback;
  }
}

/** "26 Dec 2026, 5:00 pm" in India time, the same on the server and in the browser. */
export const momentWords = (iso: string) =>
  new Date(iso).toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'Asia/Kolkata',
  });

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Report and block (FR-9): the phone's own words (`components/safety/copy.ts`). */
export const REPORT = {
  member: 'this member',
  open: 'Report or block',
  openOnly: 'Report',
  legend: "What's the problem?",
  chooseReason: 'Choose a reason.',
  note: 'Anything else we should know?',
  noteOptional: 'Optional',
  noteRequired: 'Add a few words about what happened.',
  promise: "The person won't know who reported them.",
  also: (name: string) => `Also block ${name}`,
  send: 'Send report',
  sending: 'Sending',
  thanks: 'Thanks. Our team will review this.',
  failed: "We couldn't send your report. Nothing was submitted. Try again.",
  own: "This is yours, so you can't report or block it.",
  gone: 'This is no longer available.',
  reportLimit: "You've sent several reports today. Try again tomorrow.",
  block: (name: string) => `Block ${name}`,
  blockTitle: (name: string) => `Block ${name}?`,
  blockLines: (name: string) => [
    "You won't be able to message each other.",
    "You won't see each other in search or Community.",
    `${capital(name)} won't be told.`,
    'You can undo this in the Tatva app: Account, Blocked people.',
  ],
  blocking: 'Blocking',
  blocked: (name: string) => `${capital(name)} is blocked.`,
  blockFailed: (name: string) => `We couldn't block ${name}. Nothing has changed. Try again.`,
  blockLimit: "You've blocked several people today. Try again tomorrow.",
  back: 'Back',
} as const;

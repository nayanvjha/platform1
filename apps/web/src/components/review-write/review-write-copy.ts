/** HZ-05 (web): the phone's words (`apps/mobile/src/lib/reviews.ts`) on the review link page. */
export const REVIEW_WEB_COPY = {
  title: 'Review this job',
  intro: 'Only you, the homeowner of this job, can review it. Your name is shown as an initial.',
  forJob: (job: string, pro: string) => `${job}, with ${pro}`,
  openInApp: 'Open in the Tatva app',
  signIn: 'Sign in with the phone number you use for this job to write your review.',
  signInLink: 'Sign in',
  appOnly: 'Open this link on the phone that has the Tatva app to write your review.',
  wrongPerson: 'This link is for the homeowner of this job.',
  expired:
    'This link has been used or has expired. You can still review from the job in the Tatva app.',
  unavailable: 'This review link is not available.',
  already: 'You already reviewed this job. You can edit it from the job in the Tatva app.',
  failed: "Couldn't load this page. Check your connection and try again.",
  retry: 'Try again',
  loading: 'Loading',
  ratingLabel: 'Your rating',
  ratingText: (n: number, word: string) => `${n} of 5, ${word}`,
  titleLabel: 'Title (optional)',
  bodyLabel: 'What was it like?',
  bodyHint: (n: number, min: number, max: number) =>
    n < min ? `At least ${min} characters (${n} so far).` : `${n} of ${max} characters.`,
  answersLabel: 'Tick what was true (optional)',
  send: 'Send review',
  sending: 'Sending',
  sent: 'Thank you. Your review is on their profile.',
  offline: 'You are offline. Your words are kept; send when connected.',
  sendFailed: "That didn't send. Your words are kept; try again.",
  refused: {
    job_not_handed_over: 'You can review after the job is handed over.',
    already_reviewed: 'You already reviewed this job.',
    link_expired:
      'This link has been used or has expired. You can still review from the job in the Tatva app.',
  } as Readonly<Record<string, string>>,
};

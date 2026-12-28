/** The website's "Delete account" words: the phone's (A-20), with Google in place of the code. */
export const DELETE_COPY = {
  title: 'Delete account',
  loading: 'Loading your account',
  inApp: 'Your account uses a mobile number, so it is deleted in the Tatva app.',
  back: 'Back to account',
  what: 'What happens',
  erased: (day: string) => `Your account and details will be erased on ${day}.`,
  messages: (n: number) =>
    `Messages you sent stay with the people you wrote to, shown as from "Former member".${
      n > 0 ? ` You have ${n} ${n === 1 ? 'conversation' : 'conversations'}.` : ''
    }`,
  professional:
    'Your professional profile and portfolio will be hidden now and removed on the same date.',
  stop: (days: number) =>
    `For ${days} days you can stop the deletion by contacting Tatva support. After that it cannot be undone.`,
  understand: 'I understand what happens',
  prove: 'First confirm with Google that this is you. Nothing is deleted at this step.',
  proven: 'Google confirmed that this is you.',
  delete: 'Delete my account',
  confirmTitle: 'Delete your account?',
  confirmBody: (days: number) => `This starts a ${days}-day countdown.`,
  confirm: 'Delete',
  deleting: 'Deleting',
  stale: 'Too much time has passed. Confirm with Google again.',
  other:
    'You came back with a different Google account, so nothing was deleted. Sign out, then sign in with the account you want to delete.',
  failed: "We couldn't submit your request. Your account hasn't changed. Try again.",
  scheduledTitle: 'This account is scheduled for deletion',
  scheduled: (day: string | null) =>
    `${day ? `It will be deleted on ${day}. ` : ''}To keep your account, contact Tatva support before that date.`,
  signedOut: 'You are now signed out on all devices.',
  support: 'Help and support',
  home: 'Go to the home page',
} as const;

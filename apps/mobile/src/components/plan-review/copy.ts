import { localised } from '@/lib/i18n';

/**
 * Design parity P2.18 (076, 077): the words of reviewing a plan version with pin comments. Comment
 * text is people's own; nothing here is written by Tatva AI.
 */
export const PLAN_REVIEW = localised({
  en: {
    // Entry point in the plan viewer
    open: 'Review and comment',
    // The screen
    title: (version: number) => `Plan version ${version}`,
    heading: (version: number) => `Review plan version ${version}`,
    planLine: (title: string) => title,
    noteBy: (author: string, date: string) => `${author}, ${date}`,
    savedBy: (author: string, date: string) => `Saved by ${author}, ${date}`,
    loading: 'Opening the plan',
    loadFailed: 'The plan could not be opened. Try again.',
    tryAgain: 'Try again',
    tooNew: 'This plan was made with a newer version of Tatva. Update the app to review it.',
    // What changed
    changedSince: (version: number) => `What changed since version ${version} was approved`,
    nothingChanged: 'No rooms changed in size, name or number.',
    compareFailed: 'The changes could not be read. Try again.',
    // Decisions already made
    decisionsTitle: 'Decisions on this version',
    decided: (approved: boolean, name: string, date: string) =>
      `${approved ? 'Approved' : 'Changes asked'} by ${name}, ${date}`,
    // Comments
    commentsTitle: 'Comments',
    commentsNone: 'No comments yet. Pin one to a spot on the plan, or comment on the whole plan.',
    commentsClosed:
      'Comments are for the people working on this plan. Ask the owner to add you to see them.',
    commentsFailed: 'Comments could not be loaded. Try again.',
    spot: 'Comment on a spot',
    whole: 'Comment on the whole plan',
    placeHint: 'Tap the plan where your comment belongs. You can zoom and move the plan first.',
    placeCancel: 'Cancel',
    statusOpen: 'Open',
    statusResolved: 'Resolved',
    wholePlan: 'Whole plan',
    olderVersion: (version: number) => `On version ${version}`,
    elementGone: (version: number) => `What it pointed at was removed in version ${version}`,
    removed: 'Comment removed',
    hidden: 'Hidden after reports',
    someone: 'Former member',
    you: 'You',
    rowA11y: (n: number, author: string, text: string, resolved: boolean) =>
      `Comment ${n}, ${author}: ${text}. ${resolved ? 'Resolved' : 'Open'}`,
    pinA11y: (n: number, resolved: boolean) =>
      `Comment ${n}, ${resolved ? 'resolved' : 'open'}. Opens the comment.`,
    // Writing a comment
    composeSpot: 'Comment on this spot',
    composeWhole: 'Comment on the whole plan',
    commentLabel: 'Your comment',
    send: 'Post comment',
    sending: 'Posting',
    sendFailed: 'Your comment was not posted. Try again.',
    tooMany: 'This plan has as many comments as it can hold. Resolve or remove some first.',
    offline: "You're offline. Connect and try again.",
    // One thread
    threadTitle: (n: number) => `Comment ${n}`,
    reply: 'Reply',
    replyLabel: 'Your reply',
    replyFailed: 'Your reply was not posted. Try again.',
    resolve: 'Mark resolved',
    reopen: 'Reopen',
    resolveFailed: 'That did not save. Try again.',
    close: 'Close',
    // Decision
    approve: (version: number) => `Approve version ${version}`,
    askChanges: 'Ask for changes',
    approveTitle: (version: number) => `Approve version ${version}?`,
    approveConfirm: 'Approve',
    approving: 'Approving',
    changesTitle: 'Ask for changes',
    changesBody:
      'Say what should change. Your words are posted as a comment on the whole plan, and the version is recorded as changes asked.',
    changesLabel: 'What should change',
    changesSend: 'Send',
    changesSending: 'Sending',
    needsConnection: 'Needs a connection. Connect, then approve.',
    decideFailed: 'Your decision was not saved. Try again.',
    decideConflict: 'This version already has your decision.',
    decideStale: 'A newer version of the plan was saved. Reload to review it.',
    decideNotAllowed: "Only the homeowner or the project's professional can approve a version.",
    reload: 'Reload',
    approvedNotice: (version: number) => `Version ${version} approved.`,
    changesNotice: 'Changes asked. Your comment is on the plan.',
  },
});

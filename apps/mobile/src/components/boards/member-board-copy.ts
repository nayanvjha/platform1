import type { BoardActivity, BoardMemberRole, BoardPrivacy } from '@tatva/contracts';

/** PT-05 copy for the shared board's contents screen and the privacy control (PROPOSED). */
export const MEMBER_BOARD = {
  eyebrow: 'Shared board',
  roleLine: (owner: string, role: BoardMemberRole) =>
    `${owner}'s board. ${
      role === 'editor'
        ? 'You can add ideas, notes and comments.'
        : role === 'commenter'
          ? 'You can view and comment.'
          : 'You can view this board.'
    }`,
  ownerLine: 'This is your board.',
  viewOnly: 'You can view this board',
  tabs: { board: 'Board', comments: 'Comments', recent: 'Recent', people: 'People' },
  /** PT-05 "Can comment" (PROPOSED). */
  comments: {
    box: 'Say something about this board',
    boxAbout: (item: string) => `Your comment on ${item}`,
    wholeBoard: 'Comment on the whole board instead',
    send: 'Add comment',
    added: 'Comment added.',
    onItem: 'Comment',
    onItemA11y: (item: string) => `Comment on ${item}`,
    on: (item: string) => `On ${item}`,
    onGone: 'On an item that is no longer here',
    anItem: 'an item',
    you: 'You',
    former: 'Former member',
    none: 'No comments yet. Yours can be the first.',
    noneToRead: 'No comments yet.',
    readOnly: 'You can read the comments on this board.',
    remove: 'Delete comment',
    report: 'Report comment',
    reportA11y: (who: string) => `Report the comment by ${who}`,
    removeA11y: (who: string) =>
      who === 'You' ? 'Delete your comment' : `Delete the comment by ${who}`,
    removeTitle: 'Delete this comment?',
    removed: 'Comment deleted.',
    removeFailed: "Couldn't delete the comment. Try again.",
    older: 'Show older comments',
    loadFailed: "Couldn't load the comments.",
    failed: "Couldn't add your comment. Try again.",
    blockedText: 'Take out the phone number or link, then send it again.',
    tooMany: 'You have added a lot of comments. Wait a little, then try again.',
    notAllowed: 'You can no longer comment on this board.',
    offline: 'Connect to comment.',
  },
  addedBy: (name: string) => `Added by ${name}`,
  empty: 'Nothing on this board yet.',
  noteLabel: 'Add a note for the family',
  addNote: 'Add note',
  noteAdded: 'Note added to the board.',
  noteFailed: "Couldn't add the note. Try again.",
  ideasHint: 'To add an idea, save it from Ideas and pick this board.',
  notAllowed: 'You can view this board.',
  removeItem: 'Remove your item',
  itemActions: (item: string) => `Your item: ${item}`,
  removeFailed: "Couldn't remove it. Try again.",
  itemRemoved: 'Removed from the board.',
  /** PT-05 FR-7, for an editor while sections are on. */
  sectionsHint: 'You can add and arrange sections, and move what you added.',
  leave: 'Leave this board',
  leaveTitle: 'Leave this board?',
  leaveBody: 'It will disappear from your list. The owner can invite you again.',
  leaveConfirm: 'Leave',
  cancel: 'Cancel',
  left: 'You left the board.',
  gone: 'This board is no longer shared with you',
  goneBody: 'The owner stopped sharing it, or you left it.',
  back: 'Back to shared boards',
  paused: 'Shared boards are not available right now',
  pausedBody: 'They are switched off for everyone for now. Please try again later.',
  backToBoards: 'Back to boards',
  failedTitle: "We couldn't open this board",
  failedBody: 'Check your connection and try again.',
  retry: 'Try again',
  offline: 'You are offline. You can read this board; adding is paused until you reconnect.',
  noRecent: 'Nothing has happened on this board yet.',
  recentFailed: "Couldn't load what happened on this board.",
  open: 'Open board',
} as const;

const ROLE_WORDS: Record<BoardMemberRole, string> = {
  editor: 'can edit',
  commenter: 'can comment',
  viewer: 'can view',
};

const addedWhat = ({ count, ideas }: BoardActivity['data'][number]) =>
  (count ?? 1) === 1 ? (ideas ? 'an idea' : 'an item') : `${count} ${ideas ? 'ideas' : 'items'}`;

/** One line of the activity list, as members read it (names only as members already see them). */
export function activityLine(a: BoardActivity['data'][number]): string {
  const who = a.actor_name ?? 'Someone';
  const whom = a.subject_name ?? 'someone';
  switch (a.kind) {
    case 'member_invited':
      return `${who} invited ${whom}`;
    case 'member_joined':
      return `${who} joined`;
    case 'member_role_changed':
      return `${who} changed ${whom} to ${a.role ? ROLE_WORDS[a.role] : 'a new role'}`;
    case 'member_removed':
      return `${who} removed ${whom}`;
    case 'member_left':
      return `${who} left`;
    case 'items_added':
      return `${who} added ${addedWhat(a)}${a.section_name ? ` to ${a.section_name}` : ''}`;
  }
}

/** Privacy in words (FR-6). */
export const PRIVACY = {
  title: 'Who can see this board',
  options: {
    private: { label: 'Private', hint: 'Only you.' },
    collaborative: { label: 'Invite only', hint: 'Only the people you invite.' },
    link: {
      label: 'Anyone with the link',
      hint: 'Anyone with a link you share can view it for 7 days.',
    },
    public: { label: 'Public', hint: 'Publishing opens soon.' },
  } as Record<BoardPrivacy, { label: string; hint: string }>,
  publicSoon: 'Publishing opens soon.',
  /** PT-05 FR-6: while publishing is open, "Public" goes to the page that checks every item. */
  publicNow: 'Choose Public to publish this board. You see every item before it goes public.',
  saved: (label: string) => `This board is now: ${label}.`,
  removeFirst: 'Remove the people on it first. Then only you can see it.',
  failed: "Couldn't change who can see this board.",
  offline: 'Connect to change who can see this board.',
  linkUntil: (day: string) => `The link works until ${day}.`,
} as const;

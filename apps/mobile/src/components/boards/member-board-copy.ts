import type { BoardActivity, BoardMemberRole, BoardPrivacy } from '@tatva/contracts';

/** PT-05 copy for the shared board's contents screen and the privacy control (PROPOSED). */
export const MEMBER_BOARD = {
  eyebrow: 'Shared board',
  roleLine: (owner: string, role: BoardMemberRole) =>
    `${owner}'s board. ${
      role === 'editor' ? 'You can add ideas and notes.' : 'You can view this board.'
    }`,
  ownerLine: 'This is your board.',
  viewOnly: 'You can view this board',
  tabs: { board: 'Board', recent: 'Recent', people: 'People' },
  addedBy: (name: string) => `Added by ${name}`,
  empty: 'Nothing on this board yet.',
  noteLabel: 'Add a note for the family',
  addNote: 'Add note',
  noteAdded: 'Note added to the board.',
  noteFailed: "Couldn't add the note. Try again.",
  ideasHint: 'To add an idea, save it from Ideas and pick this board.',
  notAllowed: 'You can view this board.',
  removeItem: 'Remove your item',
  itemRemoved: 'Removed from the board.',
  leave: 'Leave this board',
  leaveTitle: 'Leave this board?',
  leaveBody: 'It will disappear from your list. The owner can invite you again.',
  leaveConfirm: 'Leave',
  cancel: 'Cancel',
  left: 'You left the board.',
  gone: 'This board is no longer shared with you',
  goneBody: 'The owner stopped sharing it, or you left it.',
  back: 'Back to shared boards',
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
  // Read only until boards have comments, so it says what it does today.
  commenter: 'can view',
  viewer: 'can view',
};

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
      return `${who} added ${a.count === 1 || a.count === null ? 'an item' : `${a.count} items`}`;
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
  saved: (label: string) => `This board is now: ${label}.`,
  removeFirst: 'Remove the people on it first. Then only you can see it.',
  failed: "Couldn't change who can see this board.",
  offline: 'Connect to change who can see this board.',
  linkUntil: (day: string) => `The link works until ${day}.`,
} as const;

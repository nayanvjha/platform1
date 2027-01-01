import {
  BOARD_SECTIONS_MAX,
  type BoardActivity,
  type BoardItem,
  type BoardMemberRole,
  type BoardPrivacy,
  type BoardSections,
} from '@tatva/contracts';

/**
 * PT-05 web copy (PROPOSED), the same words as the phone. Roles are said in words, never as colour
 * or an icon alone. Written here, not shared with the phone, because the two packages do not share
 * a copy module yet. TODO(UX-03): move to the kit when it lands.
 */
export const ROLE_WORDS: Record<BoardMemberRole | 'owner', string> = {
  owner: 'Owner',
  editor: 'Can edit',
  commenter: 'Can comment',
  viewer: 'Can view',
};

export const PRIVACY_WORDS: Record<BoardPrivacy, { label: string; hint: string }> = {
  private: { label: 'Private', hint: 'Only you.' },
  collaborative: { label: 'Invite only', hint: 'Only the people you invite.' },
  link: {
    label: 'Anyone with the link',
    hint: 'Anyone with a link you made in the Tatva app can view it for 7 days.',
  },
  public: { label: 'Public', hint: 'Publishing opens soon.' },
};

export const roleLine = (owner: string, role: BoardMemberRole | 'owner'): string =>
  role === 'owner'
    ? 'This is your board.'
    : `${owner}'s board. ${
        role === 'editor'
          ? 'You can add ideas, notes and comments.'
          : role === 'commenter'
            ? 'You can view and comment.'
            : 'You can view this board.'
      }`;

const ROLE_VERB: Record<BoardMemberRole, string> = {
  editor: 'can edit',
  commenter: 'can comment',
  viewer: 'can view',
};

const addedWhat = ({ count, ideas }: BoardActivity['data'][number]) =>
  (count ?? 1) === 1 ? (ideas ? 'an idea' : 'an item') : `${count} ${ideas ? 'ideas' : 'items'}`;

/** One line of the activity list; names only as members already see them. */
export function activityLine(a: BoardActivity['data'][number]): string {
  const who = a.actor_name ?? 'Someone';
  const whom = a.subject_name ?? 'someone';
  switch (a.kind) {
    case 'member_invited':
      return `${who} invited ${whom}`;
    case 'member_joined':
      return `${who} joined`;
    case 'member_role_changed':
      return `${who} changed ${whom} to ${a.role ? ROLE_VERB[a.role] : 'a new role'}`;
    case 'member_removed':
      return `${who} removed ${whom}`;
    case 'member_left':
      return `${who} left`;
    case 'items_added':
      return `${who} added ${addedWhat(a)}${a.section_name ? ` to ${a.section_name}` : ''}`;
  }
}

/** PT-04 FR-4 and PT-05 FR-9: the words for a board's sections, the phone's. */
export const SECTION_WORDS = {
  unsorted: 'Unsorted',
  count: (n: number) => (n === 1 ? '1 item' : `${n} items`),
  move: 'Move',
  moveItem: (item: string) => `Move ${item} to a section`,
  title: 'Move to a section',
  body: 'Choose where this belongs on the board.',
  here: 'It is here now',
  moved: (name: string) => `Moved to ${name}`,
  undo: 'Undo',
  failed: "Couldn't move it. Check your connection and try again.",
  changed: 'This board has changed. Here it is now.',
} as const;

/** PT-05 FR-7: "Manage sections", the phone's words. */
export const MANAGE_WORDS = {
  manage: 'Manage sections',
  list: 'Sections in order',
  none: 'This board has no sections yet.',
  add: 'Add a section',
  addLabel: 'New section name',
  addHint: 'For example Kitchen, or Lights.',
  full: `A board can have up to ${BOARD_SECTIONS_MAX} sections.`,
  edit: (name: string) => `Rename or remove ${name}`,
  up: (name: string) => `Move ${name} up`,
  down: (name: string) => `Move ${name} down`,
  nameLabel: 'Section name',
  rename: 'Save name',
  remove: 'Remove section',
  removeTitle: (name: string) => `Remove ${name}?`,
  removeBody: (n: number) =>
    n === 0
      ? 'It is empty, so nothing on the board changes.'
      : `${n === 1 ? 'Its item stays' : `Its ${n} items stay`} on the board, unsorted.`,
  removeConfirm: 'Yes, remove it',
  keep: 'Keep it',
  back: 'Back to all sections',
  taken: 'This board already has a section with that name.',
  blocked: 'Remove phone numbers and links from the name.',
  failed: "Couldn't save that change. Try again.",
  noConnection: "Couldn't save that change. Check your connection and try again.",
  offline: "You're offline",
  /** Read out after a change, since the list itself is not. */
  added: (name: string) => `${name} added.`,
  renamed: (name: string) => `Renamed to ${name}.`,
  removed: (name: string) => `${name} removed.`,
  ordered: (name: string, at: number, of: number) => `${name} is now ${at} of ${of}.`,
} as const;

/** What went wrong with a change to the sections, in words. */
export function sectionProblem(r: {
  status: number;
  code: string;
  details: Record<string, unknown>;
}): string {
  if (r.details.rule === 'name_taken') return MANAGE_WORDS.taken;
  if (r.details.rule === 'too_many') return MANAGE_WORDS.full;
  if (r.code === 'BLOCKED_TEXT') return MANAGE_WORDS.blocked;
  return r.status === 0 ? MANAGE_WORDS.noConnection : MANAGE_WORDS.failed;
}

export interface BoardGroup {
  /** The section's id; null is "Unsorted". */
  id: string | null;
  name: string;
  items: BoardItem[];
}

/**
 * The shown items under their sections in board order, "Unsorted" last; empty sections are left
 * out. Null (one plain grid) when sections are off, cannot be read, or the board has none.
 */
export function groupBySection(
  items: readonly BoardItem[],
  sections: BoardSections | null,
): BoardGroup[] | null {
  if (!sections || sections.sections.length === 0) return null;
  const byId = new Map(items.map((i) => [i.id, i]));
  const groups: BoardGroup[] = sections.sections.map((s) => ({
    id: s.id,
    name: s.name,
    items: s.item_ids.flatMap((itemId) => {
      const item = byId.get(itemId);
      byId.delete(itemId);
      return item ? [item] : [];
    }),
  }));
  groups.push({ id: null, name: SECTION_WORDS.unsorted, items: [...byId.values()] });
  return groups.filter((g) => g.items.length > 0);
}

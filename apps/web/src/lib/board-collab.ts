import type {
  BoardActivity,
  BoardItem,
  BoardMemberRole,
  BoardPrivacy,
  BoardSections,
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
      return `${who} added ${a.count === 1 || a.count === null ? 'an item' : `${a.count} items`}`;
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

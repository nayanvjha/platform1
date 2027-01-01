import type { AddBoardItem, RoomType, SharedWithMe } from '@tatva/contracts';
import { uuidV4 } from '@tatva/core';
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, StyleSheet, View } from 'react-native';
import { ApiError } from '@/lib/api';
import { boardProblemOf, boardsApi } from '@/lib/boards';
import { space } from '@/theme';
import { ListRow } from '../Display';
import { Text } from '../Text';

/** PT-05 copy (PROPOSED). */
export const SHARED_ROWS = {
  title: 'Boards shared with you',
  from: (owner: string) => `${owner}'s board`,
  adding: 'Adding',
  added: 'Added',
  addedTo: (section: string) => `Added to ${section}`,
  already: 'Already on this board',
  full: 'This board is full',
  gone: 'You can no longer add to this board',
  failed: "Couldn't add it. Tap to try again.",
  label: (name: string, line: string) => `Add to ${name}, ${line}`,
} as const;

type RowState = 'adding' | 'added' | 'already' | 'full' | 'gone' | 'failed';

/**
 * PT-05 FR-1 (`mvx_board_collab`): the save sheet's rows for other people's boards the member may
 * edit. One tap adds the idea there; it is removed from the board itself, by whoever added it.
 * Nothing shows with no such board or when the list cannot be read: the member's own boards are
 * the sheet. Give it a `key` per item, so the words start fresh.
 */
export function SharedBoardRows({
  item,
  offline,
  room = null,
}: {
  item: AddBoardItem;
  offline: boolean;
  /** PT-04 FR-4: the room whose section it is filed in, while sections are on. */
  room?: RoomType | null;
}) {
  const [boards, setBoards] = useState<SharedWithMe['data']>([]);
  const [states, setStates] = useState<Readonly<Record<string, RowState>>>({});
  const [filed, setFiled] = useState<Readonly<Record<string, string>>>({});
  // One key per board, kept for a retry, so a lost answer never adds the idea twice.
  const keys = useRef(new Map<string, string>());

  useEffect(() => {
    let active = true;
    boardsApi.sharedWithMe().then(
      (r) => {
        if (active) setBoards(r.data.filter((b) => b.role === 'editor'));
      },
      () => undefined,
    );
    return () => {
      active = false;
    };
  }, []);

  const mark = (id: string, s: RowState) => setStates((cur) => ({ ...cur, [id]: s }));

  async function add(id: string) {
    const key = keys.current.get(id) ?? uuidV4();
    keys.current.set(id, key);
    mark(id, 'adding');
    let next: RowState;
    let section: string | null = null;
    try {
      const r = await boardsApi.addMemberItem(id, item, key);
      next = r.already_present ? 'already' : 'added';
      if (room && !r.already_present) {
        // It is on the board either way; without a section it stays unsorted.
        section = await boardsApi.fileInRoom(id, r.item.id, room).then(
          (f) => f.section.name,
          () => null,
        );
      }
    } catch (err) {
      const kind = boardProblemOf(err).kind;
      next =
        kind === 'duplicate'
          ? 'already'
          : kind === 'item_limit'
            ? 'full'
            : kind === 'not_found' || (err instanceof ApiError && err.status === 403)
              ? 'gone'
              : 'failed';
    }
    if (section) setFiled((cur) => ({ ...cur, [id]: section }));
    mark(id, next);
    AccessibilityInfo.announceForAccessibility(
      section ? SHARED_ROWS.addedTo(section) : SHARED_ROWS[next],
    );
  }

  if (boards.length === 0) return null;
  return (
    <View style={styles.group} testID="save-sheet-shared-boards">
      <Text variant="eyebrow" tone="tertiary" accessibilityRole="header">
        {SHARED_ROWS.title}
      </Text>
      {boards.map((b) => {
        const s = states[b.board_id];
        const at = filed[b.board_id];
        const line = !s
          ? SHARED_ROWS.from(b.owner_name)
          : s === 'added' && at
            ? SHARED_ROWS.addedTo(at)
            : SHARED_ROWS[s];
        return (
          <ListRow
            key={b.board_id}
            title={b.name}
            supporting={line}
            accessibilityLabel={SHARED_ROWS.label(b.name, line)}
            disabled={offline || (s !== undefined && s !== 'failed')}
            onPress={() => void add(b.board_id)}
            testID={`save-sheet-shared-${b.board_id}`}
          />
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({ group: { gap: space[4], paddingTop: space[8] } });

import type { BoardMembers } from '@tatva/contracts';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { keepBoardPeople } from '@/lib/board-people';
import { boardsApi } from '@/lib/boards';
import { color, radius, size, space } from '@/theme';
import { Avatar } from '../Display';
import { Text } from '../Text';
import { PEOPLE } from './BoardPeople';

export type Member = BoardMembers['members'][number];

/** On the board now; an unanswered invitation is not. */
export const activePeople = (m: BoardMembers): readonly Member[] =>
  m.members.filter((p) => p.status === 'active');

/** Faces drawn before "+2". */
const SHOWN = 4;

export const FACES = {
  more: (n: number) => `+${n}`,
  label: (people: readonly Pick<Member, 'name' | 'role'>[]) =>
    `On this board: ${people
      .map((p) => `${p.name}, ${PEOPLE.role[p.role].toLowerCase()}`)
      .join('; ')}`,
} as const;

/** The people who are on the board now. */
export function useBoardPeople(boardId: string, active: boolean, tick: number): readonly Member[] {
  const [people, setPeople] = useState<readonly Member[]>([]);
  useEffect(() => {
    if (!active) return;
    let live = true;
    boardsApi.members(boardId).then(
      (m) => {
        if (!live) return;
        keepBoardPeople(boardId, { people: m });
        setPeople(activePeople(m));
      },
      // The faces are extra: without them the board still reads.
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [boardId, active, tick]);
  return active ? people : [];
}

/**
 * PT-05 FR-9: who is on the board, as initials in its header, the owner first. One button that
 * names everybody with what they may do, and opens the people. Nothing for a board of one.
 */
export function BoardFaces({
  people,
  onPress,
}: {
  people: readonly Member[];
  onPress: () => void;
}) {
  if (people.length < 2) return null;
  // "+1" would take the place of the one face it stands for.
  const shown = people.length <= SHOWN + 1 ? people : people.slice(0, SHOWN);
  const rest = people.length - shown.length;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={FACES.label(people)}
      onPress={onPress}
      style={styles.row}
      testID="board-faces"
    >
      {shown.map((p, i) => (
        <View
          key={p.user_id}
          style={[styles.face, i > 0 && styles.over]}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          <Avatar name={p.name} size="sm" />
        </View>
      ))}
      {rest > 0 ? (
        <Text variant="small" tone="secondary" style={styles.more}>
          {FACES.more(rest)}
        </Text>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    minHeight: size.target,
  },
  // The page shows as a ring round each face, so two that overlap stay two.
  face: { borderRadius: radius.round, borderWidth: 2, borderColor: color.bgPage },
  over: { marginLeft: -space[8] },
  more: { marginLeft: space[8] },
});

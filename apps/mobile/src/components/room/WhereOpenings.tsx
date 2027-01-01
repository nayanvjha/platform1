import { bedroom } from '@tatva/core';
import { StyleSheet, View } from 'react-native';
import { FilterChip } from '@/components/Display';
import { Text } from '@/components/Text';
import { color, size, space } from '@/theme';
import { ROOM } from './copy';

const SIDES = ['top', 'right', 'bottom', 'left'] as const;
const KINDS = ['door', 'window'] as const;
/** The longer wall of the little drawing. */
const LONG = 150;
const MARK = 6;
export type Walls = Partial<Record<'door' | 'window', bedroom.WallSide>>;

/** Each opening where one usually is on the wall that was picked. */
export const placedOn = (room: bedroom.RoomSize, walls: Walls): bedroom.Placed[] =>
  KINDS.flatMap((kind) =>
    walls[kind] ? [bedroom.usually(room, walls[kind], { kind, ...bedroom.USUAL[kind] })] : [],
  );

/** Which wall the door and the window are on, with the empty room from above to go by. */
export function WhereOpenings({
  room,
  walls,
  onChange,
}: {
  room: bedroom.RoomSize;
  walls: Walls;
  onChange: (next: Walls) => void;
}) {
  const px = LONG / Math.max(room.width_mm, room.length_mm);
  const strip = (o: bedroom.Placed) =>
    bedroom.isFlat(o.side)
      ? { left: o.at_mm * px, width: o.width_mm * px, height: MARK }
      : { top: o.at_mm * px, height: o.width_mm * px, width: MARK };
  return (
    <View style={styles.all}>
      <View
        style={[styles.room, { width: room.width_mm * px, height: room.length_mm * px }]}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        {placedOn(room, walls).map((o) => (
          <View
            key={o.kind}
            testID={`room-drawn-${o.kind}`}
            style={[
              styles.mark,
              o.kind === 'door' ? styles.door : styles.window,
              { [o.side]: -MARK / 2 },
              strip(o),
            ]}
          />
        ))}
      </View>
      {KINDS.map((kind) => (
        <View key={kind} style={styles.kind}>
          <View style={styles.name}>
            <View style={[styles.key, kind === 'door' ? styles.door : styles.window]} />
            <Text variant="label">{ROOM[kind]}</Text>
          </View>
          <View style={styles.chips}>
            {SIDES.map((side) => (
              <FilterChip
                key={side}
                label={ROOM.wall[side]}
                spoken={`${ROOM[kind]}: ${ROOM.wall[side]}`}
                selected={walls[kind] === side}
                onPress={() =>
                  onChange({ ...walls, [kind]: walls[kind] === side ? undefined : side })
                }
              />
            ))}
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  all: { gap: space[16] },
  room: {
    alignSelf: 'center',
    borderWidth: size.hairline,
    borderColor: color.textSecondary,
    backgroundColor: color.surfaceCard,
    margin: space[8],
  },
  mark: { position: 'absolute' },
  door: { backgroundColor: color.textPrimary },
  window: { backgroundColor: color.actionTertiaryText },
  kind: { gap: space[8] },
  name: { flexDirection: 'row', alignItems: 'center', gap: space[8] },
  key: { width: space[16], height: MARK },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8] },
});

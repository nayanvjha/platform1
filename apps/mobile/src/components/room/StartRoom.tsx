import { bedroom } from '@tatva/core';
import { useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button } from '@/components/Button';
import { FilterChip } from '@/components/Display';
import { PushedScreen } from '@/components/PushedScreen';
import { Text } from '@/components/Text';
import { TextField } from '@/components/TextField';
import { useOfflineGate } from '@/lib/connection';
import { space } from '@/theme';
import { ROOM } from './copy';
import { placedOn, WhereOpenings, type Walls } from './WhereOpenings';

/** Two sizes, what the room is for and what it may cost. Everything else can be said later. */
export function StartRoom({
  busy,
  onStart,
  children,
}: {
  busy: boolean;
  onStart: (words: string) => void;
  /** What Tatva said to the last try. */
  children?: ReactNode;
}) {
  const gate = useOfflineGate();
  const [s, set] = useState<bedroom.Start>(bedroom.FIRST);
  const [walls, setWalls] = useState<Walls>({});
  const [tried, setTried] = useState(false);
  const wall = (k: 'width' | 'length', name: string) => {
    const found = bedroom.side(s[k]);
    // Too many inches can be said at once; a box that is still empty only after a try.
    const wrong = 'error' in found && (tried || found.at === 'in') ? found : null;
    return (
      <View style={styles.wall}>
        <View style={styles.side}>
          <TextField
            label={ROOM.feet(name)}
            value={s[k].ft}
            onChangeText={(ft) => set({ ...s, [k]: { ...s[k], ft } })}
            keyboardType="number-pad"
            maxLength={2}
            showCounter={false}
            error={wrong?.at === 'ft' ? wrong.error : null}
            testID={`room-${k}-ft`}
          />
        </View>
        <View style={styles.side}>
          <TextField
            label={ROOM.inches(name)}
            value={s[k].in}
            onChangeText={(inch) => set({ ...s, [k]: { ...s[k], in: inch } })}
            keyboardType="decimal-pad"
            maxLength={4}
            showCounter={false}
            placeholder="0"
            error={wrong?.at === 'in' ? wrong.error : null}
            testID={`room-${k}-in`}
          />
        </View>
      </View>
    );
  };
  const [w, l] = [bedroom.side(s.width), bedroom.side(s.length)];
  const room = 'mm' in w && 'mm' in l ? { width_mm: w.mm, length_mm: l.mm } : null;
  const placed = room ? placedOn(room, walls) : [];
  const wrong = bedroom.clash(placed);
  const go = () => {
    setTried(true);
    if (room && !wrong)
      onStart([bedroom.startWords(s), bedroom.openingWords(placed)].filter(Boolean).join(' '));
  };
  return (
    <PushedScreen
      title={ROOM.title}
      footer={
        <Button
          label={ROOM.make}
          onPress={go}
          loading={busy}
          loadingLabel={ROOM.making}
          disabled={gate.disabled}
          reason={gate.reason}
          testID="room-make"
        />
      }
    >
      <Text variant="title1" accessibilityRole="header">
        {ROOM.startTitle}
      </Text>
      <Text tone="secondary">{ROOM.startLede}</Text>
      {children}
      <Group title={ROOM.size}>
        {wall('width', ROOM.width)}
        {wall('length', ROOM.length)}
      </Group>
      <Group title={ROOM.where}>
        <Text tone="secondary">{room ? ROOM.whereHelp : ROOM.whereNoSize}</Text>
        {room ? <WhereOpenings room={room} walls={walls} onChange={setWalls} /> : null}
        {wrong ? (
          <Text tone="danger" accessibilityRole="alert">
            {wrong}
          </Text>
        ) : null}
      </Group>
      <Group title={ROOM.needs} chips>
        {bedroom.NEEDS.map((n) => (
          <FilterChip
            key={n.id}
            label={n.label}
            selected={s.needs.includes(n.id)}
            onPress={() => set({ ...s, needs: bedroom.toggle(s.needs, n.id) })}
          />
        ))}
      </Group>
      <Group title={ROOM.budget} chips>
        {[...bedroom.BUDGETS, null].map((b) => (
          <FilterChip
            key={b ?? 'none'}
            single
            label={b ? bedroom.lakh(b) : ROOM.noBudget}
            selected={s.budget === b}
            onPress={() => set({ ...s, budget: b })}
          />
        ))}
      </Group>
    </PushedScreen>
  );
}

function Group({
  title,
  chips = false,
  children,
}: {
  title: string;
  chips?: boolean;
  children: ReactNode;
}) {
  return (
    <View style={styles.group}>
      <Text variant="title3" accessibilityRole="header">
        {title}
      </Text>
      <View style={chips ? styles.chips : styles.group}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: space[12] },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8] },
  wall: { flexDirection: 'row', gap: space[12] },
  side: { flex: 1 },
});

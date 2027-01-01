import type { PlanScene } from '@tatva/contracts';
import { bedroom } from '@tatva/core';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button } from '@/components/Button';
import { FilterChip } from '@/components/Display';
import { BottomSheet } from '@/components/Overlays';
import { Banner } from '@/components/States';
import { Text } from '@/components/Text';
import type { RoomProject, RoomProposal } from '@/lib/bedroom';
import { space } from '@/theme';
import { CHANGE, LOOK } from './copy';
import { Room3D } from './Room3D';
import { RoomPlan } from './RoomPlan';

/** A change before it happens: the room now and after, the rupees, what moves and what stays. */
export function ChangeSheet({
  proposal: p,
  now,
  busy,
  problem,
  options = null,
  onAccept,
  onDrop,
}: {
  proposal: RoomProposal;
  now: PlanScene;
  busy: boolean;
  /** The answer did not reach Tatva. */
  problem: string | null;
  /**
   * The finishes of the change, once looks are on. A change of colours alone is then shown
   * in 3D, for two plans would look the same.
   */
  options?: RoomProject['proposal_options'];
  onAccept: (way: string | null) => void;
  onDrop: () => void;
}) {
  const [way, setWay] = useState<string | null>(null);
  const shown = bedroom.wayOf(p, way);
  const other = p.alternatives.find((a) => a.id === way);
  const finish = (other ? options?.other[p.alternatives.indexOf(other)] : options?.main)?.finish;
  const seen = finish && bedroom.onlyColours(now, shown.scene) ? finish : null;
  const making = bedroom.makingOf({ scene: shown.scene, making: p.making }, now);
  const look = [...(other ? other.checks : p.new_problems).map((c) => c.text), ...making.say];
  const moves = other
    ? other.steps
    : [...p.understood.map((u) => `${u.label}: ${u.from} to ${u.to}`), ...p.moves, ...p.assumed];
  const notDone = other ? other.gives_up : p.not_done;
  const list = (title: string, lines: readonly string[]) =>
    lines.length ? (
      <View style={styles.group}>
        <Text variant="label" accessibilityRole="header">
          {title}
        </Text>
        {lines.map((l) => (
          <Text key={l}>{bedroom.inFeet(l)}</Text>
        ))}
      </View>
    ) : null;
  return (
    <BottomSheet
      visible
      onClose={onDrop}
      title={bedroom.inFeet(p.title ?? p.words)}
      footer={
        <View style={styles.group}>
          <Button
            label={CHANGE.make}
            onPress={() => onAccept(way)}
            loading={busy}
            loadingLabel={CHANGE.changing}
            testID="room-accept"
          />
          <Button
            label={CHANGE.notNow}
            variant="tertiary"
            onPress={onDrop}
            disabled={busy}
            testID="room-drop"
          />
        </View>
      }
    >
      {problem ? <Banner tone="danger" title={problem} /> : null}
      <Text variant="small" tone="secondary">
        {CHANGE.lead}
      </Text>
      {seen ? (
        <View style={styles.seen}>
          <Room3D scene={shown.scene} finish={seen} of={`${p.id}/${way ?? ''}`} />
          <Text variant="small">{LOOK.seen}</Text>
        </View>
      ) : (
        <View style={styles.pair}>
          <View style={styles.half}>
            <RoomPlan scene={now} small label={CHANGE.nowLabel} />
            <Text variant="small" tone="secondary">
              {CHANGE.now}
            </Text>
          </View>
          <View style={styles.half}>
            <RoomPlan scene={shown.scene} small label={CHANGE.afterLabel} />
            <Text variant="small">{CHANGE.after}</Text>
          </View>
        </View>
      )}
      <View>
        <Text variant="title2" testID="room-difference">
          {bedroom.signed(shown.difference)}
        </Text>
        <Text>{CHANGE.total(bedroom.money(shown.total))}</Text>
        <Text variant="small" tone="secondary">
          {bedroom.budgetLine(shown.total, p.budget.limit_paise)}
        </Text>
      </View>
      {look.length ? (
        <Banner tone="warning" title={CHANGE.look} message={bedroom.inFeet(look.join('\n'))} />
      ) : null}
      {list(CHANGE.changes, moves)}
      {list(CHANGE.notDone, notDone)}
      {other ? null : list(CHANGE.stays, [seen ? bedroom.LOOK_STAYS : bedroom.stays(p)])}
      {p.alternatives.length ? (
        <View style={styles.group}>
          <Text variant="label" accessibilityRole="header">
            {CHANGE.ways}
          </Text>
          <View style={styles.chips}>
            {[
              { id: null, words: CHANGE.asAsked, total: p.estimate.total_paise },
              ...p.alternatives.map((a) => ({
                id: a.id,
                words: [...a.steps, ...a.gives_up.map(CHANGE.without)].join('. '),
                total: a.estimate.total_paise,
              })),
            ].map((o) => (
              <FilterChip
                key={o.id ?? 'asked'}
                single
                label={`${bedroom.inFeet(o.words)}, ${bedroom.money(o.total)}`}
                selected={way === o.id}
                onPress={() => setWay(o.id)}
              />
            ))}
          </View>
        </View>
      ) : null}
      {list(CHANGE.maker, making.maker)}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  group: { gap: space[8] },
  pair: { flexDirection: 'row', gap: space[12] },
  seen: { gap: space[4] },
  half: { flex: 1, gap: space[4] },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8] },
});

import { QUOTATION_UNIT_LABEL, type PlanBoq, type PlanScene } from '@tatva/contracts';
import { boqQuantityText, materialBoq } from '@tatva/design';
import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { FilterChip } from '@/components/Display';
import { Text } from '@/components/Text';
import { featureOn, useFeatures } from '@/lib/features';
import { color, size, space } from '@/theme';
import { PLAN_EDIT } from './copy';

/** The material BOQ's `generated_at` is metadata for exports; nothing here shows it. */
const NOT_SHOWN_TIME = '1970-01-01T00:00:00.000Z';

const quantityText = (q: number) => (Number.isInteger(q) ? String(q) : q.toFixed(2));

/**
 * Design parity P4.1 (068): the estimate by room, with room chips, as the web's BOQ "By room"
 * tab reads it: each room's lines from the same plan BOQ the trade view uses (`estimateView`'s
 * `boq`), each with its quantity, "Source: Plan version 3" and where the number came from (the line's own
 * formula). Quantities only: no rate, price or total.
 */
export function RoomQuantities({ boq, version }: { boq: PlanBoq; version: number }) {
  const [pick, setPick] = useState<string | null>(null);
  const rooms = boq.rooms;
  const room = rooms.find((r) => r.room_id === pick) ?? rooms[0] ?? null;
  if (!room)
    return (
      <Text variant="small" tone="secondary">
        {PLAN_EDIT.materialEmpty}
      </Text>
    );
  return (
    <View style={styles.root} testID="estimate-by-room">
      <View style={styles.chips} accessibilityRole="radiogroup">
        {rooms.map((r) => (
          <FilterChip
            key={r.room_id}
            single
            label={r.level_name ? `${r.room_name}, ${r.level_name}` : r.room_name}
            selected={r.room_id === room.room_id}
            onPress={() => setPick(r.room_id)}
            testID={`estimate-room-${r.room_id}`}
          />
        ))}
      </View>
      <Text variant="eyebrow" tone="secondary">
        {room.room_name}
      </Text>
      {room.status !== 'measured' ? (
        <Text variant="small" tone="secondary" testID="estimate-room-unmeasured">
          {room.reason ?? PLAN_EDIT.roomNotMeasured}
        </Text>
      ) : room.lines.length === 0 ? (
        <Text variant="small" tone="secondary">
          {PLAN_EDIT.noLines}
        </Text>
      ) : (
        <View style={styles.list}>
          {room.lines.map((l) => (
            <View key={l.id} style={styles.line} accessible>
              <View style={styles.head}>
                <Text variant="body" style={styles.flex}>
                  {l.item}
                </Text>
                <Text variant="label">{`${boqQuantityText(l)} ${QUOTATION_UNIT_LABEL[l.unit]}`}</Text>
              </View>
              <Text variant="caption" tone="secondary">
                {PLAN_EDIT.sourcePlan(version)}
              </Text>
              <Text variant="small" tone="secondary">
                {l.formula}
              </Text>
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

/**
 * Design parity P4.1 (068): the estimate by material, the web's "By material" tab
 * (`materialBoq`): one line per finish and surface, with the rooms it comes from. Quantities only.
 */
export function MaterialQuantities({ plan }: { plan: PlanScene }) {
  const scaleGate = featureOn(useFeatures(), 'mvx_plan_scale_gate');
  const boq = useMemo(
    () => materialBoq(plan, { generated_at: NOT_SHOWN_TIME, scaleGate }),
    [plan, scaleGate],
  );
  if (boq.lines.length === 0)
    return (
      <Text variant="small" tone="secondary">
        {boq.not_measured[0]?.reason ?? PLAN_EDIT.materialEmpty}
      </Text>
    );
  return (
    <View style={styles.root} testID="estimate-by-material">
      <View style={styles.list}>
        {boq.lines.map((l) => (
          <View key={l.id} style={styles.line} accessible>
            <View style={styles.head}>
              <Text variant="body" style={styles.flex}>
                {l.finish_label}
              </Text>
              <Text variant="label">{`${quantityText(l.quantity)} ${QUOTATION_UNIT_LABEL[l.unit]}`}</Text>
            </View>
            <Text variant="small" tone="secondary">
              {`${PLAN_EDIT.fromRooms(l.rooms.length)}: ${l.rooms.map((r) => r.room_name).join(', ')}`}
            </Text>
          </View>
        ))}
      </View>
      {boq.not_measured.length ? (
        <View style={styles.root}>
          <Text variant="label">{PLAN_EDIT.notMeasured}</Text>
          {boq.not_measured.map((r) => (
            <Text key={r.room_id} variant="small" tone="secondary">
              {`${r.room_name}: ${r.reason}`}
            </Text>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: space[12] },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8] },
  list: { borderTopWidth: size.hairline, borderTopColor: color.borderSubtle },
  line: {
    gap: space[4],
    paddingVertical: space[12],
    borderBottomWidth: size.hairline,
    borderBottomColor: color.borderSubtle,
  },
  head: { flexDirection: 'row', alignItems: 'baseline', gap: space[8] },
  flex: { flex: 1 },
});

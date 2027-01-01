import type { PlanScene } from '@tatva/contracts';
import {
  calibrationFromCorners,
  calibrationFromWall,
  parseLength,
  roomCorners,
  wallLengths,
  type WallLengthBasis,
} from '@tatva/design';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button } from '@/components/Button';
import { FilterChip } from '@/components/Display';
import { TextField } from '@/components/TextField';
import { Text } from '@/components/Text';
import { color, radius, size, space } from '@/theme';
import { PLAN_SCALE } from './copy';

type Unit = 'mm' | 'm' | 'ft';
const UNITS: readonly Unit[] = ['mm', 'm', 'ft'];

/** What was typed, in mm: a unit written in the text wins over the chosen chip. */
export function typedMm(text: string, unit: Unit): number | null {
  const t = text.trim();
  return parseLength(/[a-z'"]/i.test(t) ? t : t ? `${t} ${unit}` : '');
}

/** The corners chosen so far, of one room; the plan view shows and changes them too. */
export interface CornerPick {
  roomId: string | null;
  corners: readonly number[];
}

/** A tap on a corner: a chosen one is let go, and a third takes the place of the second. */
export const toggleCorner = (picked: readonly number[], i: number): readonly number[] =>
  picked.includes(i) ? picked.filter((c) => c !== i) : [...picked.slice(0, 1), i];

/**
 * PS-02 on the phone (FR-1, FR-3, FR-7): "Not scaled yet" and the way to set the scale from one
 * length the person has measured: a wall, picked on the plan above by a tap, or the distance between
 * two corners of a room, picked on the plan or from the numbered list here. Nothing is dragged, and
 * neither point has to be placed by hand. The panel says how long it is on the picture, asks which
 * way it was measured, and shows what will be used before anything changes. Setting it is one step
 * in the plan's own history, so Undo takes it back and Save works as for any change (offline too).
 */
export function ScalePanel({
  scene,
  levelId,
  wallId,
  roomId,
  pick,
  onPick,
  units,
  onSet,
}: {
  scene: PlanScene;
  levelId: string;
  /** The wall chosen on the plan; null asks for one. */
  wallId: string | null;
  /** The room chosen on the plan or in the list below it. */
  roomId: string | null;
  /** The corners chosen; null while a wall is asked for. */
  pick: CornerPick | null;
  onPick: (pick: CornerPick | null) => void;
  units: 'metric' | 'imperial';
  onSet: (factor: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [unit, setUnit] = useState<Unit>(units === 'imperial' ? 'ft' : 'mm');
  const [basis, setBasis] = useState<WallLengthBasis>('inside_face');
  const [error, setError] = useState<string | null>(null);

  const picture = scene.levels.find((l) => l.id === levelId)?.underlay ?? null;
  const onLevel = new Set(scene.nodes.filter((n) => n.level_id === levelId).map((n) => n.id));
  const walls = scene.walls.some((w) => onLevel.has(w.a));
  const wall = wallId && wallLengths(scene, wallId, levelId) ? wallId : null;
  const corners = pick && roomId ? roomCorners(scene, levelId, roomId) : [];
  const chosen = pick && pick.roomId === roomId ? pick.corners : [];
  const [first, second] = chosen;
  const mm = typedMm(text, unit);
  const real = { plan: scene, levelId, basis, realLengthMm: mm ?? 0 };
  const tried = pick
    ? roomId && first !== undefined && second !== undefined
      ? calibrationFromCorners({ ...real, roomId, corners: [first, second] })
      : null
    : wall
      ? calibrationFromWall({ ...real, wallId: wall })
      : null;
  const px = tried?.pixels ? Math.round(tried.pixels).toLocaleString('en-IN') : null;
  const blocked = !picture ? PLAN_SCALE.noPicture : !walls ? PLAN_SCALE.noWalls : null;
  const ask = !pick
    ? px
      ? PLAN_SCALE.picked(px)
      : PLAN_SCALE.pickWall
    : !roomId
      ? PLAN_SCALE.pickRoom
      : corners.length < 2
        ? PLAN_SCALE.openRoom
        : first === undefined
          ? PLAN_SCALE.pickCorners
          : second === undefined || !px
            ? PLAN_SCALE.pickSecond
            : PLAN_SCALE.pickedCorners(first + 1, second + 1, px);

  const set = () => {
    if (mm === null) return setError(PLAN_SCALE.typeLength);
    if (!tried?.ok)
      return setError(
        tried?.error === 'reference_too_short_pixels'
          ? pick
            ? PLAN_SCALE.cornersShort
            : PLAN_SCALE.tooShort
          : tried?.error === 'reference_length_out_of_range'
            ? PLAN_SCALE.outOfRange
            : ask,
      );
    setError(null);
    onSet(tried.factor);
  };

  return (
    <View style={styles.panel} testID="plan-scale">
      <View accessible accessibilityLabel={PLAN_SCALE.a11yNotSet} style={styles.text}>
        <Text variant="label">{PLAN_SCALE.title}</Text>
        <Text variant="small" tone="secondary">
          {blocked ?? PLAN_SCALE.why}
        </Text>
      </View>
      {blocked ? null : !open ? (
        <Button
          label={PLAN_SCALE.open}
          variant="secondary"
          size="md"
          fullWidth={false}
          onPress={() => setOpen(true)}
          testID="plan-scale-open"
        />
      ) : (
        <>
          <View style={styles.text}>
            <Text variant="label">{PLAN_SCALE.from}</Text>
            <View
              style={styles.chips}
              accessibilityRole="radiogroup"
              accessibilityLabel={PLAN_SCALE.from}
            >
              {(['wall', 'corners'] as const).map((w) => (
                <FilterChip
                  key={w}
                  single
                  label={PLAN_SCALE.ways[w]}
                  selected={(pick !== null) === (w === 'corners')}
                  onPress={() => {
                    setError(null);
                    onPick(w === 'corners' ? { roomId, corners: [] } : null);
                  }}
                  testID={`plan-scale-way-${w}`}
                />
              ))}
            </View>
          </View>
          <Text variant="body" accessibilityLiveRegion="polite" testID="plan-scale-picked">
            {ask}
          </Text>
          {pick && corners.length >= 2 ? (
            <View style={styles.chips}>
              {corners.map((c, i) => (
                <FilterChip
                  key={i}
                  label={PLAN_SCALE.corner(i + 1, c.down, c.across)}
                  selected={chosen.includes(i)}
                  onPress={() => {
                    setError(null);
                    onPick({ roomId, corners: toggleCorner(chosen, i) });
                  }}
                  testID={`plan-scale-corner-${i + 1}`}
                />
              ))}
            </View>
          ) : null}
          {px ? (
            <>
              <View style={styles.text}>
                <Text variant="label">{PLAN_SCALE.how}</Text>
                <View
                  style={styles.chips}
                  accessibilityRole="radiogroup"
                  accessibilityLabel={PLAN_SCALE.how}
                >
                  {(['inside_face', 'centre_line'] as const).map((b) => (
                    <FilterChip
                      key={b}
                      single
                      label={PLAN_SCALE.basis[b]}
                      selected={basis === b}
                      onPress={() => setBasis(b)}
                      testID={`plan-scale-${b}`}
                    />
                  ))}
                </View>
                <Text variant="small" tone="secondary">
                  {PLAN_SCALE.basisHelp[basis]}
                </Text>
              </View>
              {/* Above the field: the keyboard and the Save bar cover what is below it. */}
              {mm !== null ? (
                <Text variant="body" accessibilityLiveRegion="polite" testID="plan-scale-readout">
                  {PLAN_SCALE.readout(px, mm.toLocaleString('en-IN'))}
                </Text>
              ) : null}
              <TextField
                label={PLAN_SCALE.length}
                value={text}
                onChangeText={(v) => {
                  setText(v);
                  setError(null);
                }}
                // Feet are often typed with inches, which the number pad cannot write.
                keyboardType={unit === 'ft' ? 'default' : 'decimal-pad'}
                returnKeyType="done"
                onSubmitEditing={set}
                helper={PLAN_SCALE.example[unit]}
                error={error}
                testID="plan-scale-length"
              />
              <View
                style={styles.chips}
                accessibilityRole="radiogroup"
                accessibilityLabel={PLAN_SCALE.unit}
              >
                {UNITS.map((u) => (
                  <FilterChip
                    key={u}
                    single
                    label={PLAN_SCALE.units[u]}
                    selected={unit === u}
                    onPress={() => {
                      setUnit(u);
                      setError(null);
                    }}
                    testID={`plan-scale-unit-${u}`}
                  />
                ))}
              </View>
              <Button label={PLAN_SCALE.set} onPress={set} testID="plan-scale-set" />
            </>
          ) : null}
        </>
      )}
    </View>
  );
}

/** PS-02 (FR-3): once the scale is set the row stays, and says where the sizes come from. */
export function ScaleSetRow() {
  return (
    <View
      style={styles.panel}
      accessible
      accessibilityLabel={PLAN_SCALE.a11ySet}
      testID="plan-scale-set-row"
    >
      <Text variant="label">{PLAN_SCALE.isSet}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: {
    gap: space[12],
    padding: space[16],
    borderRadius: radius.xs,
    borderWidth: size.hairline,
    borderColor: color.borderSubtle,
    backgroundColor: color.surfaceRaised,
  },
  text: { gap: space[4] },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8] },
});

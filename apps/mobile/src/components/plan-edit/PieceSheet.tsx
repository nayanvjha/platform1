import type { PlanFurniture, PlanScene } from '@tatva/contracts';
import type { PlanCommand, SimpleUnits } from '@tatva/design';
import { StyleSheet, View } from 'react-native';
import { Button } from '@/components/Button';
import { SizeField } from '@/components/design/SizeField';
import { IconButton } from '@/components/IconButton';
import { planStudioWebAddress } from '@/components/plans/PlanScreens';
import { Text } from '@/components/Text';
import { nudgeDelta, stepText, type Nudge } from '@/lib/plan-edit';
import {
  canDuplicate,
  newPieceId,
  PIECE_NUDGE_MM,
  PIECE_SIZE_RANGE_MM,
  pieceBadge,
  pieceDuplicateCommand,
  pieceNudgeCommand,
  pieceRemoveCommand,
  pieceSizeCommand,
  pieceTurnCommand,
  sizeLock,
} from '@/lib/plan-furniture';
import { color, radius, size, space } from '@/theme';
import { PLAN_EDIT } from './copy';

const NUDGES: { dir: Nudge; label: string }[] = [
  { dir: 'up', label: PLAN_EDIT.moveUp },
  { dir: 'down', label: PLAN_EDIT.moveDown },
  { dir: 'left', label: PLAN_EDIT.moveLeft },
  { dir: 'right', label: PLAN_EDIT.moveRight },
];

/**
 * AHS-P08.3: the sheet for one selected piece, docked under the plan so the plan stays in view
 * while a piece moves. Name, size and lock; four arrows of 50 mm, Turn 90, Size, Duplicate and
 * Delete. Every action is one `PlanCommand` step in the editor's own `run` (so the engine's
 * refusals, the kept locks, undo and the one Save all apply); this sheet sends nothing. A locked
 * piece shows no action. What the phone does not do says "This is on the web".
 */
export function PieceSheet({
  scene,
  piece,
  units,
  layerLocked,
  onRun,
  onClose,
}: {
  scene: PlanScene;
  piece: PlanFurniture;
  units: SimpleUnits;
  /** The furniture layer is locked (the engine refuses every change to a piece). */
  layerLocked: boolean;
  /** One undo step; false when the engine or a kept lock refused it (the editor shows why). */
  onRun: (cmds: PlanCommand[], label: string, done?: string) => boolean;
  onClose: () => void;
}) {
  const t = (mm: number) => stepText(mm, units);
  const name = piece.item.label;
  const locked = piece.locked || layerLocked;
  const fixed = sizeLock(piece);
  const web = planStudioWebAddress();
  const range = PLAN_EDIT.sizeRange(t(PIECE_SIZE_RANGE_MM.min), t(PIECE_SIZE_RANGE_MM.max));
  const { width_mm: w, depth_mm: d } = piece.size;

  return (
    <View style={styles.sheet} testID="piece-sheet" accessibilityLabel={name}>
      <View style={styles.head}>
        <View style={styles.headText}>
          <Text variant="title3" accessibilityRole="header" testID="piece-sheet-name">
            {name}
          </Text>
          <Text variant="caption" tone="secondary" testID="piece-sheet-size">
            {`${pieceBadge(piece)}, ${PLAN_EDIT.pieceSizeLine(t(w), t(d))}`}
          </Text>
          {locked ? (
            <Text variant="small" tone="secondary" testID="piece-sheet-locked">
              {`${PLAN_EDIT.lockedBadge}. ${PLAN_EDIT.pieceLockedLine}`}
            </Text>
          ) : null}
        </View>
        <IconButton icon="close" label={PLAN_EDIT.clearPiece} onPress={onClose} />
      </View>

      {locked ? null : (
        <>
          <Text variant="label">{PLAN_EDIT.pieceMove(t(PIECE_NUDGE_MM))}</Text>
          <View style={styles.row}>
            {NUDGES.map((n) => (
              <Button
                key={n.dir}
                label={n.label}
                variant="secondary"
                size="md"
                fullWidth={false}
                accessibilityLabel={PLAN_EDIT.moveA11y(n.label, t(PIECE_NUDGE_MM))}
                onPress={() => {
                  const delta = nudgeDelta(n.dir, PIECE_NUDGE_MM);
                  onRun(
                    [pieceNudgeCommand(piece.id, delta.dx, delta.dy)],
                    PLAN_EDIT.labelMove(name),
                  );
                }}
                testID={`piece-nudge-${n.dir}`}
              />
            ))}
            <Button
              label={PLAN_EDIT.turn}
              variant="secondary"
              size="md"
              fullWidth={false}
              accessibilityLabel={PLAN_EDIT.turnA11y(name)}
              onPress={() => onRun([pieceTurnCommand(piece)], PLAN_EDIT.labelTurn(name))}
              testID="piece-turn"
            />
          </View>

          <Text variant="label">{PLAN_EDIT.sizeHeading}</Text>
          {fixed ? (
            <Text variant="small" tone="secondary" testID="piece-size-fixed">
              {fixed === 'catalogue'
                ? `${PLAN_EDIT.catalogueSize}. ${PLAN_EDIT.fixedSizeNote}`
                : fixed === 'measured'
                  ? `${PLAN_EDIT.measuredSize}. ${PLAN_EDIT.measuredSizeNote}`
                  : `${PLAN_EDIT.partsSize}. ${PLAN_EDIT.onTheWeb}`}
            </Text>
          ) : (
            <View style={styles.row}>
              {(
                [
                  { label: PLAN_EDIT.widthLabel, value: w, key: 'width' },
                  { label: PLAN_EDIT.depthLabel, value: d, key: 'depth' },
                ] as const
              ).map((f) => (
                <View key={`${piece.id}-${f.key}-${f.value}`} style={styles.field}>
                  <SizeField
                    label={f.label}
                    value={f.value}
                    disabled={false}
                    minMm={PIECE_SIZE_RANGE_MM.min}
                    maxMm={PIECE_SIZE_RANGE_MM.max}
                    errorText={range}
                    testID={`piece-size-${f.key}`}
                    onCommit={(mm) =>
                      onRun(
                        [
                          pieceSizeCommand(
                            piece,
                            f.key === 'width' ? mm : w,
                            f.key === 'depth' ? mm : d,
                          ),
                        ],
                        PLAN_EDIT.labelSize(name),
                      )
                    }
                  />
                </View>
              ))}
            </View>
          )}

          <View style={styles.row}>
            {canDuplicate(piece) ? (
              <Button
                label={PLAN_EDIT.duplicate}
                variant="secondary"
                size="md"
                fullWidth={false}
                accessibilityLabel={PLAN_EDIT.duplicateA11y(name)}
                onPress={() => {
                  const cmd = pieceDuplicateCommand(scene, piece, newPieceId(scene));
                  if (cmd) onRun([cmd], PLAN_EDIT.labelDuplicate(name), PLAN_EDIT.duplicated(name));
                }}
                testID="piece-duplicate"
              />
            ) : null}
            <Button
              label={PLAN_EDIT.deletePiece}
              variant="secondary"
              size="md"
              fullWidth={false}
              accessibilityLabel={PLAN_EDIT.deleteA11y(name)}
              onPress={() => {
                if (
                  onRun(
                    [pieceRemoveCommand(piece.id)],
                    PLAN_EDIT.labelDelete(name),
                    PLAN_EDIT.deleted(name),
                  )
                )
                  onClose();
              }}
              testID="piece-delete"
            />
          </View>
        </>
      )}

      <View style={styles.web} testID="piece-on-web">
        <Text variant="label">{PLAN_EDIT.onTheWeb}</Text>
        <Text variant="small" tone="secondary">
          {web ? `${PLAN_EDIT.onTheWebWhat} ${PLAN_EDIT.onTheWebAt(web)}` : PLAN_EDIT.onTheWebWhat}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  sheet: {
    gap: space[8],
    padding: space[16],
    borderRadius: radius.xs,
    borderWidth: size.hairline,
    borderColor: color.borderSubtle,
    backgroundColor: color.surfaceRaised,
  },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: space[8] },
  headText: { flex: 1, gap: space[4] },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8] },
  field: { flexGrow: 1, minWidth: 120 },
  web: { gap: space[4], paddingTop: space[8] },
});

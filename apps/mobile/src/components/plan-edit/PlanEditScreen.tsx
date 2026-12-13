import type { Lock, PlanScene } from '@tatva/contracts';
import { analysePlan, pieceRoom, roomSides, type PlanCommand } from '@tatva/design';
import { router, useNavigation } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button } from '@/components/Button';
import { FilterChip } from '@/components/Display';
import { Dialog } from '@/components/Overlays';
import { PushedScreen } from '@/components/PushedScreen';
import { Banner, Skeleton, useOffline } from '@/components/States';
import { Text } from '@/components/Text';
import { PlanIso } from '@/components/plans/PlanIso';
import { PlanView2D } from '@/components/plans/PlanView2D';
import { ApiError } from '@/lib/api';
import { useLoad } from '@/lib/design';
import { featureOn, useFeatures } from '@/lib/features';
import {
  applyEdit,
  canRedo,
  canUndo,
  defaultStep,
  EDIT_STEPS,
  editability,
  moveRoomCommand,
  moveWallCommand,
  nudgeDelta,
  offsetRoomCommand,
  redoEdit,
  roomEdgeCommand,
  startEdit,
  stepText,
  undoEdit,
  type EditHistory,
  type Nudge,
} from '@/lib/plan-edit';
import { canReplace, pieceBadge, piecesInRoom } from '@/lib/plan-furniture';
import { planRoomsApi } from '@/lib/plan-rooms';
import { planUnits, roomRows } from '@/lib/plan-view-model';
import { plansApi, PlanTooNewError, rememberPlan } from '@/lib/plans';
import { color, size, space } from '@/theme';
import { PLAN_3D, PLAN_EDIT } from './copy';
import { FinishesSheet } from './FinishesSheet';
import { ReplaceSheet } from './ReplaceSheet';

/** A refused save, in words. */
export function editSaveProblem(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.code === 'DESIGN_VERSION_CONFLICT') return PLAN_EDIT.conflict;
    if (err.code === 'PLAN_LOCKED') return PLAN_EDIT.keptLock;
    if (err.code === 'DESIGN_LIMIT_REACHED') return PLAN_EDIT.limit;
    if (err.code === 'PROJECT_ARCHIVED') return PLAN_EDIT.archived;
  }
  return PLAN_EDIT.failed;
}

type Notice = { tone: 'neutral' | 'danger'; text: string };

/**
 * Design parity P4.1 (066, 068 entry): edit a plan on the phone. `GET /plans/:id` and
 * `GET /plans/:id/locks` to open; every change is a `PlanCommand` run through the shared design
 * history (`lib/plan-edit.ts`); Save writes one new version with `PUT /plans/:id` and the
 * version it started from (`planRoomsApi.save`), owner and editor only, online only. A version
 * conflict reloads the newest version and says the changes were not saved.
 */
export function PlanEditScreen({ id }: { id: string }) {
  const offline = useOffline();
  const plan = useLoad(() => plansApi.get(id), `plan-edit:${id}`);
  // A failed locks read stops the editor (with a retry): without the locks it could offer handles
  // on a room the plan keeps.
  const locks = useLoad(
    () => planRoomsApi.locks(id).then((l) => l.items.map((i) => i.lock)),
    `plan-edit-locks:${id}`,
  );
  const [edits, setEdits] = useState<{ key: string; history: EditHistory } | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirm, setConfirm] = useState<'discard' | 'leave' | null>(null);
  // Back with unsaved changes (app bar, Android back, the iOS swipe) asks first, as the profile
  // editor does (`beforeRemove`).
  const navigation = useNavigation();
  const unsavedRef = useRef(0);
  const pending = useRef<(() => void) | null>(null);
  useEffect(
    () =>
      navigation.addListener('beforeRemove', (e) => {
        if (unsavedRef.current === 0) return;
        e.preventDefault();
        pending.current = () => navigation.dispatch(e.data.action);
        setConfirm('leave');
      }),
    [navigation],
  );
  const changesNow =
    edits && plan.data && edits.key === `${plan.data.id}:${plan.data.current_version}`
      ? edits.history.past.length
      : 0;
  useEffect(() => {
    unsavedRef.current = changesNow;
  });

  if (!plan.data || locks.error) {
    const failed = plan.error ?? locks.error;
    const tooNew = failed instanceof PlanTooNewError;
    const gone = failed instanceof ApiError && failed.status === 404;
    return (
      <PushedScreen title={PLAN_EDIT.title}>
        {failed ? (
          <View style={styles.block}>
            <Banner
              tone="neutral"
              title={
                tooNew ? PLAN_EDIT.tooNew : gone ? PLAN_EDIT.notAvailable : PLAN_EDIT.loadFailed
              }
            />
            {!tooNew && !gone ? (
              <Button
                label={PLAN_EDIT.tryAgain}
                variant="secondary"
                onPress={() => {
                  if (plan.error) plan.reload();
                  if (locks.error) locks.reload();
                }}
              />
            ) : null}
          </View>
        ) : (
          <Skeleton preset="row" />
        )}
      </PushedScreen>
    );
  }
  if (!locks.data) {
    return (
      <PushedScreen title={PLAN_EDIT.title}>
        <Skeleton preset="row" />
      </PushedScreen>
    );
  }

  const detail = plan.data;
  // The history belongs to the version it started from; a save or a reload starts a fresh one.
  const key = `${detail.id}:${detail.current_version}`;
  const history = edits?.key === key ? edits.history : startEdit(detail.scene, locks.data);
  const changes = history.past.length;

  const save = async () => {
    setNotice(null);
    setSaving(true);
    try {
      const next = await planRoomsApi.save(detail.id, {
        base_version: detail.current_version,
        scene: history.present.plan,
        kind: 'save',
      });
      rememberPlan(next);
      plan.setData(next);
      setEdits(null);
      setNotice({ tone: 'neutral', text: PLAN_EDIT.saved(next.current_version) });
    } catch (e) {
      setNotice({ tone: 'danger', text: editSaveProblem(e) });
      if (e instanceof ApiError && e.code === 'DESIGN_VERSION_CONFLICT') {
        setEdits(null);
        plan.reload();
      }
    } finally {
      setSaving(false);
    }
  };

  const leave = () => router.back();
  const canEdit = detail.my_role === 'owner' || detail.my_role === 'editor';

  return (
    <PushedScreen
      title={PLAN_EDIT.title}
      onBack={leave}
      footer={
        canEdit ? (
          <View style={styles.footer}>
            {changes > 0 ? (
              <Text variant="caption" tone="secondary" testID="plan-edit-unsaved">
                {PLAN_EDIT.unsaved(changes)}
              </Text>
            ) : null}
            <View style={styles.row}>
              <Button
                label={PLAN_EDIT.undo}
                icon="undo"
                variant="secondary"
                size="md"
                fullWidth={false}
                disabled={!canUndo(history) || saving}
                onPress={() => setEdits({ key, history: undoEdit(history) })}
                testID="plan-edit-undo"
              />
              <Button
                label={PLAN_EDIT.redo}
                icon="redo"
                variant="secondary"
                size="md"
                fullWidth={false}
                disabled={!canRedo(history) || saving}
                onPress={() => setEdits({ key, history: redoEdit(history) })}
                testID="plan-edit-redo"
              />
              {changes > 0 ? (
                <Button
                  label={PLAN_EDIT.discard}
                  variant="tertiary"
                  size="md"
                  fullWidth={false}
                  disabled={saving}
                  onPress={() => setConfirm('discard')}
                  testID="plan-edit-discard"
                />
              ) : null}
            </View>
            <Button
              label={PLAN_EDIT.save}
              loading={saving}
              loadingLabel={PLAN_EDIT.saving}
              disabled={changes === 0 || offline}
              reason={offline ? PLAN_EDIT.offline : undefined}
              onPress={() => void save()}
              testID="plan-edit-save"
            />
          </View>
        ) : undefined
      }
    >
      <Text variant="caption" tone="tertiary">
        {PLAN_EDIT.planLine(detail.title, detail.current_version)}
      </Text>
      {notice ? <Banner tone={notice.tone} title={notice.text} /> : null}
      <EditBody
        scene={history.present.plan}
        history={history}
        locks={locks.data}
        canEdit={canEdit}
        onHistory={(h) => setEdits({ key, history: h })}
        onNotice={setNotice}
      />
      <Dialog
        visible={confirm !== null}
        title={PLAN_EDIT.discardTitle}
        body={PLAN_EDIT.discardBody}
        confirmLabel={PLAN_EDIT.discard}
        cancelLabel={PLAN_EDIT.keepEditing}
        destructive
        onConfirm={() => {
          const go = confirm === 'leave' ? pending.current : null;
          pending.current = null;
          unsavedRef.current = 0;
          setConfirm(null);
          setEdits(null);
          go?.();
        }}
        onCancel={() => {
          pending.current = null;
          setConfirm(null);
        }}
      />
    </PushedScreen>
  );
}

function EditBody({
  scene,
  history,
  locks,
  canEdit,
  onHistory,
  onNotice,
}: {
  scene: PlanScene;
  history: EditHistory;
  locks: readonly Lock[];
  canEdit: boolean;
  onHistory: (h: EditHistory) => void;
  onNotice: (n: Notice | null) => void;
}) {
  const units = planUnits(scene);
  const levels = useMemo(() => [...scene.levels].sort((a, b) => a.order - b.order), [scene]);
  const [levelPick, setLevelPick] = useState(levels[0]!.id);
  const levelId = levels.some((l) => l.id === levelPick) ? levelPick : levels[0]!.id;
  const [roomId, setRoomId] = useState<string | null>(null);
  const [wallId, setWallId] = useState<string | null>(null);
  const [step, setStep] = useState(() => defaultStep(units));
  const [finishes, setFinishes] = useState(false);
  // Design parity P2.13 (066): furniture, behind `plan_app_furniture` (off everywhere, seed 145);
  // real products in Replace also need the catalogue (`catalogue`, `features.plan_catalogue`).
  const features = useFeatures();
  const furnitureOn = featureOn(features, 'plan_app_furniture');
  const catalogueOn = featureOn(features, 'catalogue');
  const [pieceId, setPieceId] = useState<string | null>(null);
  const [replacing, setReplacing] = useState<string | null>(null);
  // Design parity P4.2 (065): the same plan, history and selection seen in 3D. The 3D view only
  // picks the room; every change still goes through `run` and the one Save.
  const [mode, setMode] = useState<'2d' | '3d'>('2d');
  const rows = useMemo(() => roomRows(scene, units), [scene, units]);
  const levelRows = rows.filter((r) => r.level_id === levelId);
  const an = useMemo(() => analysePlan(scene, levelId), [scene, levelId]);
  const may = useMemo(() => editability(scene, locks), [scene, locks]);
  const room = roomId ? (scene.rooms.find((r) => r.id === roomId) ?? null) : null;
  const wall = wallId ? (an.walls.get(wallId) ?? null) : null;
  const t = (mm: number) => stepText(mm, units);

  /** One undo step through the shared design history; the engine's refusal is shown as is. */
  const run = (cmds: PlanCommand[]): boolean => {
    const res = applyEdit(history, cmds);
    if (!res.ok) {
      onNotice({ tone: 'danger', text: res.message });
      return false;
    }
    onNotice(null);
    onHistory(res.history);
    return true;
  };

  const selectRoom = (id: string | null) => {
    setRoomId(id);
    setWallId(null);
    setPieceId(null);
  };
  /** A tapped piece selects its room too, so its row (and Replace) shows below the plan. */
  const selectPiece = (id: string | null) => {
    const f = id ? scene.furniture.find((x) => x.id === id) : undefined;
    const r = f ? pieceRoom(scene, f) : null;
    if (r) {
      setRoomId(r);
      setWallId(null);
    }
    setPieceId(id);
  };
  const replacingPiece = replacing ? scene.furniture.find((x) => x.id === replacing) : undefined;
  const plan2d = (
    <PlanView2D
      plan={scene}
      levelId={levelId}
      rows={levelRows}
      selectedRoomId={roomId}
      onSelectRoom={selectRoom}
      furniture={furnitureOn ? { selectedId: pieceId, onSelect: selectPiece } : undefined}
      edit={
        canEdit
          ? {
              selectedWallId: wallId,
              onSelectWall: (id) => {
                setWallId(id);
                setRoomId(null);
              },
              canEditRoom: (id) => may.room(id).geometry,
              canEditWall: (id) => may.wall(id),
              stepMm: step,
              units,
              onCommand: (c) => {
                run([c]);
              },
            }
          : undefined
      }
    />
  );
  const view = (
    <View style={styles.group}>
      <View
        style={styles.chips}
        accessibilityRole="radiogroup"
        accessibilityLabel={PLAN_3D.viewChoice}
      >
        {(['2d', '3d'] as const).map((m) => (
          <FilterChip
            key={m}
            single
            label={m === '2d' ? PLAN_3D.view2d : PLAN_3D.view3d}
            selected={mode === m}
            onPress={() => setMode(m)}
            testID={`plan-edit-view-${m}`}
          />
        ))}
      </View>
      {mode === '3d' ? (
        <PlanIso
          plan={scene}
          levelId={levelId}
          selectedRoomId={roomId}
          onSelectRoom={selectRoom}
          editing={canEdit}
        />
      ) : (
        plan2d
      )}
    </View>
  );

  if (!canEdit) {
    return (
      <View style={styles.block}>
        <Banner tone="neutral" title={PLAN_EDIT.readOnly} />
        {view}
      </View>
    );
  }

  const nudges: { dir: Nudge; label: string }[] = [
    { dir: 'up', label: PLAN_EDIT.moveUp },
    { dir: 'down', label: PLAN_EDIT.moveDown },
    { dir: 'left', label: PLAN_EDIT.moveLeft },
    { dir: 'right', label: PLAN_EDIT.moveRight },
  ];

  return (
    <View style={styles.block}>
      {mode === '2d' ? (
        <Text variant="small" tone="secondary">
          {PLAN_EDIT.howTo}
        </Text>
      ) : null}
      {levels.length > 1 ? (
        <View style={styles.chips}>
          {levels.map((l) => (
            <FilterChip
              key={l.id}
              single
              label={l.name}
              selected={l.id === levelId}
              onPress={() => {
                setLevelPick(l.id);
                setRoomId(null);
                setWallId(null);
              }}
            />
          ))}
        </View>
      ) : null}
      {view}
      <View style={styles.group}>
        <Text variant="label">{PLAN_EDIT.step}</Text>
        <View style={styles.chips} accessibilityRole="radiogroup">
          {EDIT_STEPS[units].map((mm) => (
            <FilterChip
              key={mm}
              single
              label={t(mm)}
              selected={step === mm}
              onPress={() => setStep(mm)}
              testID={`plan-edit-step-${mm}`}
            />
          ))}
        </View>
      </View>

      {!room && !wall ? (
        <Text variant="body" tone="secondary" testID="plan-edit-none">
          {PLAN_EDIT.nothingSelected}
        </Text>
      ) : null}

      {room ? (
        <View style={styles.group} testID="plan-edit-room">
          <Text variant="title3" accessibilityRole="header">
            {PLAN_EDIT.roomSelected(room.name)}
          </Text>
          {may.room(room.id).geometry ? (
            <>
              <Text variant="label">{PLAN_EDIT.move}</Text>
              <View style={styles.row}>
                {nudges.map((n) => (
                  <Button
                    key={n.dir}
                    label={n.label}
                    variant="secondary"
                    size="md"
                    fullWidth={false}
                    accessibilityLabel={PLAN_EDIT.moveA11y(n.label, t(step))}
                    onPress={() => {
                      const d = nudgeDelta(n.dir, step);
                      run([moveRoomCommand(room.id, d.dx, d.dy)]);
                    }}
                    testID={`plan-edit-nudge-${n.dir}`}
                  />
                ))}
              </View>
              <Text variant="label">{PLAN_EDIT.sides}</Text>
              {roomSides(an, room.id).length === 0 ? (
                <Text variant="small" tone="secondary">
                  {PLAN_EDIT.notClosed}
                </Text>
              ) : (
                roomSides(an, room.id).map((s) => (
                  <View key={s.index} style={styles.side}>
                    <Text variant="body">
                      {PLAN_EDIT.sideLine(s.index, s.facing, t(s.length_mm))}
                    </Text>
                    <View style={styles.row}>
                      <Button
                        label={PLAN_EDIT.grow}
                        variant="secondary"
                        size="md"
                        fullWidth={false}
                        accessibilityLabel={PLAN_EDIT.growA11y(s.index, t(step))}
                        onPress={() => run([roomEdgeCommand(room.id, s.wall_id, step)])}
                        testID={`plan-edit-grow-${s.index}`}
                      />
                      <Button
                        label={PLAN_EDIT.shrink}
                        variant="secondary"
                        size="md"
                        fullWidth={false}
                        accessibilityLabel={PLAN_EDIT.shrinkA11y(s.index, t(step))}
                        onPress={() => run([roomEdgeCommand(room.id, s.wall_id, -step)])}
                        testID={`plan-edit-shrink-${s.index}`}
                      />
                      <Button
                        label={PLAN_EDIT.selectWall}
                        variant="tertiary"
                        size="md"
                        fullWidth={false}
                        onPress={() => {
                          setWallId(s.wall_id);
                          setRoomId(null);
                        }}
                        testID={`plan-edit-select-wall-${s.index}`}
                      />
                    </View>
                  </View>
                ))
              )}
              {roomSides(an, room.id).length > 0 ? (
                <View style={styles.side}>
                  <Text variant="body">{PLAN_EDIT.allSides}</Text>
                  <View style={styles.row}>
                    <Button
                      label={PLAN_EDIT.growAll}
                      variant="secondary"
                      size="md"
                      fullWidth={false}
                      onPress={() => run([offsetRoomCommand(room.id, step)])}
                      testID="plan-edit-grow-all"
                    />
                    <Button
                      label={PLAN_EDIT.shrinkAll}
                      variant="secondary"
                      size="md"
                      fullWidth={false}
                      onPress={() => run([offsetRoomCommand(room.id, -step)])}
                      testID="plan-edit-shrink-all"
                    />
                  </View>
                </View>
              ) : null}
            </>
          ) : (
            <Text variant="small" tone="secondary" testID="plan-edit-room-locked">
              {PLAN_EDIT.roomLocked}
            </Text>
          )}
          {may.room(room.id).finishes ? (
            <Button
              label={PLAN_EDIT.finishes}
              variant="secondary"
              onPress={() => setFinishes(true)}
              testID="plan-edit-finishes"
            />
          ) : (
            <Text variant="small" tone="secondary">
              {PLAN_EDIT.finishesLocked}
            </Text>
          )}
          {furnitureOn ? (
            <View style={styles.group} testID="plan-edit-furniture">
              <Text variant="label" accessibilityRole="header">
                {PLAN_EDIT.furnitureHeading}
              </Text>
              {piecesInRoom(scene, room.id).length === 0 ? (
                <Text variant="small" tone="secondary">
                  {PLAN_EDIT.noPieces}
                </Text>
              ) : (
                piecesInRoom(scene, room.id).map((f) => (
                  <View
                    key={f.id}
                    style={[styles.piece, f.id === pieceId && styles.pieceOn]}
                    testID={`plan-edit-piece-${f.id}`}
                  >
                    <View style={styles.pieceText}>
                      <Text variant="body">{f.item.label}</Text>
                      <Text variant="caption" tone="secondary">
                        {`${pieceBadge(f)}, ${PLAN_EDIT.pieceSize(t(f.size.width_mm), t(f.size.depth_mm))}`}
                      </Text>
                    </View>
                    {canReplace(scene, f) ? (
                      <Button
                        label={PLAN_EDIT.replace}
                        accessibilityLabel={PLAN_EDIT.replaceA11y(f.item.label)}
                        variant="secondary"
                        size="md"
                        fullWidth={false}
                        onPress={() => {
                          setPieceId(f.id);
                          setReplacing(f.id);
                        }}
                        testID={`plan-edit-replace-${f.id}`}
                      />
                    ) : (
                      <Text variant="caption" tone="secondary">
                        {PLAN_EDIT.pieceLocked}
                      </Text>
                    )}
                  </View>
                ))
              )}
            </View>
          ) : null}
        </View>
      ) : null}

      {wall ? (
        <View style={styles.group} testID="plan-edit-wall">
          <Text variant="title3" accessibilityRole="header">
            {PLAN_EDIT.wallSelected(t(wall.length_mm))}
          </Text>
          {may.wall(wall.wall.id) ? (
            <View style={styles.row}>
              {(
                [
                  { label: PLAN_EDIT.wallOut, along: step, key: 'out' },
                  { label: PLAN_EDIT.wallIn, along: -step, key: 'in' },
                ] as const
              ).map((b) => (
                <Button
                  key={b.key}
                  label={b.label}
                  variant="secondary"
                  size="md"
                  fullWidth={false}
                  accessibilityLabel={PLAN_EDIT.wallA11y(b.label, t(step))}
                  onPress={() => {
                    const c = moveWallCommand(an, wall.wall.id, b.along, step);
                    if (c) run([c]);
                  }}
                  testID={`plan-edit-wall-${b.key}`}
                />
              ))}
            </View>
          ) : (
            <Text variant="small" tone="secondary" testID="plan-edit-wall-locked">
              {PLAN_EDIT.wallLocked}
            </Text>
          )}
        </View>
      ) : null}

      {finishes && room ? (
        <FinishesSheet
          scene={scene}
          room={room}
          levelId={levelId}
          onClose={() => setFinishes(false)}
          onApply={(cmds) => {
            setFinishes(false);
            if (run(cmds)) onNotice({ tone: 'neutral', text: PLAN_EDIT.finishApplied });
          }}
        />
      ) : null}
      {furnitureOn && replacingPiece && room ? (
        <ReplaceSheet
          scene={scene}
          piece={replacingPiece}
          roomId={room.id}
          roomName={room.name}
          units={units}
          catalogueOn={catalogueOn}
          onClose={() => setReplacing(null)}
          onApply={(cmds, label) => {
            setReplacing(null);
            if (run(cmds)) onNotice({ tone: 'neutral', text: PLAN_EDIT.replaced(label) });
          }}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  block: { gap: space[16] },
  group: { gap: space[8] },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8] },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8] },
  side: { gap: space[4] },
  footer: { gap: space[8] },
  piece: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[8],
    minHeight: size.target,
    paddingVertical: space[8],
    paddingHorizontal: space[8],
    borderBottomWidth: size.hairline,
    borderBottomColor: color.borderSubtle,
  },
  pieceOn: {
    backgroundColor: color.surfaceSelected,
    borderLeftWidth: size.indicator,
    borderLeftColor: color.actionPrimary,
  },
  pieceText: { flex: 1, gap: space[4] },
});

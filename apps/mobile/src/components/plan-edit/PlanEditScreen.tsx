import type { Lock, PlanScene } from '@tatva/contracts';
import {
  analysePlan,
  isLayerLocked,
  isUnscaled,
  pieceRoom,
  roomCorners,
  roomSides,
  type PlanCommand,
} from '@tatva/design';
import * as Haptics from 'expo-haptics';
import { router, useFocusEffect, useNavigation } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Button } from '@/components/Button';
import { FilterChip } from '@/components/Display';
import { Dialog } from '@/components/Overlays';
import { PushedScreen } from '@/components/PushedScreen';
import { Banner, Skeleton, useOffline } from '@/components/States';
import { Text } from '@/components/Text';
import { useBellAction } from '@/components/notifications/useBellAction';
import { ShareSheet } from '@/components/projects/ProjectRooms';
import { PlanIso } from '@/components/plans/PlanIso';
import { PlanView2D } from '@/components/plans/PlanView2D';
import { ApiError, NetworkError } from '@/lib/api';
import { formatDay, formatTime } from '@/lib/dates';
import { useLoad } from '@/lib/design';
import { useKeyboardOpen } from '@/lib/use-keyboard-open';
import { featureOn, useFeatures } from '@/lib/features';
import {
  canRedo,
  canUndo,
  defaultStep,
  EDIT_STEPS,
  editability,
  moveRoomCommand,
  moveWallCommand,
  nudgeDelta,
  offsetRoomCommand,
  redoSession,
  replaySteps,
  roomEdgeCommand,
  runStep,
  sameAsSaved,
  startSession,
  stepText,
  undoSession,
  type EditSession,
  type Nudge,
} from '@/lib/plan-edit';
import {
  canReplace,
  furnishCommands,
  pieceBadge,
  pieceById,
  piecesInRoom,
} from '@/lib/plan-furniture';
import { planRoomsApi, planShareUrl } from '@/lib/plan-rooms';
import { sizeLines } from '@/lib/plan-label';
import { planUnits, roomRows } from '@/lib/plan-view-model';
import { PLAN_APP } from '../plans/copy';
import { plansApi, PlanTooNewError, rememberPlan } from '@/lib/plans';
import { color, size, space } from '@/theme';
import { PLAN_3D, PLAN_EDIT, PLAN_SCALE } from './copy';
import { AddPieceSheet } from './AddPieceSheet';
import { FinishesSheet } from './FinishesSheet';
import { PieceSheet } from './PieceSheet';
import { PlanProjectStrip } from './PlanProjectStrip';
import { ReplaceSheet } from './ReplaceSheet';
import { ScalePanel, ScaleSetRow, toggleCorner, type CornerPick } from './ScalePanel';

/** 064: the line above the buttons: what is chosen on the plan, and its size where known. */
interface Chosen {
  hint: string;
  size: string | null;
}
const NOTHING_CHOSEN: Chosen = { hint: PLAN_EDIT.pickHint, size: null };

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

/** How long a notice that asks for nothing stays up. */
const NOTICE_MS = 6000;

type Notice = { tone: 'neutral' | 'danger'; text: string; lines?: string[] };

/**
 * Design parity P4.1 (066, 068 entry): edit a plan on the phone. `GET /plans/:id` and
 * `GET /plans/:id/locks` to open; every change is a `PlanCommand` run through the shared design
 * history (`lib/plan-edit.ts`); Save writes one new version with `PUT /plans/:id` and the
 * version it started from (`planRoomsApi.save`), owner and editor only, online only. A version
 * conflict (AHS-P08.3, D-AHS-18) fetches the newest version, redoes the logged steps on it through
 * `runDesign`, lists the ones the engine refused and waits for the person to Save again.
 */
export function PlanEditScreen({
  id,
  room,
}: {
  id: string;
  /** 009: opened from a room's sheet, so that room is picked already. */
  room?: string;
}) {
  const offline = useOffline();
  // While a length is typed the bar's buttons would cover it (PS-02 on a phone); they return after.
  const typing = useKeyboardOpen();
  const plan = useLoad(() => plansApi.get(id), `plan-edit:${id}`);
  // A failed locks read stops the editor (with a retry): without the locks it could offer handles
  // on a room the plan keeps.
  const locks = useLoad(
    () => planRoomsApi.locks(id).then((l) => l.items.map((i) => i.lock)),
    `plan-edit-locks:${id}`,
  );
  const [edits, setEdits] = useState<{ key: string; session: EditSession } | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirm, setConfirm] = useState<'discard' | 'leave' | null>(null);
  const [chosen, setChosen] = useState<Chosen>(NOTHING_CHOSEN);
  const [sharing, setSharing] = useState(false);
  const bell = useBellAction();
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
      ? edits.session.history.past.length
      : 0;
  // Good news steps aside on its own: beside Save it would cover a third of the plan.
  useEffect(() => {
    if (!notice || notice.tone !== 'neutral' || notice.lines?.length) return;
    const timer = setTimeout(() => setNotice(null), NOTICE_MS);
    return () => clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    unsavedRef.current = changesNow;
  });

  // Back from a Tatva AI change that was accepted (a new version): read the plan again, unless
  // there is unsaved work here, which Save already knows how to carry over.
  const { reload } = plan;
  const focused = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (focused.current && unsavedRef.current === 0) reload();
      focused.current = true;
    }, [reload]),
  );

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
  const session = edits?.key === key ? edits.session : startSession(detail.scene, locks.data);
  const history = session.history;
  const changes = history.past.length;

  /**
   * 409 `DESIGN_VERSION_CONFLICT` (D-AHS-18): someone saved a newer version. Nothing is sent
   * again here. If this phone's own last Save went unanswered and the newest version is exactly
   * the next one with the same content, that save went through ("Saved as vN"). Otherwise the
   * logged steps are redone on the newest version and the refused ones are listed; the person
   * saves again by hand.
   */
  const onConflict = async () => {
    let newest;
    try {
      newest = await plansApi.get(detail.id);
    } catch {
      // The newest version could not be read: keep the edits and let Save try again.
      setNotice({ tone: 'danger', text: PLAN_EDIT.failed });
      return;
    }
    let keptLocks = locks.data ?? [];
    try {
      keptLocks = (await planRoomsApi.locks(detail.id)).items.map((i) => i.lock);
    } catch {
      // The locks we already hold stand in; the server checks the kept locks again on Save.
    }
    rememberPlan(newest);
    plan.setData(newest);
    locks.setData(keptLocks);
    if (
      session.unsure &&
      newest.current_version === detail.current_version + 1 &&
      sameAsSaved(history.present.plan, newest.scene, newest.current_version)
    ) {
      setEdits(null);
      setNotice({ tone: 'neutral', text: PLAN_EDIT.savedAs(newest.current_version) });
      return;
    }
    const again = replaySteps(newest.scene, keptLocks, session.done);
    setEdits({ key: `${newest.id}:${newest.current_version}`, session: again.session });
    const lines = again.refused.map((r) => PLAN_EDIT.refusedLine(r.label, r.message));
    const kept = again.session.done.length > 0 || session.done.length === 0;
    setNotice({
      tone: 'neutral',
      text: [
        kept ? PLAN_EDIT.conflictReplayed : PLAN_EDIT.conflictNothingKept,
        ...(session.unsure ? [PLAN_EDIT.maybeSaved] : []),
        ...(lines.length ? [PLAN_EDIT.refusedHeading(lines.length)] : []),
      ].join(' '),
      lines,
    });
  };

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
      if (e instanceof ApiError && e.code === 'DESIGN_VERSION_CONFLICT') {
        await onConflict();
      } else {
        // No answer (offline, timed out) or a server fault: the save may have gone through.
        const unanswered = !(e instanceof ApiError) || e.status >= 500;
        if (unanswered) setEdits({ key, session: { ...session, unsure: true } });
        setNotice({
          tone: 'danger',
          text: e instanceof NetworkError ? PLAN_EDIT.offline : editSaveProblem(e),
        });
      }
    } finally {
      setSaving(false);
    }
  };

  const leave = () => router.back();
  const canEdit = detail.my_role === 'owner' || detail.my_role === 'editor';
  const canShare = detail.my_role === 'owner' && planShareUrl('x') !== null;

  return (
    <PushedScreen
      title={PLAN_EDIT.title}
      subtitle={PLAN_EDIT.planLine(detail.title, detail.current_version)}
      onBack={leave}
      actions={[
        ...(canShare
          ? [{ icon: 'share' as const, label: PLAN_EDIT.share, onPress: () => setSharing(true) }]
          : []),
        bell,
      ]}
      footer={
        canEdit && (!typing || notice) ? (
          <View style={styles.footer}>
            {/* Beside Save, so it is seen however far the plan is scrolled. */}
            {notice ? <Banner tone={notice.tone} title={notice.text} /> : null}
            {typing ? null : (
              <>
                <View style={styles.status} testID="plan-edit-status">
                  <Text variant="caption" tone="secondary" style={styles.statusHint}>
                    {chosen.hint}
                  </Text>
                  {chosen.size ? (
                    <Text variant="label" style={styles.statusSize}>
                      {chosen.size}
                    </Text>
                  ) : null}
                  {/* Discard sits with the line it undoes: beside Undo and Redo it took a row of its own. */}
                  <View style={styles.statusSaved}>
                    {changes > 0 ? (
                      <>
                        <Text
                          variant="caption"
                          tone="secondary"
                          style={styles.statusHint}
                          testID="plan-edit-unsaved"
                        >
                          {PLAN_EDIT.unsaved(changes)}
                        </Text>
                        <Button
                          label={PLAN_EDIT.discardShort}
                          accessibilityLabel={PLAN_EDIT.discard}
                          variant="tertiary"
                          size="md"
                          fullWidth={false}
                          disabled={saving}
                          onPress={() => setConfirm('discard')}
                          testID="plan-edit-discard"
                        />
                      </>
                    ) : (
                      <Text
                        variant="caption"
                        tone="tertiary"
                        style={styles.statusHint}
                        testID="plan-edit-saved"
                      >
                        {PLAN_EDIT.savedAt(
                          `${formatDay(detail.updated_at)}, ${formatTime(detail.updated_at)}`,
                        )}
                      </Text>
                    )}
                  </View>
                </View>
                <View style={styles.row}>
                  <Button
                    label={PLAN_EDIT.undo}
                    icon="undo"
                    variant="secondary"
                    size="md"
                    fullWidth={false}
                    disabled={!canUndo(history) || saving}
                    onPress={() => setEdits({ key, session: undoSession(session) })}
                    testID="plan-edit-undo"
                  />
                  <Button
                    label={PLAN_EDIT.redo}
                    icon="redo"
                    variant="secondary"
                    size="md"
                    fullWidth={false}
                    disabled={!canRedo(history) || saving}
                    onPress={() => setEdits({ key, session: redoSession(session) })}
                    testID="plan-edit-redo"
                  />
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
              </>
            )}
          </View>
        ) : undefined
      }
    >
      {detail.project_id ? <PlanProjectStrip projectId={detail.project_id} /> : null}
      {notice?.lines?.length ? (
        <View style={styles.group}>
          {notice.lines.map((line) => (
            <Text key={line} variant="small" tone="secondary" testID="plan-edit-refused">
              {line}
            </Text>
          ))}
        </View>
      ) : null}
      <EditBody
        startRoom={room}
        scene={history.present.plan}
        session={session}
        locks={locks.data}
        canEdit={canEdit}
        saved={{ planId: detail.id, version: detail.current_version, unsaved: changes > 0 }}
        onSession={(next) => setEdits({ key, session: next })}
        onNotice={setNotice}
        onChosen={setChosen}
      />
      {sharing ? (
        <ShareSheet
          plan={detail}
          note={changes > 0 ? PLAN_EDIT.shareUnsaved : undefined}
          onClose={() => setSharing(false)}
        />
      ) : null}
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
  startRoom,
  scene,
  session,
  locks,
  canEdit,
  saved,
  onSession,
  onNotice,
  onChosen,
}: {
  startRoom?: string;
  scene: PlanScene;
  session: EditSession;
  locks: readonly Lock[];
  canEdit: boolean;
  saved: { planId: string; version: number; unsaved: boolean };
  onSession: (s: EditSession) => void;
  onNotice: (n: Notice | null) => void;
  /** 064: what is chosen and its size, for the line above the buttons. */
  onChosen: (c: Chosen) => void;
}) {
  const units = planUnits(scene);
  const levels = useMemo(() => [...scene.levels].sort((a, b) => a.order - b.order), [scene]);
  // A room taken off the plan since the sheet was read picks nothing.
  const [first] = useState(() => scene.rooms.find((r) => r.id === startRoom) ?? null);
  const [levelPick, setLevelPick] = useState(first?.level_id ?? levels[0]!.id);
  const levelId = levels.some((l) => l.id === levelPick) ? levelPick : levels[0]!.id;
  const [roomId, setRoomId] = useState<string | null>(first?.id ?? null);
  const [wallId, setWallId] = useState<string | null>(null);
  const [step, setStep] = useState(() => defaultStep(units));
  const [finishes, setFinishes] = useState(false);
  const [adding, setAdding] = useState(false);
  // Design parity P2.13 (066): furniture, behind `plan_app_furniture` (off everywhere, seed 145);
  // real products in Replace also need the catalogue (`catalogue`, `features.plan_catalogue`).
  const features = useFeatures();
  const furnitureOn = featureOn(features, 'plan_app_furniture');
  const catalogueOn = featureOn(features, 'catalogue');
  const [pieceId, setPieceId] = useState<string | null>(null);
  /** Goes up when a piece is chosen from the list below the plan: its sheet is then scrolled to. */
  const [fromList, setFromList] = useState(0);
  const [replacing, setReplacing] = useState<string | null>(null);
  // Design parity P4.2 (065): the same plan, history and selection seen in 3D. The 3D view only
  // picks the room; every change still goes through `run` and the one Save.
  const [mode, setMode] = useState<'2d' | '3d'>('2d');
  const scaleGate = featureOn(features, 'mvx_plan_scale_gate');
  // PS-02 (FR-3): the two corners a measured length runs between; null while none is asked for.
  const [cornerPick, setCornerPick] = useState<CornerPick | null>(null);
  const rows = useMemo(() => roomRows(scene, units, [], { scaleGate }), [scene, units, scaleGate]);
  const levelRows = rows.filter((r) => r.level_id === levelId);
  const an = useMemo(() => analysePlan(scene, levelId), [scene, levelId]);
  const may = useMemo(() => editability(scene, locks), [scene, locks]);
  const room = roomId ? (scene.rooms.find((r) => r.id === roomId) ?? null) : null;
  const chosen = room ? rows.find((r) => r.id === room.id) : undefined;
  const wall = wallId ? (an.walls.get(wallId) ?? null) : null;
  const t = (mm: number) => stepText(mm, units);
  // PS-02: a wall or side length names its basis; an unscaled plan shows no figure.
  const drawn = (mm: number) =>
    !scaleGate
      ? t(mm)
      : isUnscaled(scene, levelId)
        ? PLAN_APP.notScaled
        : `${t(mm)} centre to centre`;
  const wallWords = (mm: number) =>
    scaleGate && !isUnscaled(scene, levelId)
      ? `${PLAN_EDIT.wallSelected(t(mm))}, centre to centre`
      : PLAN_EDIT.wallSelected(drawn(mm));
  const hint = room
    ? PLAN_EDIT.roomSelected(room.name)
    : wall
      ? PLAN_EDIT.wallChosen
      : PLAN_EDIT.pickHint;
  const hintSize = room
    ? (sizeLines(chosen?.size ?? null, chosen?.estimated ?? false)[0]?.[0] ?? null)
    : wall
      ? drawn(wall.length_mm)
      : null;
  useEffect(() => onChosen({ hint, size: hintSize }), [onChosen, hint, hintSize]);

  /** One undo step through the shared design history; the engine's refusal is shown as is. */
  const run = (cmds: PlanCommand[], label: string, done?: string): boolean => {
    const res = runStep(session, cmds, label);
    if (!res.ok) {
      onNotice({ tone: 'danger', text: res.message });
      return false;
    }
    onNotice(done ? { tone: 'neutral', text: done } : null);
    onSession(res.session);
    return true;
  };
  /** The words of one step, for the list of refused changes after a conflict. */
  const named = (c: PlanCommand): string => {
    if ('id' in c && 'dx_mm' in c) {
      const r = scene.rooms.find((x) => x.id === c.id);
      if (r) return PLAN_EDIT.labelMove(r.name);
    }
    if (c.type === 'move_room_edge' || c.type === 'offset_room') {
      const r = scene.rooms.find((x) => x.id === c.id);
      if (r) return PLAN_EDIT.labelChange(r.name);
    }
    return c.type === 'move_wall' ? PLAN_EDIT.labelWall : PLAN_EDIT.labelAChange;
  };
  /** A refused piece edit says why in words and buzzes once (never the buzz alone). */
  const runPiece = (cmds: PlanCommand[], label: string, done?: string): boolean => {
    const ok = run(cmds, label, done);
    if (!ok) {
      try {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(
          () => undefined,
        );
      } catch {
        // No haptic engine: the words above already say it.
      }
    }
    return ok;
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
    setFromList(0);
  };
  const editFromList = (id: string) => {
    setPieceId(id);
    setFromList((n) => n + 1);
  };
  const furnish = () => {
    if (!room) return;
    const { commands, placed, note } = furnishCommands(scene, room.id, units);
    if (!commands.length)
      return onNotice({ tone: 'neutral', text: note ?? PLAN_EDIT.furnishNothing });
    const said = [PLAN_EDIT.furnished(placed), note].filter(Boolean).join(' ');
    run(commands, `${PLAN_EDIT.furnish}: ${room.name}`, said);
  };
  // While corners are picked the plan is for that: a tap chooses a room or a corner, and nothing can
  // be let go, moved or opened by a finger that lands beside one.
  const picking = cornerPick !== null && scaleGate && isUnscaled(scene, levelId);
  const picked = picking && cornerPick.roomId === roomId ? cornerPick.corners : [];
  const cornerPins =
    picking && roomId
      ? {
          pins: roomCorners(scene, levelId, roomId).map((c, i) => ({
            id: String(i),
            label: String(i + 1),
            at: c.at,
            resolved: false,
            accessibilityLabel: PLAN_SCALE.corner(i + 1, c.down, c.across),
          })),
          selectedId: null,
          selectedIds: picked.map(String),
          onSelect: (id: string) =>
            setCornerPick({ roomId, corners: toggleCorner(picked, Number(id)) }),
        }
      : undefined;
  const piece = pieceId ? pieceById(scene, pieceId) : undefined;
  const replacingPiece = replacing ? scene.furniture.find((x) => x.id === replacing) : undefined;
  const plan2d = (
    <PlanView2D
      plan={scene}
      levelId={levelId}
      rows={levelRows}
      selectedRoomId={roomId}
      onSelectRoom={(id) => {
        if (id || !picking) selectRoom(id);
      }}
      pins={cornerPins}
      furniture={
        furnitureOn
          ? { selectedId: pieceId, onSelect: picking ? undefined : selectPiece }
          : undefined
      }
      edit={
        canEdit
          ? {
              selectedWallId: wallId,
              onSelectWall: (id) => {
                if (picking) return;
                setWallId(id);
                setRoomId(null);
              },
              // A chosen piece has the plan to itself: the room's handles would sit on top of it.
              canEditRoom: (id) => !picking && !pieceId && may.room(id).geometry,
              canEditWall: (id) => may.wall(id),
              stepMm: step,
              units,
              onCommand: (c) => {
                run([c], named(c));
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
      {scaleGate && isUnscaled(scene, levelId) ? (
        <Text variant="label" testID="plan-scale-below">
          {PLAN_SCALE.below}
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
                setCornerPick(null);
                setRoomId(null);
                setWallId(null);
              }}
            />
          ))}
        </View>
      ) : null}
      {view}
      {/* PS-02: beside the plan, so the wall is tapped while the panel says what to do. */}
      {scaleGate && isUnscaled(scene, levelId) ? (
        <ScalePanel
          key={levelId}
          scene={scene}
          levelId={levelId}
          wallId={wallId}
          roomId={roomId}
          pick={cornerPick}
          onPick={setCornerPick}
          units={units}
          onSet={(factor) => {
            const done = run(
              [{ type: 'calibrate_underlay', factor, level_id: levelId }],
              PLAN_SCALE.step,
              PLAN_SCALE.done,
            );
            if (done) setCornerPick(null);
          }}
        />
      ) : scaleGate && scene.levels.find((l) => l.id === levelId)?.underlay ? (
        // A plan with no picture was drawn to size: there is no scale to speak of.
        <ScaleSetRow />
      ) : null}
      {/* 064: every room by name too, so a small one never needs a precise tap on the plan. */}
      {levelRows.length ? (
        <View style={styles.group}>
          <Text variant="label" accessibilityRole="header">
            {PLAN_EDIT.chooseRoom}
          </Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            // To the edge of the screen, so a cut room says there are more.
            style={styles.bleed}
            contentContainerStyle={styles.rooms}
            accessibilityRole="radiogroup"
            accessibilityLabel={PLAN_EDIT.chooseRoom}
          >
            {levelRows.map((r) => (
              <FilterChip
                key={r.id}
                single
                label={r.name}
                selected={r.id === roomId}
                onPress={() => selectRoom(r.id)}
                testID={`plan-edit-pick-${r.id}`}
              />
            ))}
          </ScrollView>
          {room ? (
            <View
              style={styles.chosen}
              accessible
              accessibilityRole="header"
              accessibilityLabel={[
                PLAN_EDIT.roomSelected(room.name),
                chosen?.size?.replace(' x ', ' by '),
                chosen?.size && chosen.estimated ? PLAN_EDIT.sizeIsEstimate : null,
              ]
                .filter(Boolean)
                .join(', ')}
              testID="plan-edit-chosen"
            >
              <View style={styles.pieceText}>
                <Text variant="caption" tone="secondary">
                  {PLAN_EDIT.selectedRoom}
                </Text>
                <Text variant="title3">{room.name}</Text>
              </View>
              <View style={styles.chosenSize}>
                {sizeLines(chosen?.size ?? null, chosen?.estimated ?? false)[1]?.map((l) => (
                  <Text key={l} variant="body" tone="secondary">
                    {l}
                  </Text>
                ))}
              </View>
            </View>
          ) : null}
        </View>
      ) : null}
      {furnitureOn && piece ? (
        <PieceSheet
          key={`${piece.id}:${fromList}`}
          reveal={fromList > 0}
          scene={scene}
          piece={piece}
          units={units}
          layerLocked={isLayerLocked(scene, 'furniture')}
          saved={saved}
          onRun={runPiece}
          onClose={() => setPieceId(null)}
          onReplace={canReplace(scene, piece) ? () => setReplacing(piece.id) : undefined}
        />
      ) : null}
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
                    <Button
                      label={PLAN_EDIT.editPiece}
                      accessibilityLabel={PLAN_EDIT.editPieceA11y(f.item.label)}
                      variant="tertiary"
                      size="md"
                      fullWidth={false}
                      onPress={() => editFromList(f.id)}
                      testID={`plan-edit-piece-edit-${f.id}`}
                    />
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
              {canEdit && !isLayerLocked(scene, 'furniture') ? (
                <View style={styles.row}>
                  <Button
                    label={PLAN_EDIT.furnish}
                    variant="secondary"
                    size="md"
                    fullWidth={false}
                    onPress={furnish}
                    testID="plan-edit-furnish"
                  />
                  <Button
                    label={PLAN_EDIT.addPiece}
                    variant="secondary"
                    size="md"
                    icon="add"
                    fullWidth={false}
                    onPress={() => setAdding(true)}
                    testID="plan-edit-add-piece"
                  />
                </View>
              ) : null}
            </View>
          ) : null}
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
                      run([moveRoomCommand(room.id, d.dx, d.dy)], PLAN_EDIT.labelMove(room.name));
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
                      {PLAN_EDIT.sideLine(s.index, s.facing, drawn(s.length_mm))}
                    </Text>
                    <View style={styles.row}>
                      <Button
                        label={PLAN_EDIT.grow}
                        variant="secondary"
                        size="md"
                        fullWidth={false}
                        accessibilityLabel={PLAN_EDIT.growA11y(s.index, t(step))}
                        onPress={() =>
                          run(
                            [roomEdgeCommand(room.id, s.wall_id, step)],
                            PLAN_EDIT.labelChange(room.name),
                          )
                        }
                        testID={`plan-edit-grow-${s.index}`}
                      />
                      <Button
                        label={PLAN_EDIT.shrink}
                        variant="secondary"
                        size="md"
                        fullWidth={false}
                        accessibilityLabel={PLAN_EDIT.shrinkA11y(s.index, t(step))}
                        onPress={() =>
                          run(
                            [roomEdgeCommand(room.id, s.wall_id, -step)],
                            PLAN_EDIT.labelChange(room.name),
                          )
                        }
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
                      onPress={() =>
                        run([offsetRoomCommand(room.id, step)], PLAN_EDIT.labelChange(room.name))
                      }
                      testID="plan-edit-grow-all"
                    />
                    <Button
                      label={PLAN_EDIT.shrinkAll}
                      variant="secondary"
                      size="md"
                      fullWidth={false}
                      onPress={() =>
                        run([offsetRoomCommand(room.id, -step)], PLAN_EDIT.labelChange(room.name))
                      }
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
        </View>
      ) : null}

      {wall ? (
        <View style={styles.group} testID="plan-edit-wall">
          <Text variant="title3" accessibilityRole="header">
            {wallWords(wall.length_mm)}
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
                    if (c) run([c], PLAN_EDIT.labelWall);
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
            if (run(cmds, PLAN_EDIT.finishesTitle(room.name)))
              onNotice({ tone: 'neutral', text: PLAN_EDIT.finishApplied });
          }}
        />
      ) : null}
      {furnitureOn && adding && room ? (
        <AddPieceSheet
          scene={scene}
          roomId={room.id}
          units={units}
          onClose={() => setAdding(false)}
          onAdd={(cmd, id, label) => {
            setAdding(false);
            if (run([cmd], PLAN_EDIT.labelAdd(label), PLAN_EDIT.pieceAdded(label)))
              editFromList(id);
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
            if (run(cmds, PLAN_EDIT.replaceTitle(replacingPiece.item.label)))
              onNotice({ tone: 'neutral', text: PLAN_EDIT.replaced(label) });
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
  bleed: { marginHorizontal: -size.gutter },
  rooms: { flexDirection: 'row', gap: space[8], paddingHorizontal: size.gutter },
  chosen: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[12],
    padding: space[16],
    backgroundColor: color.surfaceCard,
    borderWidth: size.hairline,
    borderColor: color.borderSubtle,
    borderLeftWidth: size.indicator,
    borderLeftColor: color.actionPrimary,
  },
  chosenSize: { alignItems: 'flex-end' },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8] },
  side: { gap: space[4] },
  footer: { gap: space[8] },
  // Wraps at large text rather than squeezing three parts into one line.
  status: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space[8] },
  statusHint: { flexGrow: 1, flexShrink: 1 },
  // Without this the row never wraps: the layout engine (Yoga) starts a row's only grow-and-shrink
  // child at width 0, so at 200 percent text "Kitchen selected" broke over seven lines beside the size.
  statusSize: { flexShrink: 1 },
  statusSaved: { width: '100%', flexDirection: 'row', alignItems: 'center', gap: space[8] },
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

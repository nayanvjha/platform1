import type { HomeProjectPlan, PlanDetail, RoomType } from '@tatva/contracts';
import { ROOM_LABEL } from '@tatva/core';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useRef, useState } from 'react';
import { KeyboardAvoidingView, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Icon } from '@tatva/icons/native';
import { ApiError } from '@/lib/api';
import { formatDay } from '@/lib/dates';
import { useLoad } from '@/lib/design';
import { featureOn, useFeatures } from '@/lib/features';
import { addRoomToScene, currentPlanId, planRoomsApi, planShareUrl } from '@/lib/plan-rooms';
import { planUnits, roomRows, type RoomRow } from '@/lib/plan-view-model';
import {
  plansApi,
  PlanTooNewError,
  rememberedPlan,
  rememberPlan,
  usePhonePlanEdit,
} from '@/lib/plans';
import { planOnPhoneOn } from '@/lib/plan-create';
import { shareLink } from '@/lib/share';
import { photoUri, siteCaptureApi } from '@/lib/site-capture';
import { color, size, space } from '@/theme';
import { AppBar } from '../AppBar';
import { Button } from '../Button';
import { useSiteCaptureOn } from '../capture/SiteCaptureGate';
import { FilterChip, ListRow } from '../Display';
import { BottomSheet } from '../Overlays';
import { Banner, Skeleton, useOffline } from '../States';
import { Text } from '../Text';
import { TextField } from '../TextField';
import { TurnModal } from '../TurnModal';
import { PLAN_EDIT } from '../plan-edit/copy';
import { SHELL } from '../nav/shell-copy';
import { NEW_PLAN } from '../plans/copy';
import { RowThumb } from './ProjectThumb';
import { RoomFacts } from './RoomFacts';
import { ROOMS } from './rooms-copy';
import { useLocale } from '@/lib/i18n';
import { roomDesignHref } from '@/lib/project-routes';

const enc = encodeURIComponent;
const ROOM_TYPES = Object.keys(ROOM_LABEL) as RoomType[];

/** Why the plan could not be shown, in the words the person reads. */
function loadProblem(err: unknown, offline: boolean): string {
  if (err instanceof PlanTooNewError) return ROOMS.tooNew;
  if (err instanceof ApiError && err.status === 404) return ROOMS.notAvailable;
  return offline ? ROOMS.offlineNoCache : ROOMS.loadFailed;
}

/** A refused save, in words. */
function saveProblem(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.code === 'DESIGN_VERSION_CONFLICT') return ROOMS.conflict;
    if (err.code === 'PLAN_LOCKED') return ROOMS.locked;
    if (err.code === 'DESIGN_LIMIT_REACHED') return ROOMS.limit;
    if (err.code === 'PROJECT_ARCHIVED') return ROOMS.archived;
  }
  return ROOMS.failed;
}

/** "View only. Shared by Ananya" (014, 111): the same line on a shared project and on its rooms. */
export function ViewOnlyStrip({
  ownerName,
  testID,
}: {
  ownerName?: string | null;
  testID: string;
}) {
  return (
    <View style={styles.viewOnly} testID={testID} accessible>
      <Icon name="show" size={size.iconSm} color={color.textSecondary} />
      <Text variant="body" style={styles.headingText}>
        <Text variant="label">{ROOMS.viewOnly}</Text>{' '}
        {ownerName ? ROOMS.sharedBy(ownerName) : ROOMS.sharedByOwner}
      </Text>
    </View>
  );
}

/**
 * Design parity P2.9: the hub's Rooms view (004), with "Add a room" (005), a room's sheet with its
 * size and the lines counted for it (008 to 010), and the plan's view-only link and banner (014).
 *
 * Every room is the current plan's (`GET /plans/:id`, the project's most recently updated plan,
 * as the Project Brain reads it); sizes are the plan viewer's own rows (`roomRows`, SD-29 units).
 * Adding a room runs the engine's guided `add_room` flow and saves a new version with
 * `PUT /plans/:id` (owner and editor only, online only). The view-only link is the plan's own
 * (`POST /plans/:id/shares`, owner only): plans are shared, not home projects (BF-140 / DS-059).
 */
export function ProjectRooms({
  projectId,
  uploadTo,
  projectName,
  plans,
  viewOnly,
  ownerName,
  plansFailed = false,
  onRetryPlans,
}: {
  /** Given to its owner only: a project with no plan then offers "Plan a new house" into it. */
  projectId?: string;
  /** PS-06 FR-1: given to whoever may edit, while the switch is on: "Upload a plan" into it. */
  uploadTo?: string;
  projectName: string;
  /** The project's plans (`GET /home-projects/:id`), null while they load. */
  plans: HomeProjectPlan[] | null;
  /** The caller can only view or comment on this project (hub role). */
  viewOnly: boolean;
  /** The project owner's first name, for "Shared by", when known. */
  ownerName: string | null;
  /** The project read failed, so its plans are not known. */
  plansFailed?: boolean;
  onRetryPlans?: () => void;
}) {
  useLocale(); // P3.1: re-render on a language change (Hindi, screens 114 to 119)
  const offline = useOffline();
  const features = useFeatures();
  const canCreate = planOnPhoneOn(features) && !!projectId && !viewOnly;
  const scaleGate = featureOn(features, 'mvx_plan_scale_gate');
  // P2.10: site capture, behind `plan_site_visit` (off until counsel reads the wording).
  const captureOn = useSiteCaptureOn();
  const planId = plans ? currentPlanId(plans) : null;
  // PS-06: sent by the server only while the upload switch is on.
  const planLabel = plans?.find((p) => p.id === planId)?.plan_label;
  const plan = useLoad(
    () =>
      planId
        ? plansApi.get(planId).then((p) => {
            rememberPlan(p);
            return p;
          })
        : Promise.resolve(null),
    `rooms-plan:${planId ?? 'none'}`,
  );
  const links = useLoad(
    () => (planId ? plansApi.roomLinks(planId).catch(() => null) : Promise.resolve(null)),
    `rooms-links:${planId ?? 'none'}`,
  );
  // 004, 014: the only photos that belong to a room are the ones taken on site, so a room shows its
  // newest one while site capture is on. Without any, the rows stay plain.
  const photos = useLoad(
    () =>
      planId && captureOn ? siteCaptureApi.list(planId).catch(() => null) : Promise.resolve(null),
    `rooms-photos:${captureOn ? (planId ?? 'none') : 'off'}`,
  );
  const covers = useMemo(() => {
    const found = new Map<string, string>();
    for (const r of photos.data?.rooms ?? []) {
      const uri = photoUri(r.cover);
      if (uri) found.set(r.room_id, uri);
    }
    return found.size ? found : null;
  }, [photos.data]);
  // P4.1: back from the plan editor (or anywhere), read the plan again, so a version saved there
  // is the one "Add room" builds on (never a stale `base_version`). The first focus is the load.
  const focused = useRef(false);
  const reloadPlan = plan.reload;
  const reloadPhotos = photos.reload;
  useFocusEffect(
    useCallback(() => {
      if (focused.current) {
        reloadPlan();
        reloadPhotos();
      }
      focused.current = true;
    }, [reloadPlan, reloadPhotos]),
  );
  const [adding, setAdding] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [roomId, setRoomId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: 'neutral' | 'danger'; text: string } | null>(null);

  const shown: PlanDetail | null =
    plan.data ?? (plan.error && planId ? rememberedPlan(planId) : null);
  const rows = useMemo(
    () =>
      shown
        ? roomRows(shown.scene, planUnits(shown.scene), links.data?.items ?? [], { scaleGate })
        : [],
    [shown, links.data, scaleGate],
  );
  // Read only from the hub role, or from a loaded plan's own role; never assumed while loading.
  const role = shown?.my_role ?? null;
  const readOnly = viewOnly || role === 'viewer' || role === 'commenter';
  const phoneEdit = usePhonePlanEdit();
  const canAdd = !readOnly && (role === 'owner' || role === 'editor') && rows.length > 0;
  const canShare = role === 'owner' && planShareUrl('x') !== null;
  const room = rows.find((r) => r.id === roomId) ?? null;

  const banner = readOnly ? <ViewOnlyStrip ownerName={ownerName} testID="rooms-view-only" /> : null;

  const upload = uploadTo ? (
    <ListRow
      title={SHELL.choices.uploadPlan.title}
      supporting={SHELL.choices.uploadPlan.body}
      icon="file-upload"
      onPress={() => router.push({ pathname: '/plans/upload', params: { project: uploadTo } })}
      testID="rooms-upload-plan"
    />
  ) : null;

  if (plans === null && plansFailed) {
    return (
      <View style={styles.root} testID="mode-body-rooms">
        {banner}
        <Banner tone="neutral" title={offline ? ROOMS.offlineNoCache : ROOMS.loadFailed} />
        {onRetryPlans ? (
          <Button label={ROOMS.tryAgain} variant="secondary" onPress={onRetryPlans} />
        ) : null}
      </View>
    );
  }
  if (plans === null || (planId && !shown && !plan.error)) {
    return (
      <View style={styles.root} testID="mode-body-rooms">
        {banner}
        <Skeleton preset="row" />
      </View>
    );
  }
  if (!planId) {
    return (
      <View style={styles.root} testID="mode-body-rooms">
        {banner}
        <Text variant="title2" accessibilityRole="header">
          {ROOMS.mode}
        </Text>
        <Text variant="body" tone="secondary" testID="rooms-no-plan">
          {ROOMS.noPlan}
        </Text>
        {canCreate && projectId ? (
          <Button
            label={NEW_PLAN.entry}
            icon="add"
            fullWidth={false}
            onPress={() => router.push(`/plans/new?project=${enc(projectId)}`)}
            testID="rooms-new-plan"
          />
        ) : (
          <Button
            label={ROOMS.openPlans}
            variant="secondary"
            fullWidth={false}
            onPress={() => router.push('/plans')}
          />
        )}
        {upload}
      </View>
    );
  }
  if (!shown) {
    const tooNew = plan.error instanceof PlanTooNewError;
    const gone = plan.error instanceof ApiError && plan.error.status === 404;
    return (
      <View style={styles.root} testID="mode-body-rooms">
        {banner}
        <Banner tone="neutral" title={loadProblem(plan.error, offline)} />
        {!tooNew && !gone ? (
          <Button label={ROOMS.tryAgain} variant="secondary" onPress={plan.reload} />
        ) : null}
      </View>
    );
  }

  return (
    <View style={styles.root} testID="mode-body-rooms">
      {banner}
      {plan.error && offline ? <Banner tone="neutral" title={ROOMS.offlineRemembered} /> : null}
      <View style={styles.heading}>
        <View style={styles.headingText}>
          <Text variant="title2" accessibilityRole="header" testID="rooms-title">
            {ROOMS.title(rows.length)}
          </Text>
          <Text variant="caption" tone="tertiary">
            {ROOMS.planLine(shown.title, shown.current_version)}
          </Text>
          {planLabel ? (
            <Text variant="caption" tone="tertiary" testID="rooms-plan-label">
              {planLabel}
            </Text>
          ) : null}
        </View>
        {canAdd ? (
          <Button
            label={ROOMS.add}
            icon="add"
            variant="tertiary"
            size="md"
            fullWidth={false}
            disabled={offline}
            reason={offline ? ROOMS.offline : undefined}
            onPress={() => {
              setNotice(null);
              setAdding(true);
            }}
            testID="rooms-add"
          />
        ) : null}
      </View>
      {notice ? <Banner tone={notice.tone} title={notice.text} /> : null}
      {rows.length === 0 ? (
        <Text variant="body" tone="secondary" testID="rooms-empty">
          {ROOMS.noRooms}
        </Text>
      ) : (
        <View testID="rooms-list">
          {rows.map((r) => (
            <ListRow
              key={r.id}
              leading={
                covers ? (
                  <RowThumb
                    uri={covers.get(r.id) ?? null}
                    icon="room-boundary"
                    testID="room-thumb"
                  />
                ) : undefined
              }
              title={r.name}
              supporting={[r.size ?? ROOMS.sizeUnknown, r.kind].join(', ')}
              accessibilityLabel={r.a11y}
              onPress={() => setRoomId(r.id)}
              testID={`rooms-row-${r.id}`}
            />
          ))}
        </View>
      )}
      {/* What else this plan opens, one to a line. Design parity P4.1 (066, 067): editing the plan
          (owner or editor) and its drawings. AHS-P08.2 (D-AHS-17): both only while
          `phone_plan_edit` is on. */}
      <View>
        {captureOn ? (
          <ListRow
            title={ROOMS.capture}
            icon="camera"
            onPress={() => router.push(`/plans/capture/${enc(shown.id)}` as never)}
            testID="rooms-capture"
          />
        ) : null}
        {phoneEdit && canAdd ? (
          <ListRow
            title={PLAN_EDIT.editPlan}
            icon="edit"
            onPress={() => router.push(`/plans/edit/${enc(shown.id)}`)}
            testID="rooms-edit-plan"
          />
        ) : null}
        {phoneEdit ? (
          <ListRow
            title={PLAN_EDIT.drawings}
            icon="drawing-set"
            onPress={() => router.push(`/plans/drawings/${enc(shown.id)}`)}
            testID="rooms-drawings"
          />
        ) : null}
        {canShare ? (
          <ListRow
            title={ROOMS.share}
            icon="share"
            disabled={offline}
            disabledReason={offline ? ROOMS.offline : undefined}
            onPress={() => setSharing(true)}
            testID="rooms-share"
          />
        ) : null}
        {upload}
      </View>

      {adding ? (
        <AddRoomSheet
          plan={shown}
          rows={rows}
          projectName={projectName}
          onClose={() => setAdding(false)}
          onSaved={(next, name) => {
            rememberPlan(next);
            plan.setData(next);
            setAdding(false);
            setNotice({ tone: 'neutral', text: ROOMS.added(name) });
          }}
          onConflict={() => {
            setAdding(false);
            setNotice({ tone: 'danger', text: ROOMS.conflict });
            plan.reload();
          }}
        />
      ) : null}
      {room ? (
        <RoomSheet
          plan={shown}
          room={room}
          projectName={projectName}
          onClose={() => setRoomId(null)}
        />
      ) : null}
      {sharing ? <ShareSheet plan={shown} onClose={() => setSharing(false)} /> : null}
    </View>
  );
}

/** 005: the room's name, kind, the room it goes beside and, optionally, its size. */
export function AddRoomSheet({
  plan,
  rows,
  projectName,
  onClose,
  onSaved,
  onConflict,
}: {
  plan: PlanDetail;
  rows: RoomRow[];
  projectName: string;
  onClose: () => void;
  onSaved: (next: PlanDetail, name: string) => void;
  onConflict: () => void;
}) {
  const offline = useOffline();
  const units = planUnits(plan.scene);
  const unitWord = units === 'metric' ? ROOMS.unitMm : ROOMS.unitFt;
  const [name, setName] = useState('');
  const [type, setType] = useState<RoomType>('bedroom');
  const [near, setNear] = useState<string>(rows[0]!.id);
  const [width, setWidth] = useState('');
  const [depth, setDepth] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const num = (t: string): number | null => {
    const clean = t.replace(/[\s,]/g, '');
    if (!clean) return null;
    const n = Number(clean);
    return Number.isFinite(n) && n > 0 ? n : NaN;
  };

  const save = async () => {
    setError(null);
    const w = num(width);
    const d = num(depth);
    if (Number.isNaN(w) || Number.isNaN(d)) return setError(ROOMS.sizeNumber);
    if ((w === null) !== (d === null)) return setError(ROOMS.sizeBoth);
    setBusy(true);
    try {
      const locks = await planRoomsApi
        .locks(plan.id)
        .then((l) => l.items.map((i) => i.lock))
        .catch(() => []);
      const result = addRoomToScene(
        plan.scene,
        { name, type, nearRoomId: near, width: w, depth: d, units },
        locks,
      );
      if (!result.ok) {
        setError(result.detail);
        return;
      }
      const next = await planRoomsApi.save(plan.id, {
        base_version: plan.current_version,
        scene: result.scene,
        kind: 'save',
      });
      const added = next.scene.rooms.find((r) => r.id === result.roomId);
      onSaved(next, added?.name ?? (name.trim() || ROOM_LABEL[type]));
    } catch (e) {
      if (e instanceof ApiError && e.code === 'DESIGN_VERSION_CONFLICT') return onConflict();
      setError(saveProblem(e));
    } finally {
      setBusy(false);
    }
  };

  const leave = () => !busy && onClose();
  // 005: a page of its own, the close on the left and Save on the right. The bar stays above the
  // keyboard, and why a save did not go is said right under it.
  return (
    <TurnModal visible animationType="slide" presentationStyle="fullScreen" onRequestClose={leave}>
      <SafeAreaView style={styles.page} testID="add-room-sheet">
        <AppBar
          variant="modal"
          strip={false}
          scrolled
          title={ROOMS.addTitle}
          subtitle={projectName}
          onClose={leave}
          closeLabel={ROOMS.closeUnsaved}
          action={{
            label: ROOMS.save,
            onPress: () => void save(),
            disabled: offline,
            loading: busy,
            testID: 'add-room-save',
          }}
        />
        {offline || error ? (
          <View style={styles.pageNote} accessibilityLiveRegion="polite">
            {offline ? <Banner tone="neutral" icon="offline" title={ROOMS.offline} /> : null}
            {error ? <Banner tone="danger" title={error} /> : null}
          </View>
        ) : null}
        <KeyboardAvoidingView style={styles.flex} behavior="padding">
          <ScrollView contentContainerStyle={styles.pageBody} keyboardShouldPersistTaps="handled">
            <TextField
              label={ROOMS.roomName}
              helper={ROOMS.roomNameHelp}
              value={name}
              onChangeText={setName}
              placeholder={ROOM_LABEL[type]}
              maxLength={40}
              testID="add-room-name"
            />
            <View style={styles.group}>
              <Text variant="label">{ROOMS.roomType}</Text>
              <View style={styles.chips} accessibilityRole="radiogroup">
                {ROOM_TYPES.map((t) => (
                  <FilterChip
                    key={t}
                    single
                    label={ROOM_LABEL[t]}
                    selected={type === t}
                    onPress={() => setType(t)}
                    testID={`add-room-type-${t}`}
                  />
                ))}
              </View>
            </View>
            <View style={styles.group}>
              <Text variant="label">{ROOMS.nextTo}</Text>
              <View style={styles.chips} accessibilityRole="radiogroup">
                {rows.map((r) => (
                  <FilterChip
                    key={r.id}
                    single
                    label={r.name}
                    selected={near === r.id}
                    onPress={() => setNear(r.id)}
                    testID={`add-room-near-${r.id}`}
                  />
                ))}
              </View>
              <Text variant="caption" tone="tertiary">
                {ROOMS.nextToHelp}
              </Text>
            </View>
            <View style={styles.sizes}>
              <View style={styles.size}>
                <TextField
                  label={ROOMS.width}
                  value={width}
                  onChangeText={setWidth}
                  keyboardType="decimal-pad"
                  suffix={unitWord}
                  optional
                  testID="add-room-width"
                />
              </View>
              <View style={styles.size}>
                <TextField
                  label={ROOMS.depth}
                  value={depth}
                  onChangeText={setDepth}
                  keyboardType="decimal-pad"
                  suffix={unitWord}
                  optional
                  testID="add-room-depth"
                />
              </View>
            </View>
            <Text variant="caption" tone="tertiary">
              {ROOMS.sizeHelp}
            </Text>
            <TextField
              label={ROOMS.project}
              value={projectName}
              readOnly
              helper={ROOMS.readOnly}
              testID="add-room-project"
            />
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </TurnModal>
  );
}

/** 008 to 010: one room, its size facts and the lines the estimate counted for it. */
function RoomSheet({
  plan,
  room,
  projectName,
  onClose,
}: {
  plan: PlanDetail;
  room: RoomRow;
  projectName: string;
  onClose: () => void;
}) {
  const go = (href: string) => {
    onClose();
    router.push(href);
  };
  return (
    <BottomSheet
      visible
      onClose={onClose}
      title={room.name}
      footer={
        room.design_project_id ? (
          <Button
            label={ROOMS.openDesign}
            icon="edit"
            variant="secondary"
            onPress={() => go(roomDesignHref(room.design_project_id!))}
            testID="room-sheet-design"
          />
        ) : (
          <Button
            label={ROOMS.openPlan}
            icon="plan-view"
            variant="secondary"
            onPress={() => go(`/plans/${enc(plan.id)}`)}
            testID="room-sheet-plan"
          />
        )
      }
    >
      <View style={styles.form} testID="room-sheet">
        <Text variant="small" tone="secondary">
          {ROOMS.sheetSub(projectName, plan.title, plan.current_version)}
        </Text>
        <RoomFacts plan={plan} room={room} />
      </View>
    </BottomSheet>
  );
}

/** 014: the plan's view-only links, owner only. The token is shown once, inside the shared link. */
export function ShareSheet({
  plan,
  note,
  onClose,
}: {
  plan: PlanDetail;
  /** 064: what the link leaves out, from the editor with unsaved changes. */
  note?: string;
  onClose: () => void;
}) {
  const offline = useOffline();
  const list = useLoad(() => planRoomsApi.shares(plan.id), `plan-shares:${plan.id}`);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'neutral' | 'danger'; text: string } | null>(null);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setNotice(null);
    try {
      await fn();
    } catch (e) {
      setNotice({
        tone: 'danger',
        text:
          e instanceof ApiError && e.code === 'PLAN_SHARE_LIMIT_REACHED'
            ? ROOMS.shareLimit
            : ROOMS.shareFailed,
      });
    } finally {
      setBusy(false);
    }
  };

  const make = () =>
    run(async () => {
      const link = await planRoomsApi.createShare(plan.id, '30_days');
      list.reload();
      const url = planShareUrl(link.token);
      if (url) await shareLink(ROOMS.linkTitle(plan.title), url).catch(() => false);
    });
  const stop = (shareId: string) =>
    run(async () => {
      await planRoomsApi.stopShare(plan.id, shareId);
      list.reload();
      setNotice({ tone: 'neutral', text: ROOMS.stopped });
    });

  const links = list.data?.links ?? [];
  return (
    <BottomSheet
      visible
      onClose={onClose}
      dismissible={!busy}
      title={ROOMS.shareTitle}
      footer={<Button label={ROOMS.done} variant="secondary" onPress={onClose} />}
    >
      <View style={styles.form} testID="rooms-share-sheet">
        <Text variant="body" tone="secondary">
          {ROOMS.shareLede}
        </Text>
        {note ? <Banner tone="neutral" title={note} /> : null}
        {notice ? <Banner tone={notice.tone} title={notice.text} /> : null}
        <Button
          label={ROOMS.makeLink}
          icon="link"
          loading={busy}
          loadingLabel={ROOMS.making}
          disabled={offline}
          reason={offline ? ROOMS.offline : undefined}
          onPress={() => void make()}
          testID="rooms-share-make"
        />
        {list.error && !list.data ? (
          <Banner tone="neutral" title={ROOMS.shareLoadFailed} />
        ) : !list.data ? (
          <Skeleton preset="row" />
        ) : (
          <View style={styles.group}>
            <Text variant="label">{links.length ? ROOMS.links(links.length) : ROOMS.noLinks}</Text>
            {links.map((l) => (
              <View key={l.id} style={styles.linkRow}>
                <Text variant="small" tone="secondary" style={styles.headingText}>
                  {ROOMS.linkLine(l.expires_at ? formatDay(l.expires_at) : null)}
                </Text>
                <Button
                  label={ROOMS.stop}
                  variant="tertiary"
                  size="sm"
                  fullWidth={false}
                  disabled={busy || offline}
                  onPress={() => void stop(l.id)}
                  testID={`rooms-share-stop-${l.id}`}
                />
              </View>
            ))}
          </View>
        )}
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  root: { gap: space[16] },
  flex: { flex: 1 },
  page: { flex: 1, backgroundColor: color.bgPage },
  pageNote: { gap: space[8], paddingHorizontal: size.gutter, paddingTop: space[12] },
  pageBody: { padding: size.gutter, gap: space[16], paddingBottom: space[32] },
  heading: { flexDirection: 'row', alignItems: 'center', gap: space[8] },
  headingText: { flex: 1, gap: space[2] },
  viewOnly: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[8],
    padding: space[12],
    backgroundColor: color.bgSubtle,
    borderBottomWidth: 1,
    borderBottomColor: color.borderSubtle,
  },
  form: { gap: space[16] },
  group: { gap: space[8] },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8] },
  sizes: { flexDirection: 'row', gap: space[12] },
  size: { flex: 1 },
  linkRow: { flexDirection: 'row', alignItems: 'center', gap: space[8] },
});

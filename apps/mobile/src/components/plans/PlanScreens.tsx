import {
  PLAN_GATE_COPY,
  PLAN_NOT_CHECKED,
  planLabel,
  type PlanDetail,
  type PlanRoomLink,
  type PlanSummary,
} from '@tatva/contracts';
import { analysePlan } from '@tatva/design';
import { SAMPLE_COPY } from '@/lib/spec-samples';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button } from '@/components/Button';
import { Arrives } from '@/components/design/Arrives';
import { DetentSheet, type Detent } from '@/components/DetentSheet';
import { FilterChip, ListRow, Tabs } from '@/components/Display';
import { PushedScreen } from '@/components/PushedScreen';
import { Banner } from '@/components/States';
import { Text } from '@/components/Text';
import { track } from '@/lib/analytics';
import { ApiError, NetworkError } from '@/lib/api';
import { useIsOffline } from '@/lib/connection';
import { formatDay, formatTime } from '@/lib/dates';
import { useLoad } from '@/lib/design';
import { websiteUrl } from '@/lib/links';
import { planMarks } from '@/lib/plan-marks';
import { groupPlans, planUnits, roomRows } from '@/lib/plan-view-model';
import {
  PlanTooNewError,
  plansApi,
  rememberedPlan,
  rememberPlan,
  usePhonePlanEdit,
} from '@/lib/plans';
import { OwnsOfflineNotice } from '@/lib/screen-offline';
import { space } from '@/theme';
import { ConversationSheet } from './ConversationSheet';
import { featureOn, featureState, useFeatures } from '@/lib/features';
import { PLAN_EDIT } from '../plan-edit/copy';
import { PLAN_REVIEW } from '../plan-review/copy';
import { ProjectModeBar } from '../projects/ProjectModeBar';
import { PROJECT_MODES, type ProjectModeKey } from '../projects/project-modes';
import { RoomFacts } from '../projects/RoomFacts';
import { planOnPhoneOn } from '@/lib/plan-create';
import { useAfterFirstFrame } from '@/lib/use-after-first-frame';
import { NEW_PLAN, PLAN_APP, STEP_WORDS } from './copy';
import { PlanChecks } from './PlanChecks';
import { SpatialPanel } from './SpatialPanel';
import { PlanEstimate, type EstimateGroup } from './PlanEstimate';
import { PlanFiles } from './PlanFiles';
import { PlanIso } from './PlanIso';
import { PlanLabel } from './PlanLabel';
import { Plan3DViewer } from './Plan3DViewer';
import { PlanView2D } from './PlanView2D';
import { isUploadedPlan, PROJECT_PLAN_COPY, ProjectPlanPanel } from './ProjectPlanChip';
import { RoomList } from './RoomList';
import { SiteCorrectionsBanner } from './SiteCorrectionsBanner';
import { usePlanProject } from './use-plan-project';

/** The web address of the Plan Studio, from the app's own site setting; null when it is not set. */
export const planStudioWebAddress = (): string | null => websiteUrl('/studio/plan');

/** DS-041 item 3 (BF-151): "Your home plans", grouped by home project, newest first. */
export function PlanListScreen() {
  const { data, error, reload } = useLoad(
    () => Promise.all([plansApi.projects(), plansApi.list()]),
    'plans',
  );
  // Back from a plan that was saved, or a new one: the version and time shown here are read again.
  const focused = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (focused.current) reload();
      focused.current = true;
    }, [reload]),
  );
  const groups = useMemo(() => (data ? groupPlans(data[0].items, data[1].items) : []), [data]);
  const site = planStudioWebAddress();
  const canCreate = planOnPhoneOn(useFeatures());
  const offline = useIsOffline();
  return (
    <PushedScreen title={PLAN_APP.listTitle}>
      {canCreate ? (
        <Button
          label={NEW_PLAN.entry}
          icon="add"
          onPress={() => router.push('/plans/new')}
          testID="plans-new"
        />
      ) : (
        <Text variant="eyebrow" tone="tertiary">
          {PLAN_APP.viewOnly}
        </Text>
      )}
      {error && !data ? (
        <View style={styles.block}>
          {/* Plans are not kept on the phone: no strip that says a saved copy is shown. */}
          {offline ? <OwnsOfflineNotice /> : null}
          <Text variant="bodyLg">
            {offline || error instanceof NetworkError ? PLAN_APP.listOffline : PLAN_APP.listError}
          </Text>
          <Button label={PLAN_APP.tryAgain} variant="secondary" onPress={reload} />
        </View>
      ) : null}
      {!data && !error ? (
        <Text variant="bodyLg" tone="secondary" accessibilityLiveRegion="polite">
          {PLAN_APP.listLoading}
        </Text>
      ) : null}
      {data && groups.length === 0 ? (
        <Text variant="bodyLg" tone="secondary" testID="plans-empty">
          {canCreate
            ? PLAN_APP.emptyCreate
            : site
              ? `${PLAN_APP.empty} ${site}`
              : PLAN_APP.emptyNoSite}
        </Text>
      ) : null}
      {groups.length > 0 ? (
        <Text variant="small" tone="secondary" testID="plans-not-checked">
          {PLAN_NOT_CHECKED}
        </Text>
      ) : null}
      {groups.map((g) => (
        <View key={g.id ?? 'other'} style={styles.block}>
          <Text variant="label" accessibilityRole="header">
            {g.name}
          </Text>
          {g.id ? (
            <ListRow
              title={PLAN_APP.people}
              onPress={() =>
                router.push(`/plans/project/${g.id}?name=${encodeURIComponent(g.name)}`)
              }
              testID={`project-team-${g.id}`}
            />
          ) : null}
          {g.plans.map((p) => (
            <ListRow
              key={p.id}
              title={p.title}
              supporting={planRowLine(p)}
              onPress={() => router.push(`/plans/${p.id}?from=list`)}
              testID={`plan-row-${p.id}`}
            />
          ))}
        </View>
      ))}
    </PushedScreen>
  );
}

/**
 * PS-05 (FR-8): a listed plan in the same honest words as the plan itself, with its version. A
 * server from before the label sends no scale, and then the row says only how far the plan got.
 */
export function planRowLine(p: PlanSummary): string {
  const updated = `updated ${formatDay(p.updated_at)}`;
  if (p.scale_known === undefined) return `${STEP_WORDS[p.status]}, ${updated}`;
  const l = planLabel({
    planStatus: p.status,
    scaleKnown: p.scale_known,
    version: p.current_version,
  });
  return `${[l.label, l.sizes].filter(Boolean).join('. ')}. Version ${p.current_version}, ${updated}`;
}

/** The viewer draws the saved furniture; changing it is Edit plan's. */
const SHOW_PIECES = { selectedId: null };

/** The plan lists its own rooms in a tab, so the bar here does not say "Rooms" a second time. */
const PLAN_PAGE_MODES = PROJECT_MODES.filter((m) => m.key !== 'rooms');

type Tab = 'plan' | 'rooms' | 'iso' | 'checks' | 'estimate' | 'spatial';

/** What a link may open the plan on: the estimate by trade, room or material (007), the checks, or
 * the plan with the parts one check is about marked (PS-05, from "Fix these first"). */
export type PlanStart =
  | { tab: 'estimate'; by: EstimateGroup }
  | { tab: 'checks' }
  | { tab: 'plan'; show: string[]; rule?: string };

/** Which link was followed, so the same one twice changes nothing and another one does. */
const linkKey = (s: PlanStart | undefined): string =>
  !s
    ? 'plan'
    : s.tab === 'estimate'
      ? `estimate:${s.by}`
      : s.tab === 'plan'
        ? `show:${s.rule ?? ''}:${s.show.join(',')}`
        : s.tab;

/** DS-041 items 5 to 13 and BF-151 section 7: the read-only viewer and the conversation sheet. */
export function PlanViewerScreen({
  id,
  ask = false,
  from = 'link',
  start,
}: {
  id: string;
  ask?: boolean;
  from?: 'list' | 'link';
  start?: PlanStart;
}) {
  const offline = useIsOffline();
  const { data, error, reload, setData } = useLoad(() => plansApi.get(id), `plan:${id}`);
  const links = useLoad<PlanRoomLink[]>(
    () =>
      plansApi.roomLinks(id).then(
        (l) => l.items,
        () => [],
      ),
    `links:${id}`,
  );
  const reloadLinks = links.reload;
  useEffect(() => {
    if (data) rememberPlan(data);
  }, [data]);
  // Back from the editor or a room design: read both again, so what was made there is shown.
  const focused = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (focused.current) {
        reload();
        reloadLinks();
      }
      focused.current = true;
    }, [reload, reloadLinks]),
  );
  // Offline (or the request could not reach the server): the last plan opened this session.
  const unreachable = offline || error instanceof NetworkError;
  const cached = data ?? (error && unreachable ? rememberedPlan(id) : null);

  if (!cached) {
    if (error instanceof ApiError && (error.status === 404 || error.code === 'NOT_FOUND'))
      return (
        <PushedScreen title={PLAN_APP.notAvailable}>
          <Text variant="bodyLg">{PLAN_APP.notAvailableBody}</Text>
        </PushedScreen>
      );
    if (error instanceof PlanTooNewError)
      return (
        <PushedScreen title={PLAN_APP.listTitle}>
          <Text variant="bodyLg">{PLAN_APP.newer}</Text>
        </PushedScreen>
      );
    if (error)
      return (
        <PushedScreen title={PLAN_APP.listTitle}>
          <View style={styles.block}>
            {offline ? <OwnsOfflineNotice /> : null}
            <Text variant="bodyLg">{unreachable ? PLAN_APP.offlineNoCache : PLAN_APP.error}</Text>
            <Button label={PLAN_APP.tryAgain} variant="secondary" onPress={reload} />
          </View>
        </PushedScreen>
      );
    return (
      <PushedScreen title={PLAN_APP.listTitle}>
        <Text variant="bodyLg" tone="secondary" accessibilityLiveRegion="polite">
          {PLAN_APP.loading}
        </Text>
      </PushedScreen>
    );
  }
  return (
    <PlanViewer
      detail={cached}
      links={links.data ?? []}
      stale={!data}
      ask={ask}
      from={from}
      start={start}
      onSaved={setData}
    />
  );
}

function PlanViewer({
  detail,
  links,
  stale,
  ask,
  from,
  start,
  onSaved,
}: {
  detail: PlanDetail;
  links: readonly PlanRoomLink[];
  stale: boolean;
  ask: boolean;
  from: 'list' | 'link';
  start?: PlanStart;
  onSaved: (next: PlanDetail) => void;
}) {
  /** The drawing and what is under it come a frame after the page (PS-06 AC-7, 300 ms). */
  const whole = useAfterFirstFrame();
  const plan = detail.scene;
  const units = planUnits(plan);
  // SI (mobile): the Spatial tab shows only when the index feature is on (server gates the data too).
  const features = useFeatures();
  const spatialOn = featureOn(features, 'spatial_index');
  // AHS-P08.2 (C9): the 3D tab shows the web 3D view while the phone's own switch is on; off, it
  // stays the Isometric view it has always been.
  const phone3dOn = featureOn(features, 'phone_3d');
  const asked = linkKey(start);
  // PS-05: the parts a blocker names. Gone from the plan since, its check is the place to look.
  const show = start?.tab === 'plan' ? start.show : null;
  const linked = useMemo(
    () =>
      show
        ? planMarks(plan, show, (room, level) =>
            analysePlan(plan, level).rooms.some((g) => g.room.id === room && !!g.polygon),
          )
        : null,
    // The link by its words: the route makes a new list each time it draws.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [plan, asked],
  );
  const opensOn: Tab = show && !linked ? 'checks' : (start?.tab ?? 'plan');
  const [tab, setTab] = useState<Tab>(opensOn);
  const [unmarked, setUnmarked] = useState<string | null>(null);
  const marks = unmarked === asked ? null : linked;
  const [sheet, setSheet] = useState(ask);
  const [selected, setSelected] = useState<string | null>(null);
  const [detent, setDetent] = useState<Detent>('peek');
  // Kept offline the plan is the last one opened, and its project may have moved on: it stands alone.
  const project = usePlanProject(stale ? null : (detail.project_id ?? null));
  // The Brief and the Project Brain live on the project's own page: back to it, opened there.
  const openOnHub = (mode: ProjectModeKey | null) => {
    if (!project || !mode) return;
    router.dismissTo({
      pathname: '/plans/project/[id]',
      params: { id: project.modes.projectId, mode, at: String(Date.now()) },
    });
  };
  const levels = useMemo(() => [...plan.levels].sort((a, b) => a.order - b.order), [plan]);
  const [levelId, setLevelId] = useState(linked?.levelId ?? levels[0]!.id);
  // A link followed while this plan is already open changes only what it asks for.
  const [followed, setFollowed] = useState(asked);
  if (followed !== asked) {
    setFollowed(asked);
    setTab(opensOn);
    setUnmarked(null);
    if (linked) setLevelId(linked.levelId);
  }
  // The check in its own words, never those of another check on the same part; one raised only by
  // the server's gate has no words here.
  const rule = start?.tab === 'plan' ? start.rule : undefined;
  const marked =
    marks && show
      ? (detail.findings.find(
          (f) => (!rule || f.rule_id === rule) && f.element_ids.join() === show.join(),
        )?.message ?? PLAN_APP.markedPlan)
      : null;
  const scaleGate = featureOn(features, 'mvx_plan_scale_gate');
  const rows = useMemo(
    () => roomRows(plan, units, links, { scaleGate }),
    [plan, units, links, scaleGate],
  );
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current) return;
    opened.current = true;
    track('plan_app_viewer_opened', { plan_id: detail.id, from, ask });
  }, [detail.id, from, ask]);
  const levelRows = rows.filter((r) => r.level_id === levelId);
  const picked = levelRows.find((r) => r.id === selected);
  // 063: opened from the kept copy, or the connection went while the plan was on screen. Either way
  // what needs the server waits, and comes back with the connection.
  const paused = useIsOffline() || stale;
  // The editor opens from the plan itself too, not only from a project's Rooms (P4.1, AHS-P08.2).
  const mayEdit = usePhonePlanEdit() && (detail.my_role === 'owner' || detail.my_role === 'editor');
  // PS-06 (`mvx_plan_upload_in_project`): an uploaded plan carries its project chip, scale line,
  // versions, Share and "Open on a computer"; upload and scale are done on a computer.
  const uploadPanel = featureOn(features, 'mvx_plan_upload_in_project') && isUploadedPlan(plan);
  return (
    <PushedScreen
      title={detail.title}
      subtitle={project && project.name !== detail.title ? project.name : undefined}
      // 006: the project's modes, when this plan is in a project this person can open.
      footer={
        project ? (
          <ProjectModeBar
            ctx={project.modes}
            active="plan"
            onInline={openOnHub}
            modes={PLAN_PAGE_MODES}
          />
        ) : undefined
      }
      footerEdge
      // 008, 009: the room tapped on the plan, over it and not instead of it.
      sheet={
        tab === 'plan' && picked ? (
          <DetentSheet
            title={picked.name}
            aside={picked.size ?? PLAN_APP.notKnown}
            label={picked.a11y}
            detent={detent}
            onDetent={setDetent}
            onClose={() => {
              setSelected(null);
              setDetent('peek');
            }}
            headTestID="picked-room"
            footer={
              mayEdit ? (
                <Button
                  label={PLAN_APP.editRoom(picked.name)}
                  icon="edit"
                  variant="secondary"
                  disabled={paused}
                  onPress={() =>
                    router.push(`/plans/edit/${detail.id}?room=${encodeURIComponent(picked.id)}`)
                  }
                  testID="room-sheet-edit"
                />
              ) : picked.design_project_id ? (
                <Button
                  label={PLAN_APP.openRoom}
                  icon="edit"
                  variant="secondary"
                  onPress={() => router.push(`/design/${picked.design_project_id!}`)}
                  testID="room-sheet-design"
                />
              ) : undefined
            }
          >
            <RoomFacts plan={detail} room={picked} />
          </DetentSheet>
        ) : undefined
      }
    >
      <Text
        variant="bodyLg"
        tone="secondary"
        accessibilityLabel={`${detail.title}. ${STEP_WORDS[detail.status]}`}
      >
        {STEP_WORDS[detail.status]}.
        {mayEdit || paused
          ? ''
          : ` ${uploadPanel ? PROJECT_PLAN_COPY.uploadedViewOnly : PLAN_APP.viewOnly}.`}
      </Text>
      <PlanLabel detail={detail} />
      {uploadPanel ? (
        <ProjectPlanPanel
          detail={detail}
          project={project ? { id: project.modes.projectId, name: project.name } : null}
          offline={paused}
        />
      ) : null}
      {paused ? (
        <>
          <OwnsOfflineNotice />
          <Banner
            tone="warning"
            icon="offline"
            title={PLAN_APP.offline}
            message={PLAN_APP.offlineBody}
          />
        </>
      ) : null}
      {/* PS-03: the owner applies site visit corrections (hidden while switched off). */}
      {detail.my_role === 'owner' && featureOn(features, 'mvx_plan_site_inside_face') ? (
        <SiteCorrectionsBanner
          planId={detail.id}
          scene={detail.scene}
          paused={paused}
          onApplied={() => void plansApi.get(detail.id).then(onSaved, () => undefined)}
        />
      ) : null}
      <View style={styles.actions}>
        {mayEdit ? (
          <Button
            label={PLAN_EDIT.editPlan}
            icon="edit"
            variant="secondary"
            fullWidth={false}
            disabled={paused}
            onPress={() => router.push(`/plans/edit/${detail.id}`)}
            testID="viewer-edit-plan"
          />
        ) : null}
        <Button
          label={PLAN_APP.ask}
          fullWidth={false}
          disabled={paused}
          onPress={() => setSheet(true)}
          testID="ask-about-plan"
        />
      </View>
      <Tabs
        tabs={[
          { key: 'plan', label: PLAN_APP.tabs.plan },
          { key: 'rooms', label: PLAN_APP.tabs.rooms },
          { key: 'iso', label: PLAN_APP.tabs.iso },
          { key: 'checks', label: PLAN_APP.tabs.checks },
          // EC-019 (EC-C-01): the plan's quantities, and ranges once rate data is approved.
          { key: 'estimate', label: PLAN_APP.tabs.estimate },
          ...(spatialOn ? [{ key: 'spatial' as const, label: PLAN_APP.tabs.spatial }] : []),
        ]}
        value={tab}
        onChange={setTab}
      />
      {levels.length > 1 && tab !== 'checks' && tab !== 'estimate' ? (
        <View style={styles.levels} accessibilityLabel={PLAN_APP.level}>
          {levels.map((l) => (
            <FilterChip
              key={l.id}
              single
              label={l.name}
              selected={l.id === levelId}
              onPress={() => setLevelId(l.id)}
            />
          ))}
        </View>
      ) : null}
      {whole ? (
        <>
          {tab === 'plan' && marked ? (
            // The page opens at its top; the message and the drawing under it are further down.
            <Arrives key={asked} testID="plan-marked">
              <Banner
                tone="warning"
                title={marked}
                message={PLAN_APP.markedBody}
                onDismiss={() => setUnmarked(asked)}
                action={
                  <Button
                    label={PLAN_GATE_COPY.openChecks}
                    variant="tertiary"
                    size="sm"
                    fullWidth={false}
                    onPress={() => setTab('checks')}
                    testID="marked-open-checks"
                  />
                }
              />
            </Arrives>
          ) : null}
          {tab === 'plan' ? (
            <PlanView2D
              plan={plan}
              levelId={levelId}
              rows={levelRows}
              selectedRoomId={selected}
              onSelectRoom={setSelected}
              marks={marks?.levelId === levelId ? marks : null}
              caption={PLAN_APP.versionSaved(
                detail.current_version,
                `${formatDay(detail.updated_at)}, ${formatTime(detail.updated_at)}`,
              )}
              furniture={featureOn(features, 'plan_app_furniture') ? SHOW_PIECES : undefined}
            />
          ) : null}
          {tab === 'plan' ? (
            <PlanFiles planId={detail.id} version={detail.current_version} paused={paused} />
          ) : null}
          {tab === 'rooms' ? (
            <RoomList
              rows={levelRows}
              selectedRoomId={selected}
              onSelectRoom={setSelected}
              planId={
                detail.my_role === 'owner' && featureState(features, 'design_canvas') === 'on'
                  ? detail.id
                  : undefined
              }
              paused={paused}
            />
          ) : null}
          {tab === 'iso' && mayEdit && !paused ? (
            <Text variant="small" tone="secondary">
              {PLAN_APP.viewOnly3d}
            </Text>
          ) : null}
          {tab === 'iso' ? (
            phone3dOn ? (
              <Plan3DViewer
                detail={detail}
                levelId={levelId}
                stale={stale}
                pictures={
                  featureState(features, 'plan_picture_from_view') === 'on' &&
                  (detail.my_role === 'owner' || detail.my_role === 'editor')
                }
              />
            ) : (
              <PlanIso plan={plan} levelId={levelId} />
            )
          ) : null}
          {tab === 'checks' ? <PlanChecks plan={plan} findings={detail.findings} /> : null}
          {tab === 'estimate' ? (
            <PlanEstimate
              key={asked}
              plan={plan}
              version={detail.current_version}
              by={start?.tab === 'estimate' ? start.by : undefined}
            />
          ) : null}
          {tab === 'spatial' ? <SpatialPanel planId={detail.id} /> : null}
          {/* W3.02: the specification lines and their physical samples (hidden screen answers 404). */}
          <Button
            label={SAMPLE_COPY.open}
            variant="secondary"
            disabled={paused}
            onPress={() => router.push(`/plans/samples/${detail.id}`)}
            testID="open-samples"
          />
          {/* Design parity P2.18 (076): review the current version, with pin comments. Only for the
          people on the plan who may comment (owner, editor, commenter); a viewer has neither.
          Shown only while `plan_app_review` is on (seed 146, off). */}
          {featureState(features, 'plan_app_review') === 'on' &&
          detail.my_role &&
          detail.my_role !== 'viewer' ? (
            <Button
              label={PLAN_REVIEW.open}
              variant="secondary"
              icon="comment"
              disabled={paused}
              onPress={() => router.push(`/plans/review/${detail.id}`)}
              testID="open-review"
            />
          ) : null}
          <ConversationSheet
            visible={sheet}
            onClose={() => setSheet(false)}
            planId={detail.id}
            plan={plan}
            findings={detail.findings}
            selectedRoomId={selected}
            // Not `paused`: a change being talked about stays in the open sheet when the connection goes.
            editable={mayEdit && !stale ? { detail, onSaved } : undefined}
          />
        </>
      ) : null}
    </PushedScreen>
  );
}

const styles = StyleSheet.create({
  block: { gap: space[8] },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8] },
  levels: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8] },
});

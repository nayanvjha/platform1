import { useLocale } from '@/lib/i18n';
import { wrongSideTitle, FIXED_LINE } from './copy';
import { WrongSide } from '@/components/WrongSide';
import { unstagedLine, type Milestone, type Project } from '@tatva/contracts';
import { Icon } from '@tatva/icons/native';
import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button } from '@/components/Button';
import { StatusPill } from '@/components/Display';
import { EmptyState } from '@/components/EmptyState';
import { Banner, ErrorState } from '@/components/States';
import { Text } from '@/components/Text';
import { useIsOffline } from '@/lib/connection';
import { featureOn, useFeatures } from '@/lib/features';
import {
  firstOf,
  inr,
  projectRecordApi,
  recordDay,
  recordProblemOf,
  type RecordProblem,
} from '@/lib/project-record';
import { useQuietRefresh } from '@/lib/use-quiet-refresh';
import { color, radius, size, space } from '@/theme';
import { milestoneApi, sameStages, STAGE_REFRESH_MS, statusText } from './milestone-api';
import { MILESTONE } from './milestone-copy';
import { JobAppBar, JobOfflineBanner, JobTabs, jobSubtitle } from './JobFrame';
import { jobHeader, rememberJobHeader } from './job-header-cache';
import { JOB } from './job-copy';
import { ownerText } from './MilestoneOwnerSection';
import { MilestonePill } from './MilestoneParts';
import { counterpartOf } from './ProjectHomeScreen';
import { jobHref } from '@/lib/project-routes';
import { useProjectWords } from '@/lib/project-words';

type Load =
  | { kind: 'loading' }
  | { kind: 'problem'; problem: RecordProblem }
  | { kind: 'ready'; project: Project; milestones: Milestone[] };

/** The read-only reason for a project, or null when both people can still act on milestones. */
export function readOnlyOf(p: Project): { title: string; body: string } | null {
  if (p.frozen) return { title: MILESTONE.frozen, body: MILESTONE.frozenBody };
  if (p.status === 'handover') return { title: MILESTONE.handover, body: '' };
  if (p.status !== 'active') return { title: MILESTONE.closed, body: '' };
  return null;
}

/** The homeowner confirms a sent milestone while the job is active, and while it waits for handover. */
export const mayConfirm = (p: Project, m: Pick<Milestone, 'status'>) =>
  p.my_side === 'homeowner' &&
  !p.frozen &&
  (p.status === 'active' || p.status === 'handover') &&
  m.status === 'submitted';

/**
 * PR-04 Milestones (W4.04, both seats), laid out to reference 095 (design-parity R-01): the job
 * header and tab strip, the agreed total with counts by state, then the agreed timeline as cards on
 * a rail. Each card shows the stage, its state pill, the agreed amount, when it was sent for
 * confirmation, and when it moved: "Moved from 12 Dec to 3 Jan: reason. Moved 2 times, 23 days in
 * all." The homeowner confirms or raises an issue from the card (the confirm wording sheet opens on
 * the milestone, unchanged). Offline (105) the screen says so in its own banner, keeps what loaded and
 * turns the card actions off with "Needs a connection." Loading (104) is shaped like the screen.
 * Empty, error and frozen states stay; strangers see "not available".
 */
export function MilestonesScreen({ id }: { id: string }) {
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  useLocale();
  const offline = useIsOffline();
  const studio = featureOn(useFeatures(), 'quotation_studio');

  useEffect(() => {
    let live = true;
    Promise.all([projectRecordApi.get(id), milestoneApi.list(id)]).then(
      ([project, list]) => {
        if (!live) return;
        rememberJobHeader(project, counterpartOf(project));
        setLoad({ kind: 'ready', project, milestones: list.data });
      },
      (err: unknown) => {
        if (!live) return;
        setLoad((prev) =>
          prev.kind === 'ready' ? prev : { kind: 'problem', problem: recordProblemOf(err) },
        );
      },
    );
    return () => {
      live = false;
    };
  }, [id, attempt]);
  const reload = useCallback(() => setAttempt((a) => a + 1), []);
  // `peek`, not `list`: reading again by itself is not another visit to the timeline.
  useQuietRefresh(
    load.kind === 'ready' && !offline,
    () => {
      if (load.kind !== 'ready') return;
      milestoneApi.peek(id).then(
        (next) => {
          if (!sameStages(load.milestones, next.data)) reload();
        },
        () => undefined,
      );
    },
    STAGE_REFRESH_MS,
  );
  // 104 D1: the header this session already saw, so the bar and tabs are not empty while loading.
  const cached = jobHeader(id);

  const words = useProjectWords();
  const back = () => (router.canGoBack() ? router.back() : router.replace(jobHref(id)));

  if (load.kind !== 'ready') {
    return (
      <SafeAreaView style={styles.safe}>
        <JobAppBar
          title={cached?.title ?? MILESTONE.title}
          subtitle={cached ? jobSubtitle(cached.counterpart, cached.homeProject, words) : null}
          projectId={cached ? id : null}
          onBack={back}
        />
        {load.kind === 'loading' ? (
          <>
            {/* 104 V1: the strip stays live while the body loads, so a tab tap is never lost. */}
            {cached ? <JobTabs value="milestones" id={id} waiting={cached.waiting} /> : null}
            <MilestonesSkeleton />
          </>
        ) : (
          <View style={styles.center}>
            {load.problem.kind === 'wrong_side' ? (
              <WrongSide
                to={load.problem.to}
                title={wrongSideTitle(load.problem.to)}
                onSwitched={reload}
              />
            ) : load.problem.kind === 'not_found' ? (
              <ErrorState
                variant="not-available"
                title={MILESTONE.notFoundTitle}
                message={MILESTONE.notFoundBody}
              />
            ) : (
              <ErrorState
                title={MILESTONE.failedTitle}
                message={MILESTONE.failedBody}
                onRetry={reload}
              />
            )}
          </View>
        )}
      </SafeAreaView>
    );
  }

  const p = load.project;
  const name = counterpartOf(p);
  const first = firstOf(name);
  const readOnly = readOnlyOf(p);
  const list = [...load.milestones].sort((a, b) => a.seq - b.seq);
  const home = p.my_side === 'homeowner';
  // 095 V3: the agreed total is the accepted version's and does not change when a newer estimate
  // is sent. The server supplies it; the newest estimate is only a fallback for an older server,
  // and then only while it is itself the accepted one.
  const agreed =
    p.accepted_total_paise ??
    (p.current_estimate && p.current_estimate.version === p.accepted_estimate_version
      ? p.current_estimate.total_paise
      : null);
  const rest =
    studio && agreed !== null
      ? unstagedLine(
          agreed,
          list.flatMap((m) => (m.status === 'withdrawn' ? [] : (m.agreed_amount_paise ?? []))),
        )
      : null;
  const count = (s: Milestone['status']) => list.filter((m) => m.status === s).length;
  const chips = [
    count('submitted') > 0
      ? home
        ? JOB.waitingForYou(count('submitted'))
        : JOB.waitingFor(count('submitted'), first)
      : null,
    count('in_progress') > 0 ? JOB.inProgress(count('in_progress')) : null,
    count('planned') > 0 ? JOB.planned(count('planned')) : null,
    count('confirmed') > 0 ? JOB.done(count('confirmed')) : null,
  ].filter((c): c is string => !!c);

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom', 'left', 'right']}>
      <JobAppBar
        title={p.title}
        subtitle={jobSubtitle(name, p.home_project_name, words)}
        projectId={p.id}
        onBack={back}
      />
      {offline ? <JobOfflineBanner message={JOB.offlineMilestones} /> : null}
      <JobTabs project={p} value="milestones" />
      <ScrollView contentContainerStyle={styles.scroll} testID="milestones-scroll">
        {agreed !== null ? (
          <View testID="milestones-total">
            <Text variant="eyebrow" tone="secondary">
              {JOB.agreedTotal}
            </Text>
            <Text variant="title1">{inr(agreed)}</Text>
            {rest ? <Text variant="small">{rest}</Text> : null}
          </View>
        ) : null}
        {chips.length > 0 ? (
          <View style={styles.chips} testID="milestones-counts">
            {chips.map((c, i) => (
              <StatusPill
                key={c}
                tone={i === 0 && count('submitted') > 0 ? 'warning' : 'neutral'}
                icon={i === 0 && count('submitted') > 0 ? 'status-attention' : 'schedule'}
                label={c}
              />
            ))}
          </View>
        ) : null}
        {readOnly ? (
          <View style={styles.block}>
            <Banner tone="neutral" title={readOnly.title} message={readOnly.body || undefined} />
          </View>
        ) : null}
        {list.length === 0 ? (
          <View style={styles.block}>
            <EmptyState
              icon="checklist"
              title={MILESTONE.emptyTitle}
              body={home ? MILESTONE.emptyBodyHome(first) : MILESTONE.emptyBodyPro}
            />
          </View>
        ) : (
          <View style={styles.timeline} testID="milestone-timeline">
            {list.map((m, i) => (
              <MilestoneRow
                key={m.id}
                m={m}
                last={i === list.length - 1}
                status={statusText(m, p.my_side, first)}
                owner={m.owner ? MILESTONE.ownerLine(ownerText(m.owner, p.my_side)) : null}
                act={mayConfirm(p, m)}
                issues={!readOnly}
                lead={i === list.findIndex((x) => x.status === 'submitted')}
                offline={offline}
                open={(act) =>
                  router.push(jobHref(p.id, ['milestones', m.id], { act: act || undefined }))
                }
              />
            ))}
          </View>
        )}
        {p.my_side === 'professional' && list.length === 0 && !readOnly ? (
          <View style={styles.block}>
            <Button
              label={MILESTONE.add}
              variant="secondary"
              fullWidth={false}
              onPress={() => router.push(jobHref(p.id, ['edit']))}
            />
          </View>
        ) : null}
        {list.length > 0 ? (
          <Text variant="small" tone="secondary" style={styles.block} testID="milestones-foot">
            {FIXED_LINE(name)}
          </Text>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

/** One stage of the timeline: a dot on the rail, then the facts on the page and, when it waits on
 * the homeowner, Raise an issue and Confirm. */
function MilestoneRow({
  m,
  status,
  owner,
  last,
  act,
  issues,
  lead,
  offline,
  open,
}: {
  m: Milestone;
  status: string;
  /** QA-05: who looks after it, or null for nobody. */
  owner: string | null;
  last: boolean;
  act: boolean;
  /** Raising an issue too: not while the job waits for handover. */
  issues: boolean;
  /** Only the first milestone that waits has the filled Confirm. */
  lead: boolean;
  offline: boolean;
  open: (act?: 'confirm' | 'issue') => void;
}) {
  const moved = m.slip.moves > 0 || m.due_date !== m.planned_date;
  const done = m.status === 'confirmed';
  // 095 V5: the stage being worked on gets an emphasised ring, so the eye lands on where the job
  // is now; a confirmed stage is filled and a planned one is a plain ring.
  const active = m.status === 'submitted' || m.status === 'in_progress';
  const pill = m.status === 'submitted' && act ? JOB.pillWaitingYou : status;
  const facts = [
    m.agreed_amount_paise !== null
      ? `${MILESTONE.agreedAmount} ${inr(m.agreed_amount_paise)}`
      : null,
    m.status === 'submitted' && m.submitted_at
      ? JOB.submittedOn(recordDay(m.submitted_at))
      : MILESTONE.planned(m.due_date),
    moved ? JOB.movedFrom(m.planned_date, m.due_date, m.last_move_reason) : null,
    moved ? JOB.movedTimes(Math.max(m.slip.moves, 1), m.slip.days) : null,
    owner,
    status,
  ].filter((t): t is string => !!t);
  return (
    <View style={styles.row} testID={`milestone-row-${m.seq}`}>
      <View style={styles.rail}>
        {/* 095 V5 (corrected CC-05): the active dot is an outlined ring inside a soft halo, not a
            solid fill. The halo is a ring behind the dot, so the dot keeps its own size. */}
        <View style={!done && active ? styles.halo : undefined}>
          <View
            style={[styles.dot, done && styles.dotDone, !done && active && styles.dotActive]}
            testID={`milestone-dot-${m.seq}`}
          />
        </View>
        {last ? null : <View style={styles.line} />}
      </View>
      <View style={[styles.cardWrap, last && styles.cardLast]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${m.title}. ${facts.join('. ')}`}
          onPress={() => open()}
          style={({ pressed }) => [styles.card, pressed && styles.pressed]}
          testID={`milestone-open-${m.seq}`}
        >
          <View style={styles.rowTop}>
            <Text variant="label" style={styles.stageTitle}>
              {m.title}
            </Text>
            <MilestonePill status={m.status} label={pill} />
          </View>
          {m.agreed_amount_paise !== null ? (
            <Text variant="body">{`${MILESTONE.agreedAmount} ${inr(m.agreed_amount_paise)}`}</Text>
          ) : null}
          {m.status === 'submitted' && m.submitted_at ? (
            <Text variant="caption" tone="secondary">
              {JOB.submittedOn(recordDay(m.submitted_at))}
            </Text>
          ) : (
            <Text variant="body">{MILESTONE.planned(m.due_date)}</Text>
          )}
          {owner ? (
            <Text variant="caption" tone="secondary" testID={`milestone-owner-${m.seq}`}>
              {owner}
            </Text>
          ) : null}
          {moved ? (
            <View style={styles.moved} testID={`milestone-moved-${m.seq}`}>
              <Icon name="schedule" size={size.iconSm} color={color.textSecondary} />
              <Text variant="small" tone="secondary" style={styles.flex}>
                {`${JOB.movedFrom(m.planned_date, m.due_date, m.last_move_reason)} ${JOB.movedTimes(
                  Math.max(m.slip.moves, 1),
                  m.slip.days,
                )}`}
              </Text>
            </View>
          ) : null}
        </Pressable>
        {act ? (
          <View style={styles.actionsBox}>
            <View style={styles.actions}>
              {issues ? (
                <View style={styles.wider}>
                  <Button
                    label={JOB.raiseIssue}
                    variant="secondary"
                    size="md"
                    disabled={offline}
                    onPress={() => open('issue')}
                    testID={`milestone-raise-${m.seq}`}
                  />
                </View>
              ) : null}
              <View style={styles.flex}>
                <Button
                  label={JOB.confirm}
                  variant={lead ? 'primary' : 'secondary'}
                  size="md"
                  disabled={offline}
                  onPress={() => open('confirm')}
                  testID={`milestone-confirm-${m.seq}`}
                />
              </View>
            </View>
            {offline ? (
              <Text variant="caption" tone="secondary" testID={`milestone-offline-${m.seq}`}>
                {JOB.needsConnection}
              </Text>
            ) : null}
          </View>
        ) : null}
      </View>
    </View>
  );
}

/** Loading (104): blocks shaped like the total, the counts and three milestones. */
function MilestonesSkeleton() {
  const bone = (w: `${number}%`, h: number) => (
    <View style={[styles.bone, { width: w, height: h }]} />
  );
  return (
    <View
      style={styles.scroll}
      accessible
      accessibilityLabel={MILESTONE.loading}
      accessibilityState={{ busy: true }}
      testID="milestones-loading"
    >
      {bone('30%', space[12])}
      <View style={styles.gap8} />
      {bone('55%', space[24])}
      <View style={[styles.chips, styles.gap8]}>
        {bone('35%', space[24])}
        {bone('22%', space[24])}
      </View>
      <View style={styles.timeline}>
        {[0, 1, 2].map((i) => (
          <View key={i} style={styles.row}>
            <View style={styles.rail}>
              <View style={styles.dot} />
              {i < 2 ? <View style={styles.line} /> : null}
            </View>
            <View style={[styles.cardWrap, i === 2 && styles.cardLast]}>
              <View style={styles.card}>
                <View style={styles.rowTop}>
                  {bone('55%', space[16])}
                  <View style={styles.flex} />
                  {bone('25%', space[20])}
                </View>
                {/* 104 V4 to V6: each card has the shape of the real one it stands for, so the
                    screen does not jump when the content arrives. Card 1 is the one with actions,
                    card 2 carries a divider and its moved line, card 3 is the plain one. */}
                {bone('60%', space[12])}
                {i === 0 ? bone('75%', space[12]) : null}
                {i === 0 ? (
                  <View style={styles.actions}>
                    <View style={[styles.flex, styles.bone, { height: space[40] }]} />
                    <View style={[styles.flex, styles.bone, { height: space[40] }]} />
                  </View>
                ) : null}
                {i === 1 ? (
                  <>
                    <View style={styles.boneRule} />
                    {bone('70%', space[12])}
                    {bone('45%', space[12])}
                  </>
                ) : null}
              </View>
            </View>
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: color.bgPage },
  center: { flex: 1, justifyContent: 'center', padding: size.gutter },
  scroll: { paddingHorizontal: size.gutter, paddingTop: space[16], paddingBottom: space[32] },
  block: { marginTop: space[16] },
  gap8: { marginTop: space[8] },
  flex: { flex: 1, minWidth: 0 },
  // The longer of the two labels stays on one line.
  wider: { flex: 1.5 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8], marginTop: space[12] },
  timeline: { marginTop: space[20] },
  row: { flexDirection: 'row', gap: space[8] },
  rail: { width: space[16], alignItems: 'center' },
  dot: {
    width: space[12],
    height: space[12],
    marginTop: space[20],
    borderRadius: radius.round,
    borderWidth: size.hairline * 2,
    borderColor: color.actionPrimary,
    backgroundColor: color.bgPage,
  },
  dotDone: { backgroundColor: color.actionPrimary },
  // Its space above is on the halo, so the halo stays round and centred on the dot.
  dotActive: { borderWidth: space[4], width: space[16], height: space[16], marginTop: 0 },
  halo: {
    borderRadius: radius.round,
    backgroundColor: color.surfaceRaised,
    padding: space[4],
    marginTop: space[12],
  },
  line: { flex: 1, width: size.hairline * 2, backgroundColor: color.borderSubtle },
  boneRule: {
    height: size.hairline,
    backgroundColor: color.borderSubtle,
    marginVertical: space[4],
  },
  cardWrap: {
    flex: 1,
    minWidth: 0,
    paddingBottom: space[16],
    borderBottomWidth: size.hairline,
    borderBottomColor: color.borderSubtle,
  },
  cardLast: { borderBottomWidth: 0 },
  card: {
    gap: space[4],
    paddingTop: space[16],
  },
  pressed: { backgroundColor: color.bgSunken },
  // A long state pill goes under the title, so large text never squeezes the title to letters.
  rowTop: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', gap: space[8] },
  stageTitle: { flexGrow: 1, flexShrink: 1, minWidth: '40%' },
  moved: {
    flexDirection: 'row',
    gap: space[8],
    marginTop: space[8],
    paddingTop: space[8],
    borderTopWidth: size.hairline,
    borderTopColor: color.borderSubtle,
  },
  actionsBox: { gap: space[8], marginTop: space[8] },
  actions: { flexDirection: 'row', gap: space[8] },
  bone: { backgroundColor: color.bgSunken, borderRadius: radius.xs },
});

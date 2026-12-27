import {
  JOB_START_WORDS as J,
  QUOTE_WORDS as Q,
  SITE_VISIT_STEP_PREFIX,
  type Milestone,
  type StartChecklist,
  type StartChecklistKey,
} from '@tatva/contracts';
import { router } from 'expo-router';
import { useState } from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import { ApiError } from '@/lib/api';
import { useIsOffline } from '@/lib/connection';
import { useLoad } from '@/lib/design';
import { jobStartHead } from '@/lib/job-start-head';
import { inr } from '@/lib/project-record';
import { jobHref, projectHref } from '@/lib/project-routes';
import { permission, requestPermission } from '@/lib/push';
import { quoteApi } from '@/lib/quotes';
import { useReloadOnReturn } from '@/lib/reload-on-return';
import { color, size, space } from '@/theme';
import { Button } from '../Button';
import { ListRow } from '../Display';
import { BottomSheet } from '../Overlays';
import { homeProjectApi, stepError, TEAM_APP } from '../plans/HomeProjectScreen';
import { milestoneApi } from '../project-record/milestone-api';
import { dateInWords, MILESTONE } from '../project-record/milestone-copy';
import { MilestonePill } from '../project-record/MilestoneParts';
import { PushedScreen } from '../PushedScreen';
import { DeniedPanel, ErrorState, OfflineLine, Skeleton } from '../states/StateKit';
import { Text } from '../Text';
import { TextField } from '../TextField';
import { DatesSheet, LinkProjectSheet } from './JobStartSheets';

/** A project step's title holds 120 characters; the note is what is left after its first words. */
const NOTE_MAX = 120 - SITE_VISIT_STEP_PREFIX.length;

/** One status in words, from the homeowner's side. */
const statusOf = (m: Milestone) =>
  m.status === 'submitted' ? MILESTONE.status.submittedHome : MILESTONE.status[m.status];

/**
 * INT-06 FR-3 (switch `mvx_job_start`): what was agreed, the dates and amounts of its milestones,
 * who is on the job, and four first things to do. A tick is a record found, never a box typed.
 */
export function JobStartedScreen({ id }: { id: string }) {
  const offline = useIsOffline();
  const start = useLoad(() => quoteApi.checklist(id), `js:${id}`);
  const stages = useLoad(() => milestoneApi.peek(id), `js-m:${id}`);
  useReloadOnReturn(() => {
    start.reload();
    stages.reload();
  });
  const back = () => (router.canGoBack() ? router.back() : router.replace(jobHref(id)));
  if (!start.data) {
    const e = start.error;
    const state = e instanceof ApiError ? e : null;
    const head = jobStartHead.of(id);
    return (
      <PushedScreen title={state?.code === 'PROJECT_STATE' ? J.waiting : J.title} onBack={back}>
        {!e ? (
          <>
            {head ? (
              <View style={styles.part} testID="job-started-head">
                <Text variant="small" tone="secondary">
                  {Q.number(head.quoteNumber, head.version)}
                </Text>
                <Text variant="title2">{J.agreed(head.total)}</Text>
              </View>
            ) : null}
            <Skeleton preset="lines" lines={head ? 6 : 8} />
          </>
        ) : state?.code === 'PROJECT_STATE' ? (
          <>
            <Text variant="body">{J.waitingBody}</Text>
            <Button label={J.openJob} onPress={() => router.replace(jobHref(id))} />
          </>
        ) : state && (state.status === 404 || state.status === 403) ? (
          <DeniedPanel onBack={back} />
        ) : (
          <ErrorState title={J.title} message={J.failed} onRetry={start.reload} />
        )}
      </PushedScreen>
    );
  }
  const s = start.data;
  const list = (stages.data?.data ?? []).filter((m) => m.status !== 'withdrawn');
  return (
    <PushedScreen
      title={J.title}
      onBack={back}
      banner={
        offline ? (
          <OfflineLine title={TEAM_APP.offlineTitle} message={TEAM_APP.offlineBody} />
        ) : undefined
      }
      footer={<Button label={J.openJob} onPress={() => router.replace(jobHref(id))} />}
    >
      <View style={styles.part} testID="job-started">
        <Text variant="small" tone="secondary">
          {Q.number(s.quote_number, s.version)}
        </Text>
        <Text variant="title2">{J.agreed(s.total.display)}</Text>
        {s.option ? (
          <Text variant="body">{Q.acceptOption(s.option.title, s.option.total.display)}</Text>
        ) : null}
      </View>
      {s.show ? (
        <Checklist
          key={s.items.map((i) => i.done).join()}
          s={s}
          stages={stages.data ? list : null}
          onStages={stages.reload}
          offline={offline}
          onChange={start.setData}
          onReload={start.reload}
        />
      ) : null}
      <View style={[styles.part, styles.edge]}>
        <Text variant="title3" accessibilityRole="header">
          {Q.milestones}
        </Text>
        {stages.error && !stages.data ? (
          <ErrorState title={Q.milestones} message={J.failed} onRetry={stages.reload} />
        ) : !stages.data ? (
          <Skeleton preset="lines" lines={4} />
        ) : (
          list.map((m, i) => (
            <View
              key={m.id}
              style={styles.stage}
              accessible
              accessibilityLabel={[
                J.milestone(i + 1, list.length, m.title, dateInWords(m.due_date), statusOf(m)),
                m.agreed_amount_paise === null ? null : inr(m.agreed_amount_paise),
              ]
                .filter(Boolean)
                .join(', ')}
            >
              <Text variant="label">{m.title}</Text>
              <Text variant="small" tone="secondary">
                {dateInWords(m.due_date)}
              </Text>
              {m.agreed_amount_paise === null ? null : (
                <Text variant="small">{inr(m.agreed_amount_paise)}</Text>
              )}
              <MilestonePill status={m.status} label={statusOf(m)} />
            </View>
          ))
        )}
        {s.unstaged ? <Text variant="small">{Q.unstaged(s.unstaged.display)}</Text> : null}
        <Text variant="small" tone="secondary">
          {Q.milestonesNote}
        </Text>
      </View>
      <View style={[styles.part, styles.edge]}>
        <Text variant="title3" accessibilityRole="header">
          {J.people}
        </Text>
        {s.people.map((p) => (
          <Text key={p.role} variant="body">
            {p.role === 'you' ? J.you : `${p.name}, ${J.professional.toLowerCase()}`}
          </Text>
        ))}
      </View>
    </PushedScreen>
  );
}

function Checklist({
  s,
  stages,
  onStages,
  offline,
  onChange,
  onReload,
}: {
  s: StartChecklist;
  /** The job's milestones; null until they are read. */
  stages: readonly Milestone[] | null;
  onStages: () => void;
  offline: boolean;
  onChange: (next: StartChecklist) => void;
  onReload: () => void;
}) {
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sheet, setSheet] = useState<'link' | 'dates' | null>(null);
  const home = s.home_project_id;
  const run = async (work: () => Promise<unknown>, words: (e: unknown) => string) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (e) {
      setError(words(e));
    } finally {
      setBusy(false);
    }
  };
  const act = (key: StartChecklistKey) => {
    switch (key) {
      case 'confirm_start_date':
        return setSheet('dates');
      case 'site_visit_note':
        return home ? setNote('') : setSheet('link');
      case 'invite_family':
        return home ? router.push(projectHref(home, { view: 'people' })) : setSheet('link');
      case 'set_reminders':
        return void run(
          async () => {
            // Only a phone that will not ask again is sent to its settings. Saying "not now" is an
            // answer, and the row stays to do.
            if ((await permission()).status === 'denied') await Linking.openSettings();
            else await requestPermission();
            onReload();
          },
          () => J.failed,
        );
    }
  };
  const saveNote = () =>
    run(async () => {
      await homeProjectApi.addStep(home!, { title: `${SITE_VISIT_STEP_PREFIX}${note!.trim()}` });
      setNote(null);
      onReload();
    }, stepError);
  return (
    <View style={[styles.part, styles.edge]} testID="start-checklist">
      <View style={styles.head}>
        <Text variant="title3" accessibilityRole="header">
          {J.checklist}
        </Text>
        <Text variant="small" tone="secondary">
          {J.progress(s.items.filter((i) => i.done).length, s.items.length)}
        </Text>
      </View>
      {s.items.map((i) => {
        // A job on no project has nowhere to keep a note or invite family to: the row asks for one.
        const needsHome =
          home === null && (i.key === 'site_visit_note' || i.key === 'invite_family');
        const can =
          !i.done && !offline && !busy && (i.key !== 'confirm_start_date' || stages !== null);
        const open = needsHome ? J.linkFirst : J.open;
        return (
          <ListRow
            key={i.key}
            icon={i.done ? 'status-success' : 'status-not-started'}
            title={i.label}
            supporting={i.done ? J.done : offline ? J.offline : open}
            accessibilityLabel={`${i.label}. ${i.done ? J.done : open}`}
            onPress={can ? () => act(i.key) : undefined}
            testID={`start-${i.key}`}
          />
        );
      })}
      {error && note === null ? (
        <Text variant="small" tone="danger" accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}
      <Button
        label={J.hide}
        variant="tertiary"
        disabled={offline || busy}
        onPress={() =>
          void run(
            async () => onChange(await quoteApi.hideChecklist(s.job_id)),
            () => J.failed,
          )
        }
        testID="start-hide"
      />
      <Text variant="caption" tone="tertiary">
        {J.hideHelp}
      </Text>
      {sheet === 'link' ? (
        <LinkProjectSheet
          jobId={s.job_id}
          offline={offline}
          onClose={() => setSheet(null)}
          onLinked={(next) => {
            setSheet(null);
            onChange(next);
          }}
        />
      ) : null}
      {sheet === 'dates' && stages ? (
        <DatesSheet
          jobId={s.job_id}
          stages={stages}
          offline={offline}
          onClose={() => setSheet(null)}
          onStale={onStages}
          onConfirmed={(next) => {
            setSheet(null);
            onChange(next);
          }}
        />
      ) : null}
      <BottomSheet
        visible={note !== null}
        onClose={() => {
          setNote(null);
          setError(null);
        }}
        title={J.note}
        dismissible={!busy}
      >
        <View style={styles.sheet}>
          <TextField
            label={J.note}
            helper={J.noteHelp}
            value={note ?? ''}
            onChangeText={setNote}
            maxLength={NOTE_MAX}
            multiline
            error={error ?? undefined}
            testID="visit-note"
          />
          <Button
            label={J.noteSave}
            loading={busy}
            loadingLabel={J.noteSaving}
            disabled={offline || !note?.trim()}
            reason={offline ? J.offline : undefined}
            onPress={() => void saveNote()}
            testID="visit-note-save"
          />
        </View>
      </BottomSheet>
    </View>
  );
}

const styles = StyleSheet.create({
  part: { gap: space[8] },
  edge: {
    paddingTop: space[16],
    borderTopWidth: size.hairline,
    borderTopColor: color.borderSubtle,
  },
  head: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', gap: space[8] },
  stage: { gap: space[4], paddingVertical: space[8], alignItems: 'flex-start' },
  sheet: { gap: space[16] },
});

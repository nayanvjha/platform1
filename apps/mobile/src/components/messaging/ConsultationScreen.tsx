import {
  ASK_CONCEPT_COPY,
  CONSULTATION_CONCEPTS_MAX,
  CONSULTATION_MESSAGE_MAX,
  ProfessionalProfile,
  withConceptNote,
  type ConsultationWindow,
  type SpineProject,
  consultationPartFor,
} from '@tatva/contracts';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { containsPhoneNumber, IdempotencyKeys, notesAsMessage } from '@tatva/core';
import { useAskConcept } from '@/lib/ask-concept';
import { useAuth } from '@/lib/auth';
import { commentsApi } from '@/lib/canvas/comments';
import { useFeatures } from '@/lib/features';
import { discoverHref } from '@/lib/nav-v3';
import { discoveryApi, useLocalities, usePublicRead } from '@/lib/discovery';
import {
  BUDGET_OPTIONS,
  CONSULT_COPY as C,
  consultationApi,
  consultationDrafts,
  consultationIssues,
  consultationOn,
  consultationProblem,
  EMPTY_DRAFT,
  formPrefill,
  MODE_OPTIONS,
  partOptions,
  projectProblem,
  ROOM_OPTIONS,
  TIMELINE_OPTIONS,
  windowLabel,
  type ConsultationDraft,
  type PrefillField,
} from '@/lib/consultation';
import {
  conceptBody,
  enquiryConceptsOn,
  enquiryShareOn,
  shareBody,
  willSeeLines,
} from '@/lib/enquiry-share';
import type { ShareChoice, ShareOptions } from '@/lib/enquiry-share';
import { enquiryProblem, phoneNotice } from '@/lib/messaging';
import { ProjectChip } from '@/components/projects/ProjectChip';
import {
  forgetProjectContext,
  keptOwnProject,
  projectContextOn,
  readOwnProject,
  useProjectContext,
} from '@/lib/project-context';
import { OwnsOfflineNotice } from '@/lib/screen-offline';
import { signInFlow } from '@/lib/sign-in-flow';
import { useAfterFirstFrame } from '@/lib/use-after-first-frame';
import { space } from '@/theme';
import { Button } from '../Button';
import { Checkbox } from '../Choice';
import { Dialog, useToast } from '../Overlays';
import { PushedScreen } from '../PushedScreen';
import { RevealOn } from '../RevealOn';
import { RoleSwitchSheet } from '../RoleSwitchSheet';
import { Select } from '../Select';
import { Banner, ErrorState, Skeleton, useOffline } from '../States';
import { Text } from '../Text';
import { TextField } from '../TextField';
import { PROFILE, repliesIn, firstName as firstOf } from '../discovery/copy';
import { ENQUIRY } from './copy';
import { DayChoice } from './DayChoice';
import { ProjectShareBlock } from './EnquiryScreen';
import { PhoneNumberNotice } from './PhoneNumberNotice';
import { ProjectShareSheet, WillSeeBox } from './ProjectShareSheet';

const keys = new IdempotencyKeys();
/** Past this the form opens without the project's answers, and they fill in when they come. */
const PROJECT_WAIT_MS = 1500;
const MESSAGE_MAX = CONSULTATION_MESSAGE_MAX;

/**
 * HZ-09 SCR-55: the consultation request. Room, size, budget, timeline, pincode, how to meet, up to
 * three times and a short message. Sends as the first message of the one conversation with the
 * professional, then opens it. Shows the professional's typical reply time first, or "New to Tatva".
 * What the project already holds is filled in and marked (FR-2, `mvx_project_context`); an answer given
 * here always wins, and what came from the project is not kept with the unsent answers.
 * The request is linked to the member's own project (only they see the link). A board, a plan or the
 * brief goes with it only when ticked, behind `enquiry_project_share`; nothing starts ticked. A Tatva
 * AI concept is one more tick; one brought along from "Ask a professional" starts ticked (AI-12
 * FR-9). The project keeps the answers only with "Update my project too". The answers stay on the phone until sent, through a lost connection, a restart or a guest's sign-in.
 * Behind `mvx_consultation`; the server answers 404 while it is off.
 */
// TODO(UX-03): replace the local states with the shared states kit.
export function ConsultationScreen({
  slug,
  projectId,
  conceptId,
  notesFrom,
}: {
  slug: string;
  projectId?: string;
  /** AI-12 FR-9: the Tatva AI picture "Ask a professional" was pressed on. */
  conceptId?: string;
  /** The moodboard whose notes start the message (MB-07 FR-6). Only the words go with it. */
  notesFrom?: string;
}) {
  const features = useFeatures();
  const on = consultationOn(features);
  const { state } = useAuth();
  const me = state.kind === 'signed_in' ? state.me : null;
  const offline = useOffline();
  const toast = useToast();
  /** The fields below the screen come a frame after the page. */
  const whole = useAfterFirstFrame();
  const read = usePublicRead(
    `profile:${slug}`,
    () => discoveryApi.profile(slug, 'SCR-55'),
    ProfessionalProfile,
  );
  const p = read.data;
  const [form, setForm] = useState<ConsultationDraft>(EMPTY_DRAFT);
  const { mode, windows, message } = form;
  /** Fields answered here, an emptied one included: the project never fills them again. */
  const [answered, setAnswered] = useState<ReadonlySet<string>>(new Set());
  const [restored, setRestored] = useState(false);
  /** The unsent answers have been looked for, and are in the form if there were any. */
  const [draftRead, setDraftRead] = useState(false);
  const touched = useRef(false);
  const [day, setDay] = useState<string | null>(null);
  /** Times added here: the day starts empty again after each one, and only then. */
  const [added, setAdded] = useState(0);
  const [pickedPart, setPart] = useState<ConsultationWindow['part']>('morning');
  // A part of today that is over gives way to the next one.
  const part = day ? consultationPartFor(day, pickedPart) : pickedPart;
  const [tried, setTried] = useState(false);
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [dialog, setDialog] = useState<null | 'phone' | 'role' | 'roles'>(null);
  const shareOn = enquiryShareOn(features) && me !== null;
  const [shared, setShared] = useState<{ options: ShareOptions; choice: ShareChoice } | null>(null);
  // A concept is one version of a room design, sent with the existing room design sharing.
  const conceptsOn = shareOn && enquiryConceptsOn(features);
  // FR-2: never on by itself, and not kept with the answers. The tick is for one project, by id.
  const [updateFor, setUpdateFor] = useState<string | null>(null);
  const [shareSheet, setShareSheet] = useState<null | 'project' | 'items'>(null);

  // AI-12 FR-9: the concept comes attached, with its note already in the message.
  const noted = useRef(false);
  const note = (attached: boolean) => {
    if (attached === noted.current) return;
    noted.current = attached;
    setForm((was) => ({ ...was, message: withConceptNote(was.message, attached) }));
  };
  const asked = useAskConcept(conceptId, conceptsOn, (attached) => {
    setShared(attached);
    note(true);
  });
  const changeShare = (next: { options: ShareOptions; choice: ShareChoice } | null) => {
    setShared(next);
    if (!next || next.choice.conceptIds.length === 0) note(false);
  };

  // The unsent answers for this professional, unless something was already typed here. Kept per
  // account, so they are looked for again once a cold start knows who is signed in.
  const account = me?.id;
  useEffect(() => {
    let live = true;
    void consultationDrafts.read(slug).then((d) => {
      if (!live) return;
      if (d && !touched.current) {
        setForm(noted.current ? { ...d, message: withConceptNote(d.message, true) } : d);
        setRestored(true);
      }
      setDraftRead(true);
    });
    return () => {
      live = false;
    };
  }, [slug, account]);
  // MB-07 FR-6: the notes of the moodboard this was opened from. They fill an empty message; a
  // message that is already there is the member's, so the notes only offer to take its place.
  const [notes, setNotes] = useState<ReturnType<typeof notesAsMessage> | 'failed' | null>(null);
  const [notesTry, setNotesTry] = useState(0);
  useEffect(() => {
    if (!on || !account || !notesFrom || !draftRead) return;
    let live = true;
    commentsApi.notes(notesFrom).then(
      (r) => {
        if (!live) return;
        const got = notesAsMessage(
          r.lines.map((l) => l.line),
          MESSAGE_MAX,
        );
        setNotes(got);
        setForm((was) => {
          if (was.message.trim() || !got.text) return was;
          const now = { ...was, message: got.text };
          consultationDrafts.write(slug, now);
          return now;
        });
      },
      () => live && setNotes('failed'),
    );
    return () => {
      live = false;
    };
  }, [on, account, notesFrom, draftRead, notesTry, slug]);
  const fromNotes = notes && notes !== 'failed' && notes.text ? notes : null;
  const set = (next: Partial<ConsultationDraft>) => {
    touched.current = true;
    setAnswered((was) => new Set([...was, ...Object.keys(next)]));
    setRestored(false);
    const now = { ...form, ...next };
    setForm(now);
    // The note belongs to the attached concept, which is not kept with the answers.
    consultationDrafts.write(
      slug,
      noted.current ? { ...now, message: withConceptNote(now.message, false) } : now,
    );
  };

  // The request is linked to the member's own project (the one asked for, else the most recently
  // active one they can edit).
  const [linked, setLinked] = useState<SpineProject | null>(() =>
    on && me !== null ? keptOwnProject(projectId) : null,
  );
  const [looked, setLooked] = useState(linked !== null);
  const signedIn = me !== null;
  useEffect(() => {
    if (!on || !signedIn) return;
    let live = true;
    readOwnProject(projectId)
      .then((own) => {
        if (live) setLinked(own);
      })
      .catch(() => undefined)
      .finally(() => {
        if (live) setLooked(true);
      });
    return () => {
      live = false;
    };
  }, [on, signedIn, projectId]);
  // The form waits this long for the project, so its fields arrive filled in and nothing jumps.
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setWaited(true), PROJECT_WAIT_MS);
    return () => clearTimeout(t);
  }, []);

  const name = p?.display_name ?? '';
  const replies = p ? repliesIn(p.first_reply_median_s) : null;

  const addWindow = () => {
    if (!day || windows.length >= 3) return;
    const w = { date: day, part };
    if (windows.some((x) => x.date === w.date && x.part === w.part)) return;
    set({ windows: [...windows, w] });
    setDay(null);
    setAdded((n) => n + 1);
  };

  const share = shareOn && shared ? shareBody(shared.options, shared.choice) : null;
  const projectShare =
    share && (share.brief || share.board_ids.length || share.plan_ids.length) ? share : null;
  const concepts = conceptsOn && shared ? conceptBody(shared.options, shared.choice) : [];
  const sharing = projectShare !== null || concepts.length > 0;
  /** The project the request is linked to: the one things are shared from, else the member's own. */
  const project =
    sharing && shared ? { id: shared.options.projectId, name: shared.options.projectName } : linked;
  // Another project behind the request starts unticked, and coming back does not tick it again.
  if (updateFor !== null && updateFor !== project?.id) setUpdateFor(null);
  const updateProject = project !== null && updateFor === project.id;

  // FR-2: the project's own answers under what was typed here.
  const context = useProjectContext(
    on && signedIn && projectContextOn(features) ? (project?.id ?? null) : null,
  );
  const known = formPrefill(context.status === 'ready' ? context.context : null, form.room);
  const fromProject = (k: PrefillField) => !form[k] && !answered.has(k) && known[k] !== undefined;
  const filled = (k: PrefillField) => (fromProject(k) ? known[k]! : (form[k] ?? ''));
  const tag = (k: PrefillField) => (fromProject(k) ? C.fromProject : undefined);
  const room = filled('room') || null;
  const area = filled('area');
  const budget = filled('budget') || null;
  const timeline = filled('timeline') || null;
  const pincode = filled('pincode');
  const places = useLocalities();
  // An area that is no longer listed is not shown, so it is not sent either.
  const place = places.value?.find((l) => l.id === filled('locality')) ?? null;
  const anyFilled = (['room', 'area', 'budget', 'timeline', 'pincode'] as const).some(fromProject);
  /** The first thing missing when Send was pressed: the page goes there. */
  const [missing, setMissing] = useState({ first: '', press: 0 });
  const pressOn = (issue: string) => (missing.first === issue ? missing.press : 0);
  const issues = consultationIssues({ room, budget, timeline, area, pincode });
  // The project's answers are still on their way: Send waits for them, unless nothing is missing.
  const filling =
    issues.length > 0 &&
    on &&
    signedIn &&
    !offline &&
    projectContextOn(features) &&
    (!looked || context.status === 'loading');
  const settling = filling && !waited && answered.size === 0;
  /** The project is known before the profile: the filled form shows, and Send waits for the profile. */
  const filledFirst = anyFilled && !settling;

  const send = async (skipNotice = false) => {
    setTried(true);
    if (issues[0]) setMissing((m) => ({ first: issues[0]!, press: m.press + 1 }));
    if (!p || issues.length > 0 || sending) return;
    if (!me) {
      // FR-8: sign in, then back here with the answers kept (in memory, on this phone).
      consultationDrafts.holdForSignIn(slug, form);
      signInFlow.startGated(
        PROFILE.signInContext(firstOf(name)),
        `/messages/consultation/${slug}${conceptId ? `?concept=${conceptId}` : ''}`,
      );
      router.push('/sign-in');
      return;
    }
    if (me.active_role === 'professional') {
      setDialog('role');
      return;
    }
    if (!skipNotice && containsPhoneNumber(message) && !(await phoneNotice.seen(slug))) {
      setDialog('phone');
      return;
    }
    const body = {
      professional_id: p.id,
      ...(project ? { home_project_id: project.id } : {}),
      room_type: room as never,
      ...(area.trim() ? { area_sqft: Number(area) } : {}),
      budget_band: budget as never,
      timeline: timeline as never,
      ...(place ? { locality_id: place.id } : {}),
      ...(pincode.trim() ? { pincode: pincode.trim() } : {}),
      mode: mode as never,
      windows,
      ...(message.trim() ? { message: message.trim() } : {}),
      ...(projectShare ? { project_share: projectShare } : {}),
      ...(concepts.length ? { concept_version_ids: concepts } : {}),
      ...(project && updateProject ? { update_project: true } : {}),
    };
    // One key per set of answers, so a second tap or a retry is the same request.
    const action = JSON.stringify([slug, body]);
    setSending(true);
    setProblem(null);
    try {
      const created = await consultationApi.create(
        { ...body, client_msg_id: keys.keyFor(`${action}#msg`) },
        keys.keyFor(action),
      );
      keys.release(action);
      keys.release(`${action}#msg`);
      consultationDrafts.clear(slug);
      if (project && updateProject) forgetProjectContext(project.id);
      toast(C.sentToast(replies));
      router.replace({
        pathname: '/messages/[id]',
        params: { id: created.conversation.id, from: 'SCR-55' },
      });
    } catch (err) {
      const why = enquiryProblem(err);
      if (why.kind === 'role') setDialog('role');
      else setProblem(projectProblem(err) ?? consultationProblem(why));
    } finally {
      setSending(false);
    }
  };

  return (
    <PushedScreen
      title={C.title}
      subtitle={name ? `To ${firstOf(name)}` : undefined}
      banner={
        offline ? (
          <>
            <OwnsOfflineNotice />
            <Banner tone="info" title={C.offline} />
          </>
        ) : undefined
      }
      footer={
        !on || (!p && read.status !== 'loading') ? undefined : (
          <Button
            label={C.send}
            loading={sending || filling}
            disabled={offline || !p}
            reason={offline ? C.offline : undefined}
            onPress={() => void send()}
            testID="consultation-send"
          />
        )
      }
    >
      {!on ? (
        <ErrorState
          variant="not-available"
          title="Not available yet"
          message="Consultation requests are not switched on for your account."
        />
      ) : !p && read.status === 'not_found' ? (
        // An old link, or someone who left: one answer for every reason, as on the profile.
        <ErrorState
          variant="not-available"
          title={PROFILE.goneTitle}
          message={PROFILE.goneBody}
          action={
            <Button label={PROFILE.backToDiscover} onPress={() => router.replace(discoverHref())} />
          }
        />
      ) : !p && read.status === 'failed' ? (
        <ErrorState
          variant="page"
          title={PROFILE.failed}
          message={PROFILE.failedBody}
          onRetry={read.retry}
        />
      ) : settling || (!p && !filledFirst) ? (
        <Skeleton preset="card" />
      ) : (
        <View style={styles.column}>
          {p?.is_sample ? <Banner tone="warning" title={PROFILE.sampleNote} /> : null}
          {p?.is_sample ? null : p ? (
            <Text variant="small" tone="secondary" testID="consultation-reply">
              {replies ?? C.newToTatva}
            </Text>
          ) : (
            // Its line is held from the first frame, so the form below never moves down (26 Dec 2026).
            <Text variant="small" accessibilityLabel="Loading" testID="consultation-reply-wait">
              {' '}
            </Text>
          )}
          {signedIn && looked ? <ProjectChip projectId={project?.id ?? null} /> : null}
          {restored ? (
            <Text variant="small" tone="secondary">
              {C.restored}
            </Text>
          ) : null}
          {linked && !sharing ? (
            <Text variant="small" tone="secondary" testID="consultation-project">
              {C.forProject(linked.name)}
            </Text>
          ) : null}
          {anyFilled ? (
            <Text variant="small" tone="secondary">
              {C.prefilled}
            </Text>
          ) : null}
          {problem ? <Banner tone="warning" title={problem} /> : null}
          <RevealOn press={pressOn(C.needRoom)}>
            <Select
              label={C.room}
              value={room}
              options={ROOM_OPTIONS}
              onChange={(v) => set({ room: v })}
              helper={tag('room')}
              error={tried && !room ? C.needRoom : null}
            />
          </RevealOn>
          <RevealOn press={pressOn(C.badArea)}>
            <TextField
              label={C.area}
              value={area}
              onChangeText={(v) => set({ area: v.replace(/[^0-9]/g, '').slice(0, 6) })}
              keyboardType="number-pad"
              optional
              helper={tag('area')}
              error={tried && issues.includes(C.badArea) ? C.badArea : null}
            />
          </RevealOn>
          <RevealOn press={pressOn(C.needBudget)}>
            <Select
              label={C.budget}
              value={budget}
              options={BUDGET_OPTIONS}
              onChange={(v) => set({ budget: v })}
              helper={tag('budget')}
              error={tried && !budget ? C.needBudget : null}
            />
          </RevealOn>
          <RevealOn press={pressOn(C.needTimeline)}>
            <Select
              label={C.timeline}
              value={timeline}
              options={TIMELINE_OPTIONS}
              onChange={(v) => set({ timeline: v })}
              helper={tag('timeline')}
              error={tried && !timeline ? C.needTimeline : null}
            />
          </RevealOn>
          {places.value && places.value.length > 0 ? (
            <Select
              label={C.locality}
              value={place?.id ?? null}
              options={[
                { value: '', label: C.noLocality },
                ...places.value.map((l) => ({ value: l.id, label: l.name })),
              ]}
              onChange={(v) => set({ locality: v })}
              helper={place ? tag('locality') : undefined}
              optional
            />
          ) : null}
          <RevealOn press={pressOn(C.badPincode)}>
            <TextField
              label={C.pincode}
              value={pincode}
              onChangeText={(v) => set({ pincode: v.replace(/[^0-9]/g, '').slice(0, 6) })}
              keyboardType="number-pad"
              optional
              helper={tag('pincode')}
              error={tried && issues.includes(C.badPincode) ? C.badPincode : null}
            />
          </RevealOn>
          {project ? (
            <Checkbox
              label={C.updateProject}
              description={C.updateProjectHelper(project.name)}
              checked={updateProject}
              onChange={(on) => setUpdateFor(on ? project.id : null)}
            />
          ) : null}
          {whole ? (
            <>
              <Select
                label={C.mode}
                value={mode}
                options={MODE_OPTIONS}
                onChange={(v) => set({ mode: v ?? EMPTY_DRAFT.mode })}
              />
              <View style={styles.times}>
                <Text variant="label" accessibilityRole="header">
                  {C.times}
                </Text>
                <Text variant="small" tone="secondary">
                  {C.timesHelper}
                </Text>
                {windows.map((w) => (
                  <View key={`${w.date}-${w.part}`} style={styles.row}>
                    <Text variant="body" style={styles.flex}>
                      {windowLabel(w)}
                    </Text>
                    <Button
                      label={C.remove}
                      variant="tertiary"
                      size="sm"
                      fullWidth={false}
                      accessibilityLabel={`${C.remove} ${windowLabel(w)}`}
                      onPress={() => set({ windows: windows.filter((x) => x !== w) })}
                    />
                  </View>
                ))}
                {windows.length < 3 ? (
                  <>
                    <DayChoice key={added} value={day} onChange={setDay} />
                    <Select
                      label={C.part}
                      value={part}
                      options={partOptions(day)}
                      onChange={(v) => setPart(v as ConsultationWindow['part'])}
                    />
                    <Button
                      label={C.addTime}
                      variant="secondary"
                      disabled={!day}
                      onPress={addWindow}
                    />
                  </>
                ) : null}
              </View>
              <TextField
                label={C.message}
                helper={
                  fromNotes && message === fromNotes.text
                    ? `${C.fromNotes(fromNotes.used, fromNotes.total)} ${C.messageHelper}`
                    : C.messageHelper
                }
                value={message}
                onChangeText={(v) => set({ message: v })}
                maxLength={MESSAGE_MAX}
                showCounter
                multiline
                optional
              />
              {asked.state.status === 'unsaved' && !sharing ? (
                <Banner
                  tone="info"
                  title={ASK_CONCEPT_COPY.unsaved(asked.state.project.name)}
                  action={
                    <Button
                      label={
                        asked.saving
                          ? ASK_CONCEPT_COPY.saving
                          : ASK_CONCEPT_COPY.save(asked.state.project.name)
                      }
                      variant="secondary"
                      loading={asked.saving}
                      disabled={offline}
                      onPress={asked.save}
                      testID="consultation-save-concept"
                    />
                  }
                />
              ) : asked.state.status === 'failed' && !sharing ? (
                <Banner
                  tone="warning"
                  title={ASK_CONCEPT_COPY.failed}
                  action={
                    <Button
                      label={ASK_CONCEPT_COPY.retry}
                      variant="secondary"
                      disabled={offline}
                      onPress={asked.retry}
                    />
                  }
                />
              ) : asked.state.status === 'no_project' ? (
                <Text variant="small" tone="secondary">
                  {ASK_CONCEPT_COPY.noProject}
                </Text>
              ) : null}
              {notes === 'failed' ? (
                <View style={styles.times}>
                  <Text variant="small">{C.notesFailed}</Text>
                  <Button
                    label={C.notesRetry}
                    variant="tertiary"
                    size="sm"
                    fullWidth={false}
                    onPress={() => {
                      setNotes(null);
                      setNotesTry((n) => n + 1);
                    }}
                  />
                </View>
              ) : fromNotes && message !== fromNotes.text ? (
                <View style={styles.times}>
                  {restored ? <Text variant="small">{C.notesKept}</Text> : null}
                  <Button
                    label={C.notesUse}
                    variant="tertiary"
                    size="sm"
                    fullWidth={false}
                    onPress={() => set({ message: fromNotes.text })}
                  />
                </View>
              ) : null}
              {shareOn ? (
                <ProjectShareBlock
                  shared={shared}
                  disabled={sending}
                  onChoose={() => setShareSheet('project')}
                  onChangeItems={() => setShareSheet('items')}
                  onRemove={() => changeShare(null)}
                />
              ) : null}
              {sharing && shared ? (
                <WillSeeBox
                  first={firstOf(name)}
                  lines={willSeeLines(shared.options, shared.choice)}
                />
              ) : (
                <Text variant="small" tone="secondary">
                  {shareOn ? C.sharedNothing : C.sharedOff}
                </Text>
              )}
            </>
          ) : null}
        </View>
      )}
      {shareOn ? (
        <ProjectShareSheet
          visible={shareSheet !== null}
          counterpartFirst={firstOf(name)}
          current={shared}
          startAt={shareSheet ?? 'project'}
          tickedFirst={false}
          maxConcepts={conceptsOn ? CONSULTATION_CONCEPTS_MAX : 0}
          onClose={() => setShareSheet(null)}
          onDone={(options, choice) => {
            changeShare({ options, choice });
            setShareSheet(null);
          }}
        />
      ) : null}
      <PhoneNumberNotice
        visible={dialog === 'phone'}
        onEdit={() => setDialog(null)}
        onSendAnyway={() => {
          setDialog(null);
          void phoneNotice.markSeen(slug).then(() => send(true));
        }}
      />
      <Dialog
        visible={dialog === 'role'}
        title={ENQUIRY.roleTitle}
        body={ENQUIRY.roleBody}
        confirmLabel={ENQUIRY.roleSwitch}
        cancelLabel={ENQUIRY.notNow}
        onConfirm={() => setDialog('roles')}
        onCancel={() => setDialog(null)}
      />
      {me ? (
        <RoleSwitchSheet visible={dialog === 'roles'} onClose={() => setDialog(null)} me={me} />
      ) : null}
    </PushedScreen>
  );
}

const styles = StyleSheet.create({
  column: { gap: space[16], paddingVertical: space[16] },
  times: { gap: space[8] },
  row: { flexDirection: 'row', alignItems: 'center', gap: space[8] },
  flex: { flex: 1 },
});

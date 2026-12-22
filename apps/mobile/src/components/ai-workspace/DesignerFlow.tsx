/*
 * AI-01 (TATVA-MVP-EXPERIENCE): "Redesign my room" on the phone, behind `mvx_ai_designer_entry`.
 * Five steps in one screen: photo, room, job, look, go. Step 1 uses the existing intake (consent
 * before anything leaves the phone, the same upload and photo check); the saved photo becomes an
 * AI Redesign project at once, so steps 2 to 5 edit that project's own settings through the
 * existing save, and Go is the existing generate call. The phone keeps only where the person
 * stopped (24 hours) for "Resume your redesign". Nothing here charges or runs without Go.
 */

import { fromRoomType, JOB_COPY, type StyleSlug, type WorkspaceSettings } from '@tatva/contracts';
import { uuidV4 } from '@tatva/core';
import { router } from 'expo-router';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { AIConsentSheet } from '@/components/ai/AIConsentSheet';
import { useAiAllowance } from '@/lib/ai';
import { useIsOffline } from '@/lib/connection';
import { featureOn, useFeatures } from '@/lib/features';
import { dropCache, readCache, writeCache } from '@/lib/offline-cache';
import { useLooks, useWorkspaceData, useWorkspaceProject, workspaceApi } from '@/lib/workspace';
import { useReadingControls } from '@/lib/workspace-reading';
import { radius, size, space, typography } from '@/theme';
import { workspaceColor as c } from '@/theme/workspace';
import { PhotoIntake, usePhotoIntake } from './PhotoIntake';
import { photoToolsOn } from './photo-tools';
import { RoomTypePicker } from './RoomTypePicker';
import { StylePicker } from './StylePicker';
import {
  DESIGNER_COPY as COPY,
  DESIGNER_DRAFT_KEY,
  DESIGNER_STEPS,
  MAIN_JOBS,
  DESIGNER_SENTENCE_MAX,
  DesignerDraft,
  applyJob,
  assumptions,
  assumptionsLine,
  canLeave,
  canSkip,
  draftAt,
  furnishLevelOf,
  jobSuggestion,
  twoStepJob,
  nextStep,
  previousStep,
  stepNumber,
  surprise,
  withBrief,
  withSentence,
  type DesignerJob,
  type DesignerStep,
} from './designer-model';
import { JobCards } from './JobCards';
import { SurfacesPanel, surfaceRows } from './SurfacesPanel';
import { useFirstPassRun } from './FlowEntry';
import { flowRequest, generateStep, pictureCountLine } from './PhotoFlows';
import { WsScreen, leave, useWorkspaceAi, workspaceHref } from './WorkspaceScreens';
import { allowanceLine, conceptCap, generateRequest, refusalOf } from './workspace-model';
import { WsButton, WsChips, WsNote, WsText } from './ws-kit';

/** Saves where the person stopped; an empty draft (no photo yet) clears it. */
function keepDraft(projectId: string | null, step: DesignerStep, job: DesignerJob) {
  const d = draftAt(projectId, step, job);
  if (d) writeCache(DESIGNER_DRAFT_KEY, d);
}

/** The draft to resume, if any (the cache drops anything older than 24 hours). */
export async function readDesignerDraft(): Promise<DesignerDraft | null> {
  const r = await readCache(DESIGNER_DRAFT_KEY, DesignerDraft);
  return r?.value ?? null;
}

export function DesignerFlow({
  resume = false,
  brief = null,
  homeProject = null,
}: {
  resume?: boolean;
  /** UX-05 FR-5: the project a new design belongs to. */
  homeProject?: string | null;
  /** UX-04 FR-4: the Home sentence (`?brief=`), already cleaned by `briefFromParam`. */
  brief?: string | null;
}) {
  const [projectId, setProjectId] = useState<string | null>(null);
  const [start, setStart] = useState<{ step: DesignerStep; job: DesignerJob } | null>(null);
  const [checked, setChecked] = useState(!resume);

  useEffect(() => {
    if (!resume) return;
    let live = true;
    void readDesignerDraft().then((d) => {
      if (!live) return;
      if (d) {
        setProjectId(d.project_id);
        setStart({ step: d.step, job: d.job });
      }
      setChecked(true);
    });
    return () => {
      live = false;
    };
  }, [resume]);

  if (!checked) return <WsScreen testID="designer-loading">{null}</WsScreen>;
  if (!projectId)
    return (
      <PhotoStep
        homeProject={homeProject}
        onReady={(id) => {
          keepDraft(id, 'room', 'redesign');
          setStart({ step: 'room', job: 'redesign' });
          setProjectId(id);
        }}
      />
    );
  return (
    <ProjectSteps
      key={projectId}
      projectId={projectId}
      brief={brief}
      initial={start ?? { step: 'room', job: 'redesign' }}
      onNewPhoto={() => {
        dropCache(DESIGNER_DRAFT_KEY);
        setStart(null);
        setProjectId(null);
      }}
    />
  );
}

// ---- the frame -----------------------------------------------------------------------------------

function Frame({
  step,
  onBack,
  children,
  footer,
}: {
  step: DesignerStep;
  onBack: () => void;
  children: ReactNode;
  footer: ReactNode;
}) {
  const n = stepNumber(step);
  return (
    <WsScreen testID={`designer-step-${step}`}>
      <View style={st.header}>
        <WsButton
          label={previousStep(step) ? COPY.back : COPY.close}
          variant="tertiary"
          onPress={onBack}
          testID="designer-back"
        />
        <WsText variant="small" tone="secondary" testID="designer-step-of" live>
          {COPY.stepOf(n)}
        </WsText>
      </View>
      {/* The approved prototype's step bar (05c): where you are, in words, never a percentage. */}
      <View style={st.steps} accessible={false} importantForAccessibility="no-hide-descendants">
        {DESIGNER_STEPS.map((k, i) => (
          <View key={k} style={st.stepItem}>
            <View style={[st.stepBar, i < n && st.stepBarOn]} />
            <WsText variant="caption" tone={i + 1 === n ? 'primary' : 'tertiary'}>
              {COPY.stepNames[k]}
            </WsText>
          </View>
        ))}
      </View>
      <ScrollView contentContainerStyle={st.body} keyboardShouldPersistTaps="handled">
        <WsText variant="title1" header>
          {COPY.titles[step]}
        </WsText>
        <WsText variant="body" tone="secondary">
          {COPY.bodies[step]}
        </WsText>
        {children}
      </ScrollView>
      <View style={st.footer}>{footer}</View>
    </WsScreen>
  );
}

// ---- step 1: the photo ---------------------------------------------------------------------------

function PhotoStep({
  homeProject,
  onReady,
}: {
  homeProject: string | null;
  onReady: (projectId: string) => void;
}) {
  const offline = useIsOffline();
  const features = useFeatures();
  const ai = useWorkspaceAi();
  const intake = usePhotoIntake(
    async (setId) => {
      const created = await workspaceApi.create({
        source_photo_set_id: setId,
        // The server refuses the key while the Studio switch is off.
        ...(homeProject && featureOn(features, 'studio_workspace_v2')
          ? { home_project_id: homeProject }
          : {}),
      });
      if (!created.ok) return refusalOf(created).text;
      onReady(created.data.id);
    },
    { photoTools: photoToolsOn(features) },
  );
  return (
    <>
      <Frame
        step="photo"
        onBack={leave}
        footer={
          <>
            <WsButton
              label={COPY.next}
              disabled
              hint={COPY.needPhoto}
              testID="designer-next"
              onPress={() => undefined}
            />
          </>
        }
      >
        {offline ? <WsNote title={COPY.offline} testID="designer-offline" /> : null}
        <PhotoIntake intake={intake} disabled={offline} withConsent={ai.withConsent} bare />
      </Frame>
      <AIConsentSheet {...ai.sheet} />
    </>
  );
}

// ---- steps 2 to 5: one project -------------------------------------------------------------------

function ProjectSteps({
  projectId,
  brief,
  initial,
  onNewPhoto,
}: {
  projectId: string;
  brief: string | null;
  initial: { step: DesignerStep; job: DesignerJob };
  onNewPhoto: () => void;
}) {
  const offline = useIsOffline();
  const features = useFeatures();
  const photoTools = photoToolsOn(features);
  const modes = featureOn(features, 'mvx_ai_modes');
  const surfaces = featureOn(features, 'mvx_ai_surfaces');
  const ai = useWorkspaceAi();
  const ws = useWorkspaceProject(projectId);
  const [, setFirstPassRun] = useFirstPassRun(projectId);
  useReadingControls(ws, features, offline);
  const { roomTypes, styleLoad } = useWorkspaceData();
  // AI-03: tested looks first while `mvx_ai_looks` is on (null leaves the picker as before).
  const looks = useLooks(featureOn(features, 'mvx_ai_looks'));
  const allowanceLoad = useAiAllowance(featureOn(features, 'mvx_ai_allowance')).load;
  const [step, setStep] = useState<DesignerStep>(initial.step);
  const [chosenJob, setJob] = useState<DesignerJob>(initial.job);
  // AI-04: an extra job kept from a draft counts as Redesign while the job cards are off.
  const job: DesignerJob =
    modes || (MAIN_JOBS as readonly DesignerJob[]).includes(chosenJob) ? chosenJob : 'redesign';
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const p = ws.project;
  const draft = ws.draft;
  // AI-04 FR-9: a photo the reading says is not a room is not run while the job cards are on.
  const notARoom = modes && p?.reading?.refusal === 'not_a_room';

  useEffect(() => {
    keepDraft(projectId, step, job);
  }, [projectId, step, job]);

  // FR-2: the room chip follows the room reading until the person chooses one themselves.
  // Once per guess, and never for a guess that maps to Auto (no save loop).
  const roomTouched = useRef(false);
  const applied = useRef<string | null>(null);
  const roomSaved = useRef(false);
  const briefDone = useRef(false);
  const guess = p?.reading?.v3?.room_type_guess ?? null;
  useEffect(() => {
    if (roomTouched.current || !guess || applied.current === guess) return;
    applied.current = guess;
    const room = fromRoomType(guess);
    if (room === 'auto' || (draft.room_type && draft.room_type !== 'auto')) return;
    roomSaved.current = true;
    ws.saveDraft({ ...draft, room_type: room });
  }, [guess, draft, ws]);

  // UX-04 FR-4: the Home sentence fills step 4's sentence once the design has loaded, unless the
  // person already wrote one. When the room guess saved in this same pass, wait for the next
  // draft so neither save drops the other's change. Nothing runs until the person presses Go.
  useEffect(() => {
    if (briefDone.current || !brief || !p) return;
    if (roomSaved.current) {
      roomSaved.current = false;
      return;
    }
    briefDone.current = true;
    // Resumed at the Look step or later: the sentence box is already drawn, so a brief laid in now
    // would be sent without being seen. Only fill it before the person reaches step 4.
    if (step === 'look' || step === 'go') return;
    const next = withBrief(draft, brief);
    if (next) ws.saveDraft(next);
  }, [brief, p, draft, ws, step]);

  // A kept draft whose design is gone (deleted elsewhere): drop it and start from the photo.
  const gone = ws.status === 'not_found';
  useEffect(() => {
    if (gone) onNewPhoto();
  }, [gone, onNewPhoto]);

  const save = (next: WorkspaceSettings) => ws.saveDraft(next);
  const styleName = useMemo(
    () => styleLoad.items.find((i) => i.id === draft.style_id)?.display_name ?? null,
    [styleLoad.items, draft.style_id],
  );
  const rows = [...assumptions(draft, { styleName, job }), ...(surfaces ? surfaceRows(draft) : [])];
  const room =
    allowanceLoad?.kind === 'ready'
      ? (allowanceLoad.allowance.capabilities.find((x) => x.capability === 'room_redesign') ?? null)
      : null;

  const goBack = () => {
    const prev = previousStep(step);
    if (!prev) return leave();
    if (prev === 'photo') return onNewPhoto();
    setStep(prev);
  };
  const goNext = () => {
    if (!canLeave(step, true)) return;
    if (step === 'job') save(applyJob(draft, job, photoTools, modes));
    setStep(nextStep(step));
  };

  async function run() {
    if (!p || sending) return;
    setSending(true);
    setProblem(null);
    const settings = applyJob(draft, job, photoTools, modes);
    // AI-04: a two-step job sends its first step (empty or clean first); the studio then offers
    // "Continue from this" or "Skip" on those pictures, never automatically.
    const flow = photoTools ? (settings.photo_flow ?? null) : null;
    const body = flowRequest(
      generateRequest(settings, {
        cap: conceptCap(p, features),
        seedSupported: p.seed_supported,
        regenerate: false,
      }),
      flow,
      generateStep(flow, true),
    );
    const r = await ws.generate(body, uuidV4());
    setSending(false);
    if (r.ok) {
      if (body.photo_pass) setFirstPassRun(r.data.run_id);
      dropCache(DESIGNER_DRAFT_KEY);
      router.replace(workspaceHref(projectId));
      return;
    }
    if (r.aborted) return;
    const why = refusalOf(r);
    if (why.kind === 'consent') {
      ai.reload();
      ai.askConsent(() => void run());
      return;
    }
    setProblem(why.text || COPY.startFailed);
  }

  const footer =
    step === 'go' ? (
      <>
        {room ? (
          <WsText variant="small" tone="secondary" testID="designer-allowance">
            {allowanceLine(room)}
          </WsText>
        ) : null}
        {modes && twoStepJob(job, photoTools) ? (
          <WsText variant="small" tone="secondary" testID="designer-two-steps">
            {COPY.twoStepCost}
          </WsText>
        ) : null}
        <WsButton
          label={COPY.go}
          busy={sending}
          disabled={offline || !p || sending || notARoom}
          hint={offline ? COPY.offline : assumptionsLine(rows)}
          testID="designer-go"
          onPress={() => ai.withConsent(() => void run())}
        />
      </>
    ) : (
      <View style={st.footerRow}>
        {canSkip(step) ? (
          <WsButton
            label={COPY.skip}
            variant="tertiary"
            testID="designer-skip"
            onPress={() => setStep(nextStep(step))}
          />
        ) : null}
        <View style={st.flex}>
          <WsButton label={COPY.next} testID="designer-next" onPress={goNext} />
        </View>
      </View>
    );

  return (
    <>
      <Frame step={step} onBack={goBack} footer={footer}>
        {offline ? <WsNote title={COPY.offline} testID="designer-offline" /> : null}
        {ws.save === 'failed' ? <WsNote title={COPY.saveFailed} tone="danger" /> : null}
        {ws.status === 'failed' && !p ? (
          <WsNote
            title={COPY.loadFailed}
            tone="danger"
            testID="designer-load-failed"
            action={
              <WsButton label={COPY.newPhoto} small variant="secondary" onPress={onNewPhoto} />
            }
          />
        ) : null}
        {notARoom ? (
          <WsNote title={JOB_COPY.notARoom} tone="danger" testID="designer-not-a-room" />
        ) : null}
        {problem ? <WsNote title={problem} tone="danger" testID="designer-problem" /> : null}
        {step === 'room' ? (
          <RoomTypePicker
            roomTypes={roomTypes}
            value={draft.room_type}
            onChange={(v) => {
              roomTouched.current = true;
              save({ ...draft, room_type: v });
            }}
            disabled={!p}
          />
        ) : null}
        {step === 'job' && modes ? (
          <JobCards
            job={job}
            onJob={setJob}
            more={photoTools}
            suggestion={jobSuggestion(p?.reading ?? null)}
            furnishing={furnishLevelOf(draft)}
            onFurnishing={(f) => save({ ...draft, furnishing: f })}
            keep={
              photoTools
                ? {
                    on: draft.keep_furniture !== false,
                    set: (keep_furniture) => save({ ...draft, keep_furniture }),
                  }
                : undefined
            }
          />
        ) : null}
        {step === 'job' && !modes ? (
          <WsChips
            testID="designer-job"
            label={COPY.titles.job}
            options={MAIN_JOBS.map((j) => ({ value: j, label: COPY.jobs[j].name }))}
            value={job}
            onChange={(v) => setJob(v)}
          />
        ) : null}
        {step === 'job' && !modes ? (
          <WsText variant="small" tone="secondary" testID="designer-job-body">
            {COPY.jobs[job].body}
          </WsText>
        ) : null}
        {step === 'look' ? (
          <LookStep
            // Remount once the design has loaded: the box reads the kept sentence when it first
            // draws, and on a resume it first draws before the design arrives (RMX3782, 19 Dec).
            key={p ? 'loaded' : 'loading'}
            draft={draft}
            styleLoad={styleLoad}
            tested={looks?.tested}
            surfaces={surfaces}
            onChange={save}
            disabled={!p}
          />
        ) : null}
        {step === 'go' ? (
          <Summary
            rows={
              modes
                ? [
                    ...rows,
                    {
                      label: COPY.picturesLabel,
                      value: pictureCountLine(
                        conceptCap(p, features),
                        twoStepJob(job, photoTools) ? 2 : 1,
                      ),
                    },
                  ]
                : rows
            }
          />
        ) : null}
      </Frame>
      <AIConsentSheet {...ai.sheet} />
    </>
  );
}

function LookStep({
  draft,
  styleLoad,
  tested,
  surfaces = false,
  onChange,
  disabled,
}: {
  tested?: readonly StyleSlug[];
  /** AI-06 (`mvx_ai_surfaces`): walls, floor, palette and light under the sentence. */
  surfaces?: boolean;
  draft: WorkspaceSettings;
  styleLoad: ReturnType<typeof useWorkspaceData>['styleLoad'];
  onChange: (next: WorkspaceSettings) => void;
  disabled: boolean;
}) {
  const [text, setText] = useState(draft.prompt ?? '');
  const auto = !draft.style_id;
  return (
    <View style={st.stack}>
      <WsButton
        label={COPY.surprise}
        hint={COPY.surpriseBody}
        // 05c: one ink action per step (Next); the Auto card already shows the choice.
        variant="secondary"
        accessibilityLabel={auto ? `${COPY.surprise}, selected` : COPY.surprise}
        disabled={disabled}
        testID="designer-surprise"
        onPress={() => onChange(surprise(draft))}
      />
      <StylePicker
        styleLoad={styleLoad}
        value={draft.style_id ?? null}
        onChange={(id) => onChange({ ...draft, style_id: id })}
        disabled={disabled}
        readingDone={false}
        {...(tested ? { tested } : {})}
      />
      <WsText variant="label">{COPY.sentenceLabel}</WsText>
      <TextInput
        testID="designer-sentence"
        accessibilityLabel={COPY.sentenceLabel}
        placeholder={COPY.sentenceHint}
        placeholderTextColor={c.textTertiary}
        value={text}
        maxLength={DESIGNER_SENTENCE_MAX}
        editable={!disabled}
        onChangeText={(v) => {
          // Saved as it is typed (the save is debounced), so Next never loses the words.
          setText(v);
          onChange(withSentence(draft, v));
        }}
        style={st.input}
      />
      <WsText variant="caption" tone="secondary">
        {`${text.length} of ${DESIGNER_SENTENCE_MAX}`}
      </WsText>
      {surfaces ? <SurfacesPanel draft={draft} onChange={onChange} disabled={disabled} /> : null}
    </View>
  );
}

function Summary({ rows }: { rows: readonly { label: string; value: string }[] }) {
  return (
    <View style={st.stack} testID="designer-summary">
      <WsText variant="label">{COPY.assumedTitle}</WsText>
      {rows.map((r) => (
        <View key={r.label} style={st.row} accessible accessibilityLabel={`${r.label}: ${r.value}`}>
          <WsText variant="small" tone="secondary">
            {r.label}
          </WsText>
          <WsText variant="body">{r.value}</WsText>
        </View>
      ))}
      <WsText variant="small" testID="designer-label">
        {COPY.label}
      </WsText>
      <WsText variant="caption" tone="secondary">
        {COPY.planNote}
      </WsText>
    </View>
  );
}

const st = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: space[12],
    minHeight: size.target,
  },
  steps: {
    flexDirection: 'row',
    gap: space[8],
    paddingHorizontal: size.gutter,
    paddingBottom: space[8],
  },
  stepItem: { flex: 1, gap: space[4] },
  stepBar: { height: space[2], backgroundColor: c.borderSubtle },
  stepBarOn: { backgroundColor: c.textPrimary },
  body: {
    gap: space[12],
    paddingHorizontal: size.gutter,
    paddingTop: space[8],
    paddingBottom: space[24],
  },
  footer: {
    gap: space[8],
    paddingHorizontal: size.gutter,
    paddingVertical: space[12],
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: c.borderSubtle,
    backgroundColor: c.surfaceCard,
  },
  footerRow: { flexDirection: 'row', alignItems: 'center', gap: space[8] },
  flex: { flex: 1 },
  stack: { gap: space[8] },
  row: {
    gap: space[2],
    paddingVertical: space[8],
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: c.borderSubtle,
  },
  input: {
    ...typography.body,
    minHeight: size.target,
    paddingHorizontal: space[12],
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: c.borderSubtle,
    borderRadius: radius.ctl,
    color: c.textPrimary,
    backgroundColor: c.surfaceCard,
  },
});

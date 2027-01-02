/*
 * AI-01 (TATVA-MVP-EXPERIENCE): "Redesign my room" on the phone, behind `mvx_ai_designer_entry`.
 * Five steps in one screen: photo, room, job, look, go. Step 1 uses the existing intake (consent
 * before anything leaves the phone, the same upload and photo check); the saved photo becomes an
 * AI Redesign project at once, so steps 2 to 5 edit that project's own settings through the
 * existing save, and Go is the existing generate call. The phone keeps only where the person
 * stopped (24 hours) for "Resume your redesign". Nothing here charges or runs without Go.
 */

import {
  AI_USAGE_COPY,
  DESIGNER_PHOTO,
  designMoodboard,
  fromRoomType,
  JOB_COPY,
  sampleRoomOf,
  type IdeaDetail,
  type WorkspaceBudgetBand,
  type WorkspaceSettings,
  type WorkspaceRoomType,
} from '@tatva/contracts';
import { uuidV4 } from '@tatva/core';
import { router } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import { AIConsentSheet } from '@/components/ai/AIConsentSheet';
import { ApiError } from '@/lib/api';
import { useAiAllowance } from '@/lib/ai';
import { useAuth } from '@/lib/auth';
import { ProjectChip } from '@/components/projects/ProjectChip';
import { useIsOffline } from '@/lib/connection';
import { featureOn, useFeatures } from '@/lib/features';
import { ideasApi } from '@/lib/ideas';
import { dropCache, readCache, writeCache } from '@/lib/offline-cache';
import { useLooks, useWorkspaceData, useWorkspaceProject, workspaceApi } from '@/lib/workspace';
import { useReadingControls } from '@/lib/workspace-reading';
import { PhotoIntake, usePhotoIntake } from './PhotoIntake';
import { photoToolsOn } from './photo-tools';
import { PresetNote } from './Looks';
import { applyRoomPreset, presetBand } from './room-presets';
import { RoomTypePicker } from './RoomTypePicker';
import { dropGuestDesign, GuestDesigner, keptGuestDesign } from './DesignerGuest';
import { Frame, LookStep, st, Summary } from './DesignerParts';
import {
  DESIGNER_COPY as COPY,
  DESIGNER_DRAFT_KEY,
  MAIN_JOBS,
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
  withBrief,
  withSentence,
  type DesignerJob,
  type DesignerStep,
} from './designer-model';
import { JobCards } from './JobCards';
import { useBandWhenRead } from './LookOptions';
import { surfaceRows } from './SurfacesPanel';
import { useRoomOptions } from './useRoomOptions';
import { useFirstPassRun } from './FlowEntry';
import { flowRequest, generateStep, pictureCountLine } from './PhotoFlows';
import { WsScreen, leave, useWorkspaceAi, workspaceHref } from './WorkspaceScreens';
import { MoodboardPieces } from './MoodboardPieces';
import { LibraryFirst, LookReferences } from './ReferenceTools';
import {
  allowanceLine,
  conceptCap,
  effectiveConcepts,
  generateRequest,
  refusalOf,
  startedRuns,
} from './workspace-model';
import { sampleLabel } from './samples';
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

interface DesignerProps {
  resume?: boolean;
  /** UX-05 FR-5: the project a new design belongs to. */
  homeProject?: string | null;
  /** UX-04 FR-4: the Home sentence (`?brief=`), already cleaned by `briefFromParam`. */
  brief?: string | null;
  /** FR-1: the idea this design starts from (`?idea=`). Its picture is never sent. */
  ideaId?: string | null;
  /** AI-03: a look chosen in the looks gallery (`?look=`), used unless an idea names one. */
  look?: string | null;
  /** AI-07: the moodboard whose pictures are offered as references (`?moodboard=`). */
  moodboardId?: string | null;
  /** A Design Library picture offered as a reference (`?library=`). */
  libraryId?: string | null;
}

/** What a fresh design starts with besides its photo: a guest's choices, or the idea's look. */
interface DesignerSeed {
  settings?: WorkspaceSettings;
  /** AI-03: the budget feel a guest had, saved with the design's room options. */
  band?: WorkspaceBudgetBand | null;
  /** The idea's style slugs; the first one Tatva AI also has becomes the look. */
  styles?: readonly string[];
}

/** FR-7: signed out, the steps work with a sample room; signed in, the same steps make the design. */
export function DesignerFlow(props: DesignerProps) {
  const { state } = useAuth();
  if (state.kind === 'loading') return <WsScreen testID="designer-loading">{null}</WsScreen>;
  // A kept session the server could not be asked about is a connection problem, not a guest.
  if (state.kind === 'signed_out' && !state.unreached)
    return <GuestDesigner brief={props.brief ?? null} look={props.look ?? null} />;
  return <MemberDesigner {...props} />;
}

/** `retry` only while the idea could not be read; an idea that is gone is simply left out. */
function useIdea(id: string | null): { idea: IdeaDetail | null; retry: (() => void) | null } {
  const [idea, setIdea] = useState<IdeaDetail | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!id) return;
    let live = true;
    ideasApi.detail(id).then(
      (i) => {
        if (!live) return;
        setIdea(i);
        setFailed(false);
      },
      (e: unknown) => {
        if (live) setFailed(!(e instanceof ApiError && e.status === 404));
      },
    );
    return () => {
      live = false;
    };
  }, [id, attempt]);
  return { idea, retry: failed ? () => setAttempt((n) => n + 1) : null };
}

function MemberDesigner({
  resume = false,
  brief = null,
  homeProject = null,
  ideaId = null,
  look = null,
  moodboardId = null,
  libraryId = null,
}: DesignerProps) {
  const { idea, retry: ideaRetry } = useIdea(ideaId);
  const [seed, setSeed] = useState<DesignerSeed | null>(null);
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
        idea={idea}
        ideaRetry={ideaRetry}
        moodboardId={moodboardId}
        libraryId={libraryId}
        onReady={(id, kept) => {
          // A guest who chose everything before signing in goes on at step 5, with those choices.
          const at = kept
            ? { step: 'go' as const, job: kept.job }
            : { step: 'room' as const, job: 'redesign' as const };
          setSeed(
            kept
              ? { settings: kept.settings, band: kept.band }
              : idea
                ? { styles: idea.styles.map((x) => x.slug) }
                : look
                  ? { styles: [look] }
                  : null,
          );
          dropGuestDesign();
          keepDraft(id, at.step, at.job);
          setStart(at);
          setProjectId(id);
        }}
      />
    );
  return (
    <ProjectSteps
      key={projectId}
      projectId={projectId}
      brief={brief}
      idea={idea}
      moodboardId={moodboardId}
      libraryId={libraryId}
      seed={seed}
      initial={start ?? { step: 'room', job: 'redesign' }}
      onNewPhoto={() => {
        dropCache(DESIGNER_DRAFT_KEY);
        setSeed(null);
        setStart(null);
        setProjectId(null);
      }}
    />
  );
}

// ---- step 1: the photo ---------------------------------------------------------------------------

/** FR-1: the idea this design starts from, and the plain fact that its picture stays with Tatva. */
function IdeaNote({ idea }: { idea: IdeaDetail | null }) {
  if (!idea) return null;
  return (
    <WsNote
      title={COPY.fromIdeaTitle}
      body={COPY.fromIdeaBody(idea.project_title, idea.professional.display_name)}
      testID="designer-idea"
    />
  );
}

type GuestDesign = NonNullable<ReturnType<typeof keptGuestDesign>>;

function PhotoStep({
  homeProject,
  idea,
  ideaRetry,
  moodboardId,
  libraryId,
  onReady,
}: {
  homeProject: string | null;
  idea: IdeaDetail | null;
  ideaRetry: (() => void) | null;
  moodboardId: string | null;
  libraryId: string | null;
  /** `kept`: the photo was the sample room a guest chose, so their choices come with it. */
  onReady: (projectId: string, kept: GuestDesign | null) => void;
}) {
  const [guest] = useState(keptGuestDesign);
  const useKept = useRef(false);
  const offline = useIsOffline();
  const features = useFeatures();
  const signedIn = useAuth().state.kind === 'signed_in';
  const ai = useWorkspaceAi();
  const intake = usePhotoIntake(
    async (setId, sample) => {
      const sampleId = sampleRoomOf(sample?.file)?.id;
      const created = await workspaceApi.create({
        source_photo_set_id: setId,
        // The server refuses the key while the Studio switch is off.
        ...(homeProject && featureOn(features, 'studio_workspace_v2')
          ? { home_project_id: homeProject }
          : {}),
        ...(idea
          ? { source: { kind: 'idea' as const, id: idea.id } }
          : moodboardId
            ? { source: { kind: 'moodboard' as const, id: moodboardId } }
            : sampleId
              ? { source: { kind: 'sample' as const, id: sampleId } }
              : {}),
      });
      if (!created.ok) return refusalOf(created).text;
      onReady(
        created.data.id,
        useKept.current && guest?.sample.file === sample?.file ? guest : null,
      );
    },
    { photoTools: photoToolsOn(features), ...DESIGNER_PHOTO },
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
        {/* INT-01 FR-5: only where the new design is really filed under the project named. */}
        {signedIn && featureOn(features, 'studio_workspace_v2') ? (
          <ProjectChip projectId={homeProject} param="home_project" />
        ) : null}
        <IdeaNote idea={idea} />
        <LibraryFirst itemId={libraryId} />
        {ideaRetry ? (
          <WsNote
            title={COPY.ideaFailed}
            testID="designer-idea-failed"
            action={
              <WsButton label={COPY.tryAgain} small variant="secondary" onPress={ideaRetry} />
            }
          />
        ) : null}
        {guest && intake.state.k === 'idle' ? (
          <WsNote
            title={COPY.guestKeptTitle}
            body={COPY.guestKeptBody(sampleLabel(guest.sample))}
            testID="designer-guest-kept"
            action={
              <WsButton
                label={COPY.guestUse}
                small
                disabled={offline}
                testID="designer-guest-use"
                onPress={() =>
                  ai.withConsent(() => {
                    useKept.current = true;
                    void intake.sample(guest.sample);
                  })
                }
              />
            }
          />
        ) : null}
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
  idea,
  moodboardId,
  libraryId,
  seed,
  initial,
  onNewPhoto,
}: {
  projectId: string;
  brief: string | null;
  idea: IdeaDetail | null;
  moodboardId: string | null;
  libraryId: string | null;
  seed: DesignerSeed | null;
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
  const { load: allowanceLoad, reload: readAllowance } = useAiAllowance(
    featureOn(features, 'mvx_ai_allowance'),
  );
  const [step, setStep] = useState<DesignerStep>(initial.step);
  const [chosenJob, setChosenJob] = useState<DesignerJob>(initial.job);
  // AI-04 FR-1: a draft kept from the job step on already says which job, so it stays.
  const [jobPicked, setJobPicked] = useState(initial.step !== 'room' || initial.job !== 'redesign');
  const [presetRoom, setPresetRoom] = useState<WorkspaceRoomType | null>(null);
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const going = useRef(false);
  const lostGo = useRef<{ key: string; sent: string } | null>(null);
  const p = ws.project;
  const draft = ws.draft;
  // AI-04 FR-1: an empty room starts on Furnish, until the person says otherwise. An extra job kept
  // from a draft counts as Redesign while the job cards are off.
  const looksEmpty = modes && jobSuggestion(p?.reading ?? null) === 'furnish';
  const job: DesignerJob =
    looksEmpty && !jobPicked && !draft.job && !draft.room_state
      ? 'furnish'
      : modes || (MAIN_JOBS as readonly DesignerJob[]).includes(chosenJob)
        ? chosenJob
        : 'redesign';
  const setJob = (next: DesignerJob) => {
    setJobPicked(true);
    setChosenJob(next);
  };
  // AI-03 FR-3, FR-6: the budget feel and the wall's direction are kept with the design's room.
  const room = useRoomOptions(
    projectId,
    [
      p?.settings.vastu ?? 'off',
      p?.settings.room_type ?? 'auto',
      (p?.vastu?.lines ?? []).join('|'),
    ].join('#'),
    offline || ws.cachedAt !== null,
    looks !== null,
  );
  const band = room.options
    ? { value: room.band, onChange: room.setBand, disabled: offline || ws.cachedAt !== null }
    : undefined;
  const bandWhenRead = useBandWhenRead(band);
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

  // AI-07 FR-3: the moodboard this design started from; on a resume, the one its pictures came from.
  const pieceBoard =
    moodboardId ?? (p && featureOn(features, 'mvx_ai_references') ? designMoodboard(p) : null);
  const [sentenceSet, setSentenceSet] = useState(0);

  // FR-7 and FR-1: a guest's choices, or the look of the idea, laid in once when the design loads.
  // A choice the person has already made on this design is never replaced.
  const seeded = useRef(false);
  const looksReady = styleLoad.state !== 'loading';
  useEffect(() => {
    if (seeded.current || !seed || !p) return;
    if (seed.settings) {
      seeded.current = true;
      roomTouched.current = true;
      ws.saveDraft({ ...draft, ...seed.settings });
      const kept = seed.band;
      if (looks && kept) bandWhenRead((current) => (current === null ? kept : null));
      return;
    }
    if (!seed.styles || !looksReady) return;
    seeded.current = true;
    const look = styleLoad.items.find((i) => seed.styles!.includes(i.slug));
    if (look && !draft.style_id) ws.saveDraft({ ...draft, style_id: look.id });
  }, [seed, p, draft, ws, looks, bandWhenRead, looksReady, styleLoad.items]);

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
  // What Go sends, said as it will be sent (a skipped job step is applied then as well).
  const rows = [
    ...assumptions(applyJob(draft, job, photoTools, modes), {
      styleName,
      job,
      looks: looks ? { band: room.band } : undefined,
    }),
    ...(surfaces ? surfaceRows(draft, !looks) : []),
  ];
  const allowed =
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
    if (step === 'job') {
      setJob(job);
      save(applyJob(draft, job, photoTools, modes));
    }
    setStep(nextStep(step));
  };

  async function run() {
    // The ref also stops a second tap that lands before the button has redrawn.
    if (!p || going.current) return;
    going.current = true;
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
        ...(looks ? { budgetBand: room.bandForRequest } : {}),
      }),
      flow,
      generateStep(flow, true),
    );
    // A press whose answer was lost is sent again under the same key, so it can never be charged
    // twice; any real answer ends the press.
    const sent = JSON.stringify(body);
    const key = lostGo.current?.sent === sent ? lostGo.current.key : uuidV4();
    const r = await ws.generate(body, key);
    lostGo.current = !r.ok && (r.status === 0 || r.status >= 500) ? { key, sent } : null;
    going.current = false;
    setSending(false);
    if (r.ok) {
      if (body.photo_pass) setFirstPassRun(r.data.run_id);
      startedRuns.add(r.data.run_id);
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

  const twoSteps = modes && twoStepJob(job, photoTools);
  const footer =
    step === 'go' ? (
      <>
        {sending ? (
          // AI-10 AC-1: the first progress line comes with the press, not with the server's answer.
          <WsText variant="small" live testID="designer-progress">
            {AI_USAGE_COPY.stages.preparing_brief}
          </WsText>
        ) : allowed ? (
          <WsText variant="small" tone="secondary" testID="designer-allowance">
            {allowanceLine(allowed, twoSteps ? COPY.twoStepCost : undefined)}
          </WsText>
        ) : null}
        {allowanceLoad?.kind === 'failed' ? (
          <WsNote
            title={COPY.allowanceFailed}
            testID="designer-allowance-failed"
            action={
              <WsButton label={COPY.tryAgain} small variant="secondary" onPress={readAllowance} />
            }
          />
        ) : null}
        {twoSteps && !allowed ? (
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
            onPress={() => {
              // Skip keeps what is shown, so a later reading never changes the job unseen.
              if (step === 'job') setJob(job);
              setStep(nextStep(step));
            }}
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
        {ws.save === 'failed' ? (
          <WsNote
            title={COPY.saveFailed}
            tone="danger"
            testID="designer-save-failed"
            action={
              <WsButton
                label={COPY.tryAgain}
                small
                variant="secondary"
                onPress={() => save(draft)}
              />
            }
          />
        ) : null}
        {ws.status === 'failed' && !p ? (
          <WsNote
            title={COPY.loadFailed}
            tone="danger"
            testID="designer-load-failed"
            action={
              <>
                <WsButton label={COPY.tryAgain} small onPress={ws.reload} />
                <WsButton label={COPY.newPhoto} small variant="secondary" onPress={onNewPhoto} />
              </>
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
              setPresetRoom(v ?? null);
              const from = draft.room_type;
              if (looks) bandWhenRead((current) => presetBand(from, v, current));
              save(looks ? applyRoomPreset(draft, v, styleLoad.items) : { ...draft, room_type: v });
            }}
            disabled={!p}
          />
        ) : null}
        {step === 'room' && looks && presetRoom ? (
          <PresetNote room={presetRoom} onSettings={() => router.push(workspaceHref(projectId))} />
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
        {step === 'look' && !p?.references.some((r) => r.source?.kind === 'idea') ? (
          <IdeaNote idea={idea} />
        ) : null}
        {step === 'look' && p && featureOn(features, 'mvx_ai_references') ? (
          <LookReferences
            project={p}
            idea={idea}
            moodboardId={moodboardId}
            libraryId={libraryId}
            offline={offline}
            withConsent={ai.withConsent}
            addReference={ws.addReference}
            addMoodboardReferences={ws.addMoodboardReferences}
            patchReference={ws.patchReference}
            removeReference={ws.removeReference}
          />
        ) : null}
        {step === 'look' && p && pieceBoard && featureOn(features, 'mvx_moodboard_products') ? (
          <MoodboardPieces
            documentId={pieceBoard}
            sentence={draft.prompt ?? ''}
            offline={offline}
            onUse={(sentence) => {
              save(withSentence(draft, sentence));
              setSentenceSet((n) => n + 1);
            }}
          />
        ) : null}
        {step === 'look' ? (
          <LookStep
            // Remount once the design has loaded: the box reads the kept sentence when it first
            // draws, and on a resume it first draws before the design arrives (RMX3782, 19 Dec).
            // The moodboard's pieces also write into the box, so it is drawn again then.
            key={p ? `loaded-${sentenceSet}` : 'loading'}
            draft={draft}
            styleLoad={styleLoad}
            tested={looks?.tested}
            surfaces={surfaces}
            options={looks ? { band, vastu: p?.vastu, facing: room.facing } : undefined}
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
                        effectiveConcepts(draft, conceptCap(p, features)),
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

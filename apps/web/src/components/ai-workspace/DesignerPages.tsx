'use client';

/*
 * AI-01 FR-9: "Redesign my room" on the web, the same five steps, words and defaults as the phone
 * (`designer-flow.ts` in contracts), behind `mvx_ai_designer_entry`. Signed out, steps 1 to 4 work
 * with a sample room and only making the design asks for sign-in (FR-7); nothing is sent before that.
 * Signed in, the photo becomes a design at once and the steps edit its own settings. Only "Design my
 * room" on step 5 starts a run, with what it uses written above the button.
 */

import {
  applyJob,
  applyRoomPreset,
  assumptions,
  canSkip,
  designMoodboard,
  DESIGNER_COPY as COPY,
  DESIGNER_SENTENCE_MAX,
  DESIGNER_STEPS,
  fromRoomType,
  JOB_COPY,
  jobOf,
  jobSuggestion,
  MAIN_JOBS,
  nextStep,
  photoTooSmall,
  presetBand,
  previousStep,
  sampleRoomOf,
  stepNumber,
  surprise,
  withBrief,
  withSentence,
  type AppFeatures,
  type DesignerStep,
  type StyleSlug,
  type WorkspaceBudgetBand,
  type WorkspaceReading,
  type WorkspaceRoomType,
  type WorkspaceSettings,
  type WorkspaceVastu,
} from '@tatva/contracts';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { featureState } from '@/components/ai-helpers/ai-model';
import { signInHref } from '@/components/sharing/return-path';
import { buttonClass } from '@/components/ui/button-class';
import { useOnline } from '@/components/ui/useOnline';
import { ProjectContextChip } from '@/components/member/ProjectContextChip';
import { wallSampleSrc } from '@/components/wall-studio/paths';
import { proposalCost } from './chat-model';
import { newProjectBody } from './HomeProjectPicker';
import { MoodboardPieces } from './MoodboardPieces';
import { LibraryFirst, LookReferences } from './ReferenceTools';
import { dropBrief, readBrief } from './brief-handover';
import { dropDesignerDraft, readDesignerDraft, writeDesignerDraft } from './designer-draft';
import { JobCards } from './JobCards';
import { guestRoomOptions, LookOptions, useBandWhenRead } from './LookOptions';
import {
  DESIGNER_BRIEF_PATH,
  DESIGNER_PATH,
  designerIdeaPath,
  designerLibraryPath,
  designerMoodboardPath,
  DESIGNER_RESUME_PATH,
  designerLookPath,
  designerProjectPath,
  designerSamplePath,
  WORKSPACE_PATH,
  workspacePath,
} from './paths';
import { flowRequest, generateStep } from './PhotoFlows';
import { IntakeStatus, PhotoInput, SampleRooms, useIntake } from './PhotoIntake';
import { PresetNote, looksOn, useLooks, useRoomOptions, type RoomOptionsControl } from './Looks';
import { RadioGroup } from './RadioGroup';
import { RoomTypePicker } from './RoomTypePicker';
import { StylePicker } from './StylePicker';
import { useReadingControls } from './useReadingControls';
import { useWorkspaceProject } from './useWorkspaceProject';
import {
  clearStoredDraft,
  readStoredDraft,
  useWorkspaceData,
  writeStoredDraft,
} from './useWorkspaceData';
import { createProject, newKey } from './workspace-client';
import { WorkspaceFrame, type WorkspaceCtx } from './WorkspaceFrame';
import { conceptCap, generateRequest, generateState, refusalOf } from './workspace-model';
import { t } from './workspace-copy';
import styles from './workspace.module.css';

const on = (f: AppFeatures, id: Parameters<typeof featureState>[1]) => featureState(f, id) === 'on';
export const designerOn = (f: AppFeatures) =>
  on(f, 'ai_workspace') && on(f, 'mvx_ai_designer_entry');

const noSubscribe = () => () => undefined;
const keptStep = () => readDesignerDraft()?.step ?? null;

/** The door on the Tatva AI home, and "Resume your redesign" while a draft is under 24 hours old. */
export function DesignerDoor({ guest }: { guest: boolean }) {
  const id = useId();
  // The step kept in this browser; the server has no storage to read.
  const kept = useSyncExternalStore(noSubscribe, keptStep, () => null);
  const step = guest ? null : kept;
  return (
    <section className={styles.panel} aria-labelledby={id} data-designer-door="">
      <h2 id={id} className="t-title-3">
        {COPY.entryTitle}
      </h2>
      <p className={styles.lede}>{guest ? COPY.guestPhoto : COPY.entryBody}</p>
      <p className={styles.row}>
        <Link className={buttonClass('primary')} href={DESIGNER_PATH}>
          {COPY.entryTitle}
        </Link>
        {step ? (
          <Link
            className={buttonClass('secondary')}
            href={DESIGNER_RESUME_PATH}
            data-designer-resume=""
          >
            {COPY.resumeTitle}
          </Link>
        ) : null}
      </p>
      {step ? <p className={styles.meta}>{COPY.resumeBody(stepNumber(step))}</p> : null}
    </section>
  );
}

export function DesignerPage({
  sample = null,
  resume = false,
  brief = false,
  look = null,
  ideaId = null,
  libraryId = null,
  moodboardId = null,
  homeProject = null,
}: {
  sample?: string | null;
  resume?: boolean;
  /** UX-04 FR-4: bring the sentence typed on Home into the Look step (`?brief=1`). */
  brief?: boolean;
  /** AI-03: a look chosen in the looks gallery (`?look=`). */
  look?: StyleSlug | null;
  /** AI-07: the idea (`?idea=`) or moodboard (`?moodboard=`) offered as references. */
  ideaId?: string | null;
  /** A Design Library picture (`?library=`) offered as a reference. */
  libraryId?: string | null;
  moodboardId?: string | null;
  /** AI-01 FR-1: the home project it was opened from (`?project=`): the new design is filed there. */
  homeProject?: string | null;
}) {
  const valid = sampleRoomOf(sample) ? sample : null;
  return (
    <WorkspaceFrame
      title={COPY.entryTitle}
      here={
        valid
          ? designerSamplePath(valid, homeProject)
          : look
            ? designerLookPath(look)
            : moodboardId
              ? designerMoodboardPath(moodboardId)
              : ideaId
                ? designerIdeaPath(ideaId)
                : libraryId
                  ? designerLibraryPath(libraryId)
                  : brief
                    ? DESIGNER_BRIEF_PATH
                    : homeProject
                      ? designerProjectPath(homeProject)
                      : DESIGNER_PATH
      }
      allowGuest
    >
      {(ctx) =>
        !designerOn(ctx.features) ? (
          <SwitchedOff />
        ) : ctx.guest ? (
          <GuestSteps
            features={ctx.features}
            sample={valid}
            look={look}
            homeProject={homeProject}
          />
        ) : (
          <MemberSteps
            ctx={ctx}
            resume={resume}
            brief={brief}
            look={look}
            ideaId={ideaId}
            libraryId={libraryId}
            moodboardId={moodboardId}
            homeProject={homeProject}
          />
        )
      }
    </WorkspaceFrame>
  );
}

/** While the guided flow is off its address leads to the usual start (no dead link). */
function SwitchedOff() {
  const router = useRouter();
  useEffect(() => router.replace(`${WORKSPACE_PATH}?new=1`), [router]);
  return null;
}

// ---- the frame ------------------------------------------------------------------------------------

function Steps({
  step,
  onBack,
  picture = null,
  children,
  footer,
}: {
  step: DesignerStep;
  onBack: () => void;
  /** The room being designed, beside the steps on a wide screen. */
  picture?: { src: string; alt: string } | null;
  children: ReactNode;
  footer: ReactNode;
}) {
  const n = stepNumber(step);
  const title = useRef<HTMLHeadingElement>(null);
  const first = useRef(true);
  // A new step moves keyboard and screen reader focus to its title, never on the first draw.
  useEffect(() => {
    if (first.current) first.current = false;
    else title.current?.focus();
  }, [step]);
  return (
    <div className={styles.home} data-designer-step={step}>
      <div className={styles.designerTop}>
        {previousStep(step) ? (
          <button type="button" className={styles.linkButton} onClick={onBack}>
            {COPY.back}
          </button>
        ) : (
          <Link className={styles.linkButton} href={WORKSPACE_PATH}>
            {COPY.close}
          </Link>
        )}
        <p className={styles.meta} role="status">
          {COPY.stepOf(n)}
        </p>
      </div>
      <ol className={styles.designerSteps} aria-hidden="true">
        {DESIGNER_STEPS.map((k, i) => (
          <li key={k} data-on={i < n || undefined}>
            {COPY.stepNames[k]}
          </li>
        ))}
      </ol>
      <div className={styles.designerBody} data-picture={picture ? '' : undefined}>
        <div className={styles.dialogFields}>
          <h1 ref={title} tabIndex={-1} className="t-title-1">
            {COPY.titles[step]}
          </h1>
          <p className={styles.lede}>{COPY.bodies[step]}</p>
          {children}
          <div className={styles.designerFooter}>{footer}</div>
        </div>
        {picture ? (
          // The member's own photo (a signed link) or a Tatva sample.
          // eslint-disable-next-line @next/next/no-img-element
          <img className={styles.designerPicture} src={picture.src} alt={picture.alt} />
        ) : null}
      </div>
    </div>
  );
}

function NextButtons({
  step,
  disabled = false,
  onNext,
}: {
  step: DesignerStep;
  disabled?: boolean;
  onNext: () => void;
}) {
  return (
    <>
      <button
        type="button"
        className={buttonClass('primary')}
        disabled={disabled}
        data-designer="next"
        onClick={onNext}
      >
        {COPY.next}
      </button>
      {canSkip(step) ? (
        <button type="button" className={styles.linkButton} data-designer="skip" onClick={onNext}>
          {COPY.skip}
        </button>
      ) : null}
    </>
  );
}

// ---- steps 2 to 5, the same for a guest and a member ----------------------------------------------

function StepFields({
  step,
  draft,
  onChange,
  features,
  reading,
  data,
  disabled,
  settingsHref,
  room,
  vastu,
}: {
  step: DesignerStep;
  draft: WorkspaceSettings;
  onChange: (next: WorkspaceSettings) => void;
  features: AppFeatures;
  reading: WorkspaceReading | null;
  data: ReturnType<typeof useWorkspaceData>;
  disabled: boolean;
  /** AI-03: every setting of this design, once it exists. */
  settingsHref?: string;
  /** AI-03: the budget feel and the wall's direction, or null while the looks are off. */
  room: RoomOptionsControl | null;
  /** The design's Vastu guidance (null while it is saved); left out for a guest. */
  vastu?: WorkspaceVastu | null;
}) {
  const id = useId();
  const bandWhenRead = useBandWhenRead(room);
  const modes = on(features, 'mvx_ai_modes');
  const photoTools = on(features, 'ahs_photo_tools');
  const { roomTypes, styleLoad, retryStyles } = data;
  // AI-03: the looks and the room presets, only while their switch is on.
  const looks = useLooks(looksOn(features));
  const [presetRoom, setPresetRoom] = useState<WorkspaceRoomType | null>(null);
  if (step === 'room')
    return (
      <>
        <RoomTypePicker
          items={roomTypes}
          value={draft.room_type ?? 'auto'}
          onChange={(room_type) => {
            setPresetRoom(room_type);
            const from = draft.room_type;
            if (looks) bandWhenRead((current) => presetBand(from, room_type, current));
            onChange(
              looks ? applyRoomPreset(draft, room_type, styleLoad.items) : { ...draft, room_type },
            );
          }}
          disabled={disabled}
        />
        {looks && presetRoom ? (
          <PresetNote room={presetRoom} {...(settingsHref ? { settingsHref } : {})} />
        ) : null}
      </>
    );
  if (step === 'job')
    return modes ? (
      <JobCards
        draft={draft}
        onChange={onChange}
        reading={reading}
        photoTools={photoTools}
        disabled={disabled}
      />
    ) : (
      <>
        <RadioGroup
          label={COPY.titles.job}
          kind="tile"
          choices={MAIN_JOBS.map((j) => ({ value: j, label: COPY.jobs[j].name }))}
          value={jobOf(draft)}
          onChange={(j) => onChange(applyJob(draft, j, photoTools, false))}
          disabled={disabled}
        />
        <p className={styles.help}>{COPY.jobs[jobOf(draft)].body}</p>
      </>
    );
  if (step === 'look')
    return (
      <>
        <p>
          <button
            type="button"
            className={styles.iconButton}
            aria-pressed={!draft.style_id}
            disabled={disabled}
            onClick={() => onChange(surprise(draft))}
          >
            {COPY.surprise}
          </button>{' '}
          <span className={styles.help}>{COPY.surpriseBody}</span>
        </p>
        <StylePicker
          looks={looks}
          load={styleLoad}
          value={draft.style_id ?? null}
          onChange={(style_id) => onChange({ ...draft, style_id })}
          onRetry={retryStyles}
          readingDone={false}
          disabled={disabled}
        />
        <label className={styles.label} htmlFor={`${id}-words`}>
          {COPY.sentenceLabel}
        </label>
        <textarea
          id={`${id}-words`}
          className={styles.textarea}
          maxLength={DESIGNER_SENTENCE_MAX}
          placeholder={COPY.sentenceHint}
          aria-describedby={`${id}-count`}
          value={draft.prompt ?? ''}
          disabled={disabled}
          onChange={(e) => onChange(withSentence(draft, e.target.value))}
        />
        <p id={`${id}-count`} className={styles.counter}>
          {`${(draft.prompt ?? '').length} of ${DESIGNER_SENTENCE_MAX}`}
        </p>
        {looks ? (
          <LookOptions
            draft={draft}
            onChange={onChange}
            disabled={disabled}
            room={room}
            guest={vastu === undefined}
            vastu={vastu ?? null}
          />
        ) : null}
      </>
    );
  if (step === 'go') {
    const settings = applyJob(draft, jobOf(draft), photoTools, modes);
    const style = styleLoad.items.find((i) => i.id === draft.style_id)?.display_name ?? null;
    return (
      <>
        <h2 className={styles.label}>{COPY.assumedTitle}</h2>
        <dl className={styles.designerSummary}>
          {assumptions(settings, {
            styleName: style,
            job: jobOf(draft),
            looks: looks ? { band: room?.options?.budget_band ?? null } : undefined,
          }).map((r) => (
            <div key={r.label}>
              <dt>{r.label}</dt>
              <dd>{r.value}</dd>
            </div>
          ))}
        </dl>
        <p data-designer-label="">{COPY.label}</p>
        <p className={styles.help}>{COPY.planNote}</p>
      </>
    );
  }
  return null;
}

// ---- signed out (FR-7) ------------------------------------------------------------------------------

function GuestSteps({
  features,
  sample,
  look,
  homeProject,
}: {
  features: AppFeatures;
  sample: string | null;
  look: StyleSlug | null;
  /** Kept through sign-in, so the design is still filed in the project it was opened from. */
  homeProject: string | null;
}) {
  const router = useRouter();
  const data = useWorkspaceData();
  const [chosen, setChosen] = useState<string | null>(sample);
  const [step, setStep] = useState<DesignerStep>(sample ? 'room' : 'photo');
  const [choices, setDraft] = useState<WorkspaceSettings>(() => ({
    room_type: sampleRoomOf(sample)?.room_type ?? 'auto',
  }));
  const [band, setBand] = useState<WorkspaceBudgetBand | null>(null);
  // The gallery's look, until they choose another (or Surprise me, which is null).
  const lookId = data.styleLoad.items.find((i) => i.slug === look)?.id;
  const draft: WorkspaceSettings =
    lookId && choices.style_id === undefined ? { ...choices, style_id: lookId } : choices;
  const room = sampleRoomOf(chosen);
  const signIn = () => {
    const back = chosen
      ? designerSamplePath(chosen, homeProject)
      : homeProject
        ? designerProjectPath(homeProject)
        : DESIGNER_PATH;
    // Nothing is sent: the choices and the sample wait in this tab while they sign in.
    if (chosen) writeStoredDraft({ settings: draft, sample: chosen, band });
    router.push(signInHref(back));
  };
  return (
    <Steps
      step={step}
      onBack={() => setStep(previousStep(step) ?? 'photo')}
      picture={
        room && step !== 'photo' ? { src: wallSampleSrc(`${room.id}.jpg`), alt: room.label } : null
      }
      footer={
        step === 'go' ? (
          <>
            <button
              type="button"
              className={buttonClass('primary')}
              data-designer="sign-in"
              onClick={signIn}
            >
              {COPY.guestGo}
            </button>
            <p className={styles.help}>{COPY.guestGoNote}</p>
          </>
        ) : (
          <NextButtons step={step} disabled={!chosen} onNext={() => setStep(nextStep(step))} />
        )
      }
    >
      {step === 'photo' ? (
        <>
          <p>{COPY.guestPhoto}</p>
          <SampleRooms
            heading
            onPick={(file) => {
              setChosen(file);
              setDraft((d) => ({ ...d, room_type: sampleRoomOf(file)?.room_type ?? 'auto' }));
              setStep('room');
            }}
          />
          <p>
            <button type="button" className={buttonClass('secondary')} onClick={signIn}>
              {COPY.guestSignIn}
            </button>
          </p>
        </>
      ) : (
        <StepFields
          step={step}
          draft={draft}
          onChange={setDraft}
          features={features}
          reading={null}
          data={data}
          disabled={false}
          room={guestRoomOptions(band, setBand)}
        />
      )}
    </Steps>
  );
}

// ---- signed in --------------------------------------------------------------------------------------

/** A guest's choices, laid into the design once after sign-in. */
interface Seed {
  settings: WorkspaceSettings;
  band: WorkspaceBudgetBand | null;
}

type MemberCtx = Extract<WorkspaceCtx, { guest: false }>;

function MemberSteps({
  ctx,
  resume,
  brief,
  look,
  ideaId,
  libraryId,
  moodboardId,
  homeProject,
}: {
  ctx: MemberCtx;
  resume: boolean;
  brief: boolean;
  look: StyleSlug | null;
  ideaId: string | null;
  libraryId: string | null;
  moodboardId: string | null;
  homeProject: string | null;
}) {
  const [at, setAt] = useState<{
    id: string;
    step: DesignerStep;
    seed: Seed | null;
  } | null>(() => {
    const d = resume ? readDesignerDraft() : null;
    return d ? { id: d.project_id, step: d.step, seed: null } : null;
  });
  if (!at)
    return (
      <MemberPhoto
        ctx={ctx}
        source={
          moodboardId
            ? { kind: 'moodboard', id: moodboardId }
            : ideaId
              ? { kind: 'idea', id: ideaId }
              : null
        }
        libraryId={libraryId}
        homeProject={homeProject}
        onReady={setAt}
      />
    );
  return (
    <MemberProject
      key={at.id}
      ctx={ctx}
      id={at.id}
      initial={at.step}
      seed={at.seed}
      brief={brief}
      look={look}
      ideaId={ideaId}
      libraryId={libraryId}
      moodboardId={moodboardId}
      onNewPhoto={() => {
        dropDesignerDraft();
        setAt(null);
      }}
    />
  );
}

/** The picture's size in the browser, or null when it cannot be read there (the server checks too). */
async function pictureSize(file: File): Promise<{ width: number; height: number } | null> {
  try {
    const bmp = await createImageBitmap(file);
    const out = { width: bmp.width, height: bmp.height };
    bmp.close();
    return out;
  } catch {
    return null;
  }
}

function MemberPhoto({
  ctx: { ai, features },
  source,
  libraryId,
  homeProject,
  onReady,
}: {
  ctx: MemberCtx;
  source: { kind: 'idea' | 'moodboard'; id: string } | null;
  libraryId: string | null;
  homeProject: string | null;
  onReady: (d: { id: string; step: DesignerStep; seed: Seed | null }) => void;
}) {
  const online = useOnline();
  const inputRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  // What a guest chose before signing in, offered here and never started by itself.
  const [kept] = useState(() => {
    const d = readStoredDraft();
    const room = sampleRoomOf(d?.sample);
    return d && room
      ? { room, file: `${room.id}.jpg`, settings: d.settings, band: d.band ?? null }
      : null;
  });
  // A design can be filed in a project only while its own switch is on (the server refuses it else).
  const filed = on(features, 'studio_workspace_v2') ? homeProject : null;
  const from = useRef<{ sample: string | null; kept: boolean }>({ sample: null, kept: false });
  const intake = useIntake(async (setId) => {
    const sample = sampleRoomOf(from.current.sample);
    const created = await createProject({
      ...newProjectBody(setId, true, filed),
      ...(source
        ? { source }
        : sample
          ? { source: { kind: 'sample' as const, id: sample.id } }
          : {}),
    });
    if (!created.ok) return setError(refusalOf(created).text);
    const seed = from.current.kept && kept ? { settings: kept.settings, band: kept.band } : null;
    clearStoredDraft();
    onReady({ id: created.data.id, step: seed ? 'go' : 'room', seed });
  });
  const busy = !['idle', 'refused', 'error'].includes(intake.state.k) && !error;

  async function own(file: File) {
    setError(null);
    from.current = { sample: null, kept: false };
    const size = await pictureSize(file);
    if (size && photoTooSmall(size.width, size.height)) return setError(COPY.tooSmall);
    await intake.start(file);
  }
  async function sendSample(file: string, fromGuest: boolean) {
    setError(null);
    from.current = { sample: file, kept: fromGuest };
    try {
      const res = await fetch(wallSampleSrc(file));
      if (!res.ok) throw new Error('sample');
      const blob = await res.blob();
      await intake.start(new File([await blob.arrayBuffer()], file, { type: 'image/jpeg' }));
    } catch {
      setError(t('ws.err.network'));
    }
  }
  const s = intake.state;
  const problem = error ?? (s.k === 'refused' || s.k === 'error' ? s.text : null);
  return (
    <Steps
      step="photo"
      onBack={() => undefined}
      footer={
        <>
          <button type="button" className={buttonClass('primary')} disabled data-designer="next">
            {COPY.next}
          </button>
          <p className={styles.help}>{COPY.needPhoto}</p>
        </>
      }
    >
      <PhotoInput inputRef={inputRef} onFile={(file) => void own(file)} />
      {filed && on(features, 'mvx_project_context') ? (
        <ProjectContextChip projectId={filed} />
      ) : null}
      <LibraryFirst itemId={libraryId} />
      {!online ? <p role="status">{COPY.offline}</p> : null}
      {problem ? (
        <p className={styles.error} role="alert">
          {problem}
        </p>
      ) : null}
      {busy ? (
        <IntakeStatus intake={intake} onReplace={() => inputRef.current?.click()} />
      ) : (
        <>
          {kept ? (
            <div className={styles.panel} data-designer-kept="">
              <h2 className="t-title-3">{COPY.guestKeptTitle}</h2>
              <p className={styles.lede}>{COPY.guestKeptBody(kept.room.label)}</p>
              <p>
                <button
                  type="button"
                  className={buttonClass('secondary')}
                  disabled={!online}
                  onClick={() => ai.withConsent(() => void sendSample(kept.file, true))}
                >
                  {COPY.guestUse}
                </button>
              </p>
            </div>
          ) : null}
          <p>
            <button
              type="button"
              className={buttonClass('primary')}
              disabled={!online}
              data-designer="photo"
              onClick={() => ai.withConsent(() => inputRef.current?.click())}
            >
              {t('ws.photo.browse')}
            </button>
          </p>
          <p className={styles.help}>
            {t('ws.photo.hint')} {t('ws.photo.types')}
          </p>
          <SampleRooms
            heading
            disabled={!online}
            onPick={(file) => ai.withConsent(() => void sendSample(file, false))}
          />
        </>
      )}
    </Steps>
  );
}

function MemberProject({
  ctx: { ai, features },
  id,
  initial,
  seed,
  brief,
  look,
  ideaId,
  libraryId,
  moodboardId,
  onNewPhoto,
}: {
  ctx: MemberCtx;
  id: string;
  initial: DesignerStep;
  seed: Seed | null;
  brief: boolean;
  look: StyleSlug | null;
  ideaId: string | null;
  libraryId: string | null;
  moodboardId: string | null;
  onNewPhoto: () => void;
}) {
  const router = useRouter();
  const online = useOnline();
  const data = useWorkspaceData();
  const ws = useWorkspaceProject(id);
  useReadingControls(ws, features, online);
  const [step, setStep] = useState<DesignerStep>(initial);
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const going = useRef(false);
  const lost = useRef<{ key: string; sent: string } | null>(null);
  const p = ws.project;
  const draft = ws.draft;
  const photoTools = on(features, 'ahs_photo_tools');
  const modes = on(features, 'mvx_ai_modes');

  // AI-07 FR-3: the moodboard this design started from; on a resume, the one its pictures came from.
  const pieceBoard =
    moodboardId ?? (p && on(features, 'mvx_ai_references') ? designMoodboard(p) : null);

  // AI-03 FR-3, FR-6: the budget feel and the wall's direction are kept with the design's room.
  const room = useRoomOptions(
    id,
    [
      p?.settings.vastu ?? 'off',
      p?.settings.room_type ?? 'auto',
      (p?.vastu?.lines ?? []).join('|'),
    ].join('#'),
    looksOn(features) && online,
  );
  const bandWhenRead = useBandWhenRead(room);

  useEffect(() => writeDesignerDraft({ project_id: id, step }), [id, step]);

  // AI-04 FR-1: an empty room starts on Furnish, once, on the step that shows it. A job already on
  // the design (chosen here, on the phone or in the workspace) stays, and the question still asks.
  const jobSet = useRef(false);
  const emptyRoom = modes && photoTools && jobSuggestion(p?.reading ?? null) === 'furnish';

  // FR-7: the guest's choices, laid in once; else FR-2: the room follows the reading until chosen.
  const touched = useRef(seed !== null);
  const seeded = useRef(false);
  const lookDone = useRef(look === null);
  const briefDone = useRef(!brief);
  const lookId = data.styleLoad.items.find((i) => i.slug === look)?.id ?? null;
  const guess = p?.reading?.v3?.room_type_guess ?? null;
  useEffect(() => {
    if (!p) return;
    if (seed && !seeded.current) {
      seeded.current = true;
      ws.saveDraft({ ...draft, ...seed.settings });
      const kept = seed.band;
      if (kept) bandWhenRead((current) => (current === null ? kept : null));
      return;
    }
    // AI-03: the gallery's look, once, and never over a look this design already has.
    if (!lookDone.current && lookId) {
      lookDone.current = true;
      if (!draft.style_id) {
        ws.saveDraft({ ...draft, style_id: lookId });
        return;
      }
    }
    // UX-04 FR-4: Home's sentence, once, and never over one this design already has.
    if (!briefDone.current) {
      briefDone.current = true;
      const next = withBrief(draft, readBrief());
      dropBrief();
      if (next) {
        ws.saveDraft(next);
        return;
      }
    }
    // One save for both, so neither writes over the other when the reading arrives.
    let next = draft;
    if (!touched.current && guess) {
      touched.current = true;
      const read = fromRoomType(guess);
      if (read !== 'auto' && (!draft.room_type || draft.room_type === 'auto'))
        next = { ...next, room_type: read };
    }
    if (step === 'job' && emptyRoom && !jobSet.current) {
      jobSet.current = true;
      if (!draft.job && !draft.room_state && !draft.photo_flow && !draft.photo_tool)
        next = applyJob(next, 'furnish', photoTools, modes);
    }
    if (next !== draft) ws.saveDraft(next);
  }, [p, seed, lookId, guess, draft, ws, bandWhenRead, step, emptyRoom, photoTools, modes]);

  // A design deleted elsewhere: start again from the photo.
  const gone = ws.status === 'not_found';
  useEffect(() => {
    if (gone) onNewPhoto();
  }, [gone, onNewPhoto]);

  const paused = !!ai.status && (ai.status.paused || !ai.status.enabled);
  const gen = useMemo(
    () =>
      generateState({
        guest: false,
        hasPhoto: !!p?.source_file_id,
        online,
        running: false,
        sending,
        notSetUp: !on(features, 'ai_redesign'),
        paused,
        runElsewhere: false,
        limit: null,
        // Consent is asked on the press itself, once, and the choices stay as they are.
        consentNeeded: false,
        lastFailed: false,
        notARoom: modes && p?.reading?.refusal === 'not_a_room',
        uses: p?.uses ?? null,
      }),
    [p, online, sending, features, paused, modes],
  );

  async function run() {
    if (!p || going.current) return;
    going.current = true;
    setSending(true);
    setProblem(null);
    const settings = applyJob(draft, jobOf(draft), photoTools, modes);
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
    // The same press after a lost answer keeps its key, so it can never be charged twice.
    const sent = JSON.stringify(body);
    const key = lost.current?.sent === sent ? lost.current.key : newKey();
    const r = await ws.generate(body, key);
    lost.current = !r.ok && (r.status === 0 || r.status >= 500) ? { key, sent } : null;
    going.current = false;
    setSending(false);
    if (r.ok) {
      dropDesignerDraft();
      router.replace(workspacePath(id));
      return;
    }
    const why = refusalOf(r);
    if (why.kind === 'consent') ai.reloadStatus();
    setProblem(why.text || COPY.startFailed);
  }

  return (
    <Steps
      step={step}
      onBack={() => {
        const prev = previousStep(step);
        if (!prev || prev === 'photo') onNewPhoto();
        else setStep(prev);
      }}
      picture={
        p?.source_file_id
          ? {
              src: `/api/v1/files/${encodeURIComponent(p.source_file_id)}?variant=display`,
              alt: t('ws.versions.kind_original'),
            }
          : null
      }
      footer={
        step === 'go' ? (
          <>
            {gen.disabled ? null : (
              <p className={styles.help} data-designer-cost="">
                {proposalCost('generate', p?.uses)}
              </p>
            )}
            <button
              type="button"
              className={buttonClass('primary')}
              // The run uses the saved budget feel, so a save still on its way is waited for.
              disabled={gen.disabled || !p || !!room?.saving}
              data-designer="go"
              aria-busy={sending || undefined}
              onClick={() => ai.withConsent(() => void run())}
            >
              {COPY.go}
            </button>
            {gen.disabled ? (
              <p className={styles.help} role="status">
                {gen.line}
              </p>
            ) : null}
          </>
        ) : (
          <NextButtons step={step} onNext={() => setStep(nextStep(step))} />
        )
      }
    >
      {!online ? <p role="status">{COPY.offline}</p> : null}
      {ws.save === 'failed' ? (
        <p className={styles.error} role="alert">
          {COPY.saveFailed}{' '}
          <button type="button" className={styles.linkButton} onClick={() => ws.saveDraft(draft)}>
            {COPY.tryAgain}
          </button>
        </p>
      ) : null}
      {ws.status === 'failed' && !p ? (
        <p className={styles.error} role="alert">
          {COPY.loadFailed}{' '}
          <button type="button" className={styles.linkButton} onClick={ws.reload}>
            {t('ws.gen.try_again')}
          </button>
        </p>
      ) : null}
      {problem ? (
        <p className={styles.error} role="alert">
          {problem}
        </p>
      ) : null}
      {step !== 'go' && modes && p?.reading?.refusal === 'not_a_room' ? (
        <p className={styles.error} role="alert">
          {JOB_COPY.notARoom}
        </p>
      ) : null}
      {step === 'look' && p && on(features, 'mvx_ai_references') ? (
        <LookReferences
          project={p}
          online={online}
          ideaId={ideaId}
          libraryId={libraryId}
          moodboardId={moodboardId}
          withConsent={ai.withConsent}
          control={{ add: ws.addReference, patch: ws.patchReference, remove: ws.removeReference }}
          addBoard={ws.addBoardReferences}
        />
      ) : null}
      {step === 'look' && p && pieceBoard && on(features, 'mvx_moodboard_products') ? (
        <MoodboardPieces
          documentId={pieceBoard}
          sentence={draft.prompt ?? ''}
          online={online}
          onUse={(sentence) => ws.saveDraft(withSentence(draft, sentence))}
        />
      ) : null}
      <StepFields
        step={step}
        draft={draft}
        onChange={(next) => {
          if (next.room_type !== draft.room_type) touched.current = true;
          ws.saveDraft(next);
        }}
        features={features}
        reading={p?.reading ?? null}
        data={data}
        disabled={!p}
        settingsHref={workspacePath(id)}
        room={room}
        vastu={p?.vastu ?? null}
      />
    </Steps>
  );
}

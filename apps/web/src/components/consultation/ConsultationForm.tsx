'use client';

import {
  CONSULTATION_MESSAGE_MAX,
  CONSULTATION_MODE_LABELS,
  CONSULTATION_TIMELINE_LABELS,
  CONSULTATION_WINDOWS_MAX,
  consultationDayOk,
  ConsultationMode,
  ConsultationTimeline,
  type ConsultationWindow,
  type EnquiryLookInput,
  LocalityList,
  type ProBudgetBand,
  RoomType,
  withConceptNote,
  consultationPartFor,
  consultationPartsLeft,
} from '@tatva/contracts';
import { notesAsMessage } from '@tatva/core';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import styles from '../plan-studio/studio.module.css';
import { readNotesSummary } from '../canvas/canvas-client';
import { signInHref } from '../sharing/return-path';
import { enquireHref } from '@/lib/enquiry-look';
import { BUDGET_BANDS } from '@/lib/pro-registration';
import { memberFetch } from '@/lib/member-api';
import { forgetProjectContext, useProjectRead } from '@/lib/project-context';
import { ProjectContextChip } from '../member/ProjectContextChip';
import { LookCard, type ShownLook } from './LookCard';
import { type FormDraft, readDraft, writeDraft } from './consultation-draft';
import { consultationApi } from './consultation-client';
import {
  formPrefill,
  NO_PROJECT,
  type PrefillField,
  projectRefusal,
  type ProjectBody,
} from './consultation-project';
import { DayChoice } from './DayChoice';
import { ProjectPart } from './ProjectPart';
import {
  CONSULT_COPY,
  PART_LABELS,
  ROOM_LABELS,
  sendRefusal,
  todayInIndia,
} from './consultation-copy';

const NOTHING_TYPED: Pick<FormDraft, PrefillField> = {
  room: '',
  area: '',
  band: '',
  timeline: '',
  locality: '',
  pincode: '',
};

/**
 * HZ-09 (web): the structured consultation request to one professional. The answers are checked in
 * words before sending; one idempotency key per set of answers; on success the thread opens. The
 * answers stay in this tab until sent, so signing in or a reload does not lose them. The ticks about
 * the member's project are not kept: each is given again for each request (ProjectPart).
 * What the project already holds is filled in and marked (FR-2); an answer given here always wins.
 * Behind `mvx_consultation`. TODO(UX-03): replace the plain states with the shared states kit.
 */
export function ConsultationForm({
  professionalId,
  professionalName,
  slug,
  replies,
  sample = false,
  share = false,
  concepts = false,
  look = null,
  projectId: startWith = null,
  conceptId = null,
  notesFrom = null,
  prefill = false,
}: {
  professionalId: string;
  professionalName: string;
  slug: string;
  /** The professional's usual reply time, in words; null when there is no figure yet. */
  replies: string | null;
  /** A made-up profile, for trying Tatva. */
  sample?: boolean;
  /** `enquiry_project_share` is on: the owner may tick things from a project to share. */
  share?: boolean;
  /** Tatva AI concepts too (`ai_redesign` and `sharing`). */
  concepts?: boolean;
  /** INT-03: the look the member came from: the ids to send and what they stand for. */
  look?: { send: EnquiryLookInput; shown: ShownLook } | null;
  /** The home project the member came from (a shortlist entry). */
  projectId?: string | null;
  /** AI-12 FR-9: the Tatva AI picture "Ask a professional" was pressed on. */
  conceptId?: string | null;
  /** The moodboard whose notes start the message (MB-07 FR-6). Only the words go with it. */
  notesFrom?: string | null;
  /** `mvx_project_context` is on: the project's own answers are filled in. */
  prefill?: boolean;
}) {
  const router = useRouter();
  /** What was typed here. What the project fills is worked out below and never kept with it. */
  const [typed, setTyped] = useState<Pick<FormDraft, PrefillField>>(NOTHING_TYPED);
  /** Fields answered here, an emptied one included: the project never fills them again. */
  const [answered, setAnswered] = useState<readonly PrefillField[]>([]);
  const [mode, setMode] = useState<ConsultationMode>('message_first');
  const [windows, setWindows] = useState<ConsultationWindow[]>([]);
  const [message, setMessage] = useState('');
  const [project, setProject] = useState<ProjectBody>(NO_PROJECT);
  const [sentLook, setSentLook] = useState(look);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [off, setOff] = useState(false);
  const [signedOut, setSignedOut] = useState(false);
  // One key and one client message id per set of answers: a retry never sends twice, and changed
  // answers are a new request.
  const attempt = useRef<{ answers: string; key: string; msgId: string } | null>(null);

  const draftKey = `tatva-consultation-${slug}`;
  const [restored, setRestored] = useState(false);
  useEffect(() => {
    const d = readDraft(draftKey);
    if (d) {
      // The kept answers live in the browser only, so they arrive after the first paint.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setTyped({
        room: d.room,
        area: d.area,
        band: d.band,
        timeline: d.timeline,
        locality: d.locality,
        pincode: d.pincode,
      });
      setMode(d.mode);
      setWindows(d.windows);
      setMessage(d.message);
    }
    setRestored(true);
  }, [draftKey]);
  // AI-12 FR-9: the picture that came along carries its own line in the message, and takes it away again.
  const attached = conceptId !== null && !!project.concept_version_ids?.includes(conceptId);
  const [noted, setNoted] = useState(false);
  if (attached !== noted) {
    setNoted(attached);
    setMessage(withConceptNote(message, attached));
  }
  useEffect(() => {
    if (!restored) return;
    // The line belongs to the picture that came along, which is not kept with the answers.
    const own = noted ? withConceptNote(message, false) : message;
    writeDraft(draftKey, { ...typed, mode, windows, message: own });
  }, [restored, draftKey, typed, mode, windows, message, noted]);

  // MB-07 FR-6: the notes fill an empty message. One that is already there is the member's own, so
  // the notes only offer to take its place.
  const [notes, setNotes] = useState<ReturnType<typeof notesAsMessage> | 'failed' | null>(null);
  const [notesTry, setNotesTry] = useState(0);
  useEffect(() => {
    if (!notesFrom || !restored) return;
    let live = true;
    void readNotesSummary(notesFrom).then((r) => {
      if (!live) return;
      if (!r.ok) return setNotes('failed');
      const got = notesAsMessage(
        r.data.lines.map((l) => l.line),
        CONSULTATION_MESSAGE_MAX,
      );
      setNotes(got);
      setMessage((was) => (was.trim() ? was : got.text));
    });
    return () => {
      live = false;
    };
  }, [notesFrom, restored, notesTry]);
  const fromNotes = notes && notes !== 'failed' && notes.text ? notes : null;

  // FR-2: the project behind the request, read once it is chosen. No answer, or a refusal, fills nothing.
  const projectId = project.home_project_id ?? null;
  const { context } = useProjectRead(prefill ? projectId : null);
  const known = formPrefill(context, typed.room);
  const fromProject = (k: PrefillField) =>
    !typed[k] && !answered.includes(k) && known[k] !== undefined;
  const pick = <K extends PrefillField>(k: K): Pick<FormDraft, PrefillField>[K] =>
    fromProject(k) ? (known[k] as Pick<FormDraft, PrefillField>[K]) : typed[k];
  const room = pick('room');
  const area = pick('area');
  const band = pick('band');
  const timeline = pick('timeline');
  const pincode = pick('pincode');
  const tag = (k: PrefillField) => (fromProject(k) ? CONSULT_COPY.fromProject : undefined);
  const set = (next: Partial<Pick<FormDraft, PrefillField>>) => {
    setTyped((t) => ({ ...t, ...next }));
    setAnswered((a) => [...a, ...(Object.keys(next) as PrefillField[])]);
  };
  const [places, setPlaces] = useState<LocalityList['data']>([]);
  useEffect(() => {
    let live = true;
    void memberFetch('/locations', LocalityList).then((r) => {
      if (live && r.ok) setPlaces(r.data.data);
    });
    return () => {
      live = false;
    };
  }, []);
  // An area that is no longer listed is not shown, so it is not sent either.
  const place = places.find((l) => l.id === pick('locality')) ?? null;

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const next: Record<string, string> = {};
    if (!room) next.room = CONSULT_COPY.needRoom;
    if (!band) next.band = CONSULT_COPY.needBudget;
    if (!timeline) next.timeline = CONSULT_COPY.needTimeline;
    const areaN = area.trim() === '' ? null : Number(area);
    if (areaN !== null && (!Number.isInteger(areaN) || areaN < 20 || areaN > 100000))
      next.area = CONSULT_COPY.badArea;
    if (pincode.trim() !== '' && !/^[1-9][0-9]{5}$/.test(pincode.trim()))
      next.pincode = CONSULT_COPY.badPincode;
    const asked = windows.filter((w) => w.date);
    if (
      asked.some(
        (w) =>
          !consultationDayOk(w.date, todayInIndia()) ||
          !consultationPartsLeft(w.date).includes(w.part),
      )
    )
      next.windows = CONSULT_COPY.pastDay;
    else if (new Set(asked.map((w) => `${w.date}:${w.part}`)).size !== asked.length)
      next.windows = CONSULT_COPY.sameTime;
    setErrors(next);
    if (Object.keys(next).length > 0 || !room || !band || !timeline) {
      // The button is under the form: go to the first thing missing once it is marked.
      requestAnimationFrame(() =>
        form.querySelector<HTMLElement>('[aria-invalid="true"], [data-problem]')?.focus(),
      );
      return;
    }
    setBusy(true);
    setProblem(null);
    const body = {
      professional_id: professionalId,
      room_type: room,
      ...(areaN !== null ? { area_sqft: areaN } : {}),
      budget_band: band,
      timeline,
      ...(place ? { locality_id: place.id } : {}),
      ...(pincode.trim() ? { pincode: pincode.trim() } : {}),
      mode,
      windows: asked,
      ...(message.trim() ? { message: message.trim() } : {}),
      ...project,
      ...(sentLook ? { look: sentLook.send } : {}),
    };
    const answers = JSON.stringify(body);
    if (attempt.current?.answers !== answers)
      attempt.current = { answers, key: crypto.randomUUID(), msgId: crypto.randomUUID() };
    const r = await consultationApi.create(
      { ...body, client_msg_id: attempt.current.msgId },
      attempt.current.key,
    );
    setBusy(false);
    if (r.ok) {
      setRestored(false);
      writeDraft(draftKey, null);
      // "Update my project too" changed what the next request starts with.
      if (project.update_project && projectId) forgetProjectContext(projectId);
      router.push(`/messages/${r.data.conversation.id}`);
      return;
    }
    const aboutProject = projectRefusal(r, project);
    if (aboutProject) setProblem(aboutProject);
    else if (r.status === 404) setOff(true);
    else if (r.status === 401) setSignedOut(true);
    else setProblem(sendRefusal(r.status, r.code));
  }

  if (off)
    return (
      <div className={styles.accountPage}>
        <h1 className={styles.display}>{CONSULT_COPY.title}</h1>
        <p data-testid="consult-unavailable">{CONSULT_COPY.notAvailable}</p>
      </div>
    );
  if (signedOut)
    return (
      <div className={styles.accountPage}>
        <h1 className={styles.display}>{CONSULT_COPY.title}</h1>
        <p>
          {CONSULT_COPY.signIn}{' '}
          <a href={signInHref(enquireHref(slug, sentLook?.send, startWith, conceptId, notesFrom))}>
            {CONSULT_COPY.signInLink}
          </a>
        </p>
      </div>
    );
  return (
    <div className={styles.accountPage} data-testid="consult-form">
      <h1 className={styles.display}>{CONSULT_COPY.title}</h1>
      <p className={styles.muted}>
        {sample ? CONSULT_COPY.introSample : CONSULT_COPY.intro(professionalName)}
      </p>
      <p className={styles.muted} data-testid="consult-reply">
        {sample ? CONSULT_COPY.sampleNote : (replies ?? CONSULT_COPY.newToTatva)}
      </p>
      {Object.keys(known).some((k) => fromProject(k as PrefillField)) ? (
        <p className={styles.muted} data-testid="consult-prefilled">
          {CONSULT_COPY.prefilled}
        </p>
      ) : null}
      <form
        onSubmit={(e) => void submit(e)}
        noValidate
        style={{ display: 'grid', gap: 'var(--tv-space-16)' }}
      >
        {sentLook ? <LookCard look={sentLook.shown} onRemove={() => setSentLook(null)} /> : null}
        <Select
          label={CONSULT_COPY.room}
          value={room}
          error={errors.room}
          note={tag('room')}
          onChange={(v) => set({ room: v as RoomType })}
          options={RoomType.options.map((r) => [r, ROOM_LABELS[r]])}
        />
        <label className={styles.field}>
          <span>{CONSULT_COPY.area}</span>
          <input
            className={`${styles.input} ${errors.area ? styles.inputError : ''}`}
            inputMode="numeric"
            value={area}
            aria-invalid={errors.area ? true : undefined}
            onChange={(e) => set({ area: e.target.value.replace(/[^\d]/g, '') })}
          />
          <Note text={tag('area')} />
          {errors.area ? <span className={styles.error}>{errors.area}</span> : null}
        </label>
        <Select
          label={CONSULT_COPY.budget}
          value={band}
          error={errors.band}
          note={tag('band')}
          onChange={(v) => set({ band: v as ProBudgetBand })}
          options={BUDGET_BANDS.map((b) => [b.id, b.label])}
        />
        <Select
          label={CONSULT_COPY.timeline}
          value={timeline}
          error={errors.timeline}
          note={tag('timeline')}
          onChange={(v) => set({ timeline: v as ConsultationTimeline })}
          options={ConsultationTimeline.options.map((t) => [t, CONSULTATION_TIMELINE_LABELS[t]])}
        />
        {places.length > 0 ? (
          <Select
            label={CONSULT_COPY.locality}
            value={place?.id ?? ''}
            empty={CONSULT_COPY.noLocality}
            note={place ? tag('locality') : undefined}
            onChange={(v) => set({ locality: v })}
            options={places.map((l) => [l.id, l.name])}
          />
        ) : null}
        <label className={styles.field}>
          <span>{CONSULT_COPY.pincode}</span>
          <input
            className={`${styles.input} ${errors.pincode ? styles.inputError : ''}`}
            inputMode="numeric"
            maxLength={6}
            value={pincode}
            aria-invalid={errors.pincode ? true : undefined}
            onChange={(e) => set({ pincode: e.target.value.replace(/[^\d]/g, '') })}
          />
          <Note text={tag('pincode')} />
          {errors.pincode ? <span className={styles.error}>{errors.pincode}</span> : null}
        </label>
        <Select
          label={CONSULT_COPY.mode}
          value={mode}
          onChange={(v) => setMode((v || 'message_first') as ConsultationMode)}
          options={ConsultationMode.options.map((m) => [m, CONSULTATION_MODE_LABELS[m]])}
        />
        <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
          <legend>{CONSULT_COPY.times}</legend>
          {windows.map((w, i) => (
            <div key={i} className={styles.row}>
              <DayChoice
                value={w.date}
                onChange={(date) =>
                  setWindows(
                    windows.map((x, j) =>
                      j === i ? { ...x, date, part: consultationPartFor(date, x.part) } : x,
                    ),
                  )
                }
              />
              <label className={styles.field}>
                <span>{CONSULT_COPY.part}</span>
                <select
                  className={styles.select}
                  value={w.part}
                  onChange={(e) =>
                    setWindows(
                      windows.map((x, j) =>
                        j === i ? { ...x, part: e.target.value as ConsultationWindow['part'] } : x,
                      ),
                    )
                  }
                >
                  {consultationPartsLeft(w.date).map((p) => (
                    <option key={p} value={p}>
                      {PART_LABELS[p]}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                className={styles.btnGhost}
                onClick={() => setWindows(windows.filter((_, j) => j !== i))}
              >
                {CONSULT_COPY.remove}
              </button>
            </div>
          ))}
          {errors.windows ? (
            <p className={styles.error} tabIndex={-1} data-problem="">
              {errors.windows}
            </p>
          ) : null}
          {windows.length < CONSULTATION_WINDOWS_MAX ? (
            <button
              type="button"
              className={styles.btn}
              onClick={() => setWindows([...windows, { date: '', part: 'morning' }])}
            >
              {CONSULT_COPY.addTime}
            </button>
          ) : null}
        </fieldset>
        <label className={styles.field}>
          <span>{CONSULT_COPY.message}</span>
          <textarea
            className={styles.textarea}
            maxLength={CONSULTATION_MESSAGE_MAX}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
          />
          <span className={styles.caption}>
            {fromNotes && message === fromNotes.text
              ? `${CONSULT_COPY.fromNotes(fromNotes.used, fromNotes.total)} `
              : ''}
            {CONSULT_COPY.messageHint}
          </span>
        </label>
        {notes === 'failed' ? (
          <p className={styles.caption} role="status">
            {CONSULT_COPY.notesFailed}{' '}
            <button
              type="button"
              className={styles.btnGhost}
              onClick={() => {
                setNotes(null);
                setNotesTry((n) => n + 1);
              }}
            >
              {CONSULT_COPY.notesRetry}
            </button>
          </p>
        ) : fromNotes && message !== fromNotes.text ? (
          <div>
            <button
              type="button"
              className={styles.btnGhost}
              onClick={() => setMessage(fromNotes.text)}
            >
              {CONSULT_COPY.notesUse}
            </button>
          </div>
        ) : null}
        <ProjectPart
          share={share}
          concepts={concepts}
          startWith={startWith}
          conceptId={conceptId}
          onChange={setProject}
        />
        {prefill ? <ProjectContextChip projectId={projectId} /> : null}
        <p className={styles.muted} data-testid="consult-shared">
          {project.project_share || project.concept_version_ids
            ? CONSULT_COPY.sharedTicked
            : CONSULT_COPY.sharedNothing}
        </p>
        {problem ? (
          <p role="alert" className={styles.error}>
            {problem}
          </p>
        ) : null}
        <div>
          <button
            type="submit"
            className={styles.btnPrimary}
            disabled={busy}
            data-testid="consult-send"
          >
            {busy ? CONSULT_COPY.sending : CONSULT_COPY.send}
          </button>
        </div>
      </form>
    </div>
  );
}

/** Where a filled answer came from. */
const Note = ({ text }: { text?: string | undefined }) =>
  text ? <span className={styles.caption}>{text}</span> : null;

function Select({
  label,
  value,
  options,
  error,
  note,
  empty = CONSULT_COPY.choose,
  onChange,
}: {
  label: string;
  value: string;
  options: (readonly [string, string])[];
  error?: string | undefined;
  note?: string | undefined;
  empty?: string;
  onChange: (v: string) => void;
}) {
  return (
    <label className={styles.field}>
      <span>{label}</span>
      <select
        className={`${styles.select} ${error ? styles.inputError : ''}`}
        value={value}
        aria-invalid={error ? true : undefined}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">{empty}</option>
        {options.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
      <Note text={note} />
      {error ? <span className={styles.error}>{error}</span> : null}
    </label>
  );
}

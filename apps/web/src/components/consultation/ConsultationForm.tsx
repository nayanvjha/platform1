'use client';

import {
  CONSULTATION_MESSAGE_MAX,
  CONSULTATION_MODE_LABELS,
  CONSULTATION_TIMELINE_LABELS,
  CONSULTATION_WINDOWS_MAX,
  ConsultationMode,
  ConsultationTimeline,
  type ConsultationWindow,
  type EnquiryLookInput,
  type ProBudgetBand,
  RoomType,
} from '@tatva/contracts';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import styles from '../plan-studio/studio.module.css';
import { signInHref } from '../sharing/return-path';
import { enquireHref } from '@/lib/enquiry-look';
import { BUDGET_BANDS } from '@/lib/pro-registration';
import { LookCard, type ShownLook } from './LookCard';
import { readDraft, writeDraft } from './consultation-draft';
import { consultationApi } from './consultation-client';
import { NO_PROJECT, projectRefusal, type ProjectBody } from './consultation-project';
import { ProjectPart } from './ProjectPart';
import {
  CONSULT_COPY,
  PART_LABELS,
  ROOM_LABELS,
  sendRefusal,
  todayInIndia,
} from './consultation-copy';

/**
 * HZ-09 (web): the structured consultation request to one professional. The answers are checked in
 * words before sending; one idempotency key per set of answers; on success the thread opens. The
 * answers stay in this tab until sent, so signing in or a reload does not lose them. The ticks about
 * the member's project are not kept: each is given again for each request (ProjectPart).
 * Behind `mvx_consultation`. TODO(UX-03): replace the plain states with the shared states kit.
 */
export function ConsultationForm({
  professionalId,
  professionalName,
  slug,
  replies,
  share = false,
  concepts = false,
  look = null,
}: {
  professionalId: string;
  professionalName: string;
  slug: string;
  /** The professional's usual reply time, in words; null when there is no figure yet. */
  replies: string | null;
  /** `enquiry_project_share` is on: the owner may tick things from a project to share. */
  share?: boolean;
  /** Tatva AI concepts too (`ai_redesign` and `sharing`). */
  concepts?: boolean;
  /** INT-03: the look the member came from: the ids to send and what they stand for. */
  look?: { send: EnquiryLookInput; shown: ShownLook } | null;
}) {
  const router = useRouter();
  const [room, setRoom] = useState<RoomType | ''>('');
  const [area, setArea] = useState('');
  const [band, setBand] = useState<ProBudgetBand | ''>('');
  const [timeline, setTimeline] = useState<ConsultationTimeline | ''>('');
  const [pincode, setPincode] = useState('');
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
      setRoom(d.room);
      setArea(d.area);
      setBand(d.band);
      setTimeline(d.timeline);
      setPincode(d.pincode);
      setMode(d.mode);
      setWindows(d.windows);
      setMessage(d.message);
    }
    setRestored(true);
  }, [draftKey]);
  useEffect(() => {
    if (!restored) return;
    writeDraft(draftKey, { room, area, band, timeline, pincode, mode, windows, message });
  }, [restored, draftKey, room, area, band, timeline, pincode, mode, windows, message]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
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
    if (asked.some((w) => w.date < todayInIndia())) next.windows = CONSULT_COPY.pastDay;
    else if (new Set(asked.map((w) => `${w.date}:${w.part}`)).size !== asked.length)
      next.windows = CONSULT_COPY.sameTime;
    setErrors(next);
    if (Object.keys(next).length > 0 || !room || !band || !timeline) return;
    setBusy(true);
    setProblem(null);
    const body = {
      professional_id: professionalId,
      room_type: room,
      ...(areaN !== null ? { area_sqft: areaN } : {}),
      budget_band: band,
      timeline,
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
      <main className={styles.accountPage}>
        <h1 className={styles.display}>{CONSULT_COPY.title}</h1>
        <p data-testid="consult-unavailable">{CONSULT_COPY.notAvailable}</p>
      </main>
    );
  if (signedOut)
    return (
      <main className={styles.accountPage}>
        <h1 className={styles.display}>{CONSULT_COPY.title}</h1>
        <p>
          {CONSULT_COPY.signIn}{' '}
          <a href={signInHref(enquireHref(slug, sentLook?.send))}>{CONSULT_COPY.signInLink}</a>
        </p>
      </main>
    );
  return (
    <main className={styles.accountPage} data-testid="consult-form">
      <h1 className={styles.display}>{CONSULT_COPY.title}</h1>
      <p className={styles.muted}>{CONSULT_COPY.intro(professionalName)}</p>
      <p className={styles.muted} data-testid="consult-reply">
        {replies ?? CONSULT_COPY.newToTatva}
      </p>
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
          onChange={(v) => setRoom(v as RoomType)}
          options={RoomType.options.map((r) => [r, ROOM_LABELS[r]])}
        />
        <label className={styles.field}>
          <span>{CONSULT_COPY.area}</span>
          <input
            className={`${styles.input} ${errors.area ? styles.inputError : ''}`}
            inputMode="numeric"
            value={area}
            aria-invalid={errors.area ? true : undefined}
            onChange={(e) => setArea(e.target.value.replace(/[^\d]/g, ''))}
          />
          {errors.area ? <span className={styles.error}>{errors.area}</span> : null}
        </label>
        <Select
          label={CONSULT_COPY.budget}
          value={band}
          error={errors.band}
          onChange={(v) => setBand(v as ProBudgetBand)}
          options={BUDGET_BANDS.map((b) => [b.id, b.label])}
        />
        <Select
          label={CONSULT_COPY.timeline}
          value={timeline}
          error={errors.timeline}
          onChange={(v) => setTimeline(v as ConsultationTimeline)}
          options={ConsultationTimeline.options.map((t) => [t, CONSULTATION_TIMELINE_LABELS[t]])}
        />
        <label className={styles.field}>
          <span>{CONSULT_COPY.pincode}</span>
          <input
            className={`${styles.input} ${errors.pincode ? styles.inputError : ''}`}
            inputMode="numeric"
            maxLength={6}
            value={pincode}
            aria-invalid={errors.pincode ? true : undefined}
            onChange={(e) => setPincode(e.target.value.replace(/[^\d]/g, ''))}
          />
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
              <label className={styles.field}>
                <span>{CONSULT_COPY.day}</span>
                <input
                  type="date"
                  min={todayInIndia()}
                  className={styles.input}
                  value={w.date}
                  onChange={(e) =>
                    setWindows(
                      windows.map((x, j) => (j === i ? { ...x, date: e.target.value } : x)),
                    )
                  }
                />
              </label>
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
                  {(Object.keys(PART_LABELS) as (keyof typeof PART_LABELS)[]).map((p) => (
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
          {errors.windows ? <p className={styles.error}>{errors.windows}</p> : null}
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
          <span className={styles.caption}>{CONSULT_COPY.messageHint}</span>
        </label>
        <ProjectPart share={share} concepts={concepts} onChange={setProject} />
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
    </main>
  );
}

function Select({
  label,
  value,
  options,
  error,
  onChange,
}: {
  label: string;
  value: string;
  options: (readonly [string, string])[];
  error?: string | undefined;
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
        <option value="">{CONSULT_COPY.choose}</option>
        {options.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
      {error ? <span className={styles.error}>{error}</span> : null}
    </label>
  );
}

'use client';

import {
  ASSIST_AVOID_COLOURS,
  BRIEF_ROOM_LABEL,
  STYLE_SPECS,
  type AiStatus,
  type CanvasElement,
  type CanvasImportCandidate,
  type MoodboardAssistBody,
  type MoodboardAssistPreview,
  type MoodboardAssistState,
  type RoomType,
} from '@tatva/contracts';
import { useEffect, useRef, useState } from 'react';
import { giveAiConsent, readAiStatus } from '@/components/ai-helpers/ai-client';
import { Button } from '@/components/ui/Button';
import { ConsentBody } from '@/components/ai-helpers/AiFrame';
import {
  applyAssist,
  importCandidates,
  latestAssist,
  previewAssist,
  readAssist,
  startAssist,
} from './canvas-client';
import styles from './canvas.module.css';

const LOOK_MS = 2000;
const FAILED = 'Tatva AI could not finish this. Your saves were not changed and nothing was used.';
const day = (iso: string) =>
  new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
const picks = (d: MoodboardAssistState['directions'][number]) => {
  const n = d.picks.saves.length + d.picks.products.length;
  return `${n} ${n === 1 ? 'pick' : 'picks'}`;
};
const limitWords = (at: unknown) =>
  `You have used this month’s Tatva AI allowance.${typeof at === 'string' ? ` It resets on ${day(at)}.` : ''}`;

/**
 * MB-08 (`features.mvx_moodboard_assist`): the web side of "Suggest with Tatva AI". Words and colour
 * values are sent, never a picture. Up to three directions come back; only Apply writes to the
 * moodboard, and Undo takes it off as one step.
 */
export function AssistDialog({
  docId,
  version,
  saved,
  onApplied,
  onClose,
}: {
  docId: string;
  version: number;
  /** Every change here is on the server, so picks can be laid on it. */
  saved: boolean;
  onApplied: (elements: CanvasElement[], version: number) => void;
  onClose: () => void;
}) {
  const [status, setStatus] = useState<AiStatus | null>(null);
  const [brief, setBrief] = useState<MoodboardAssistBody['brief']>({ room: 'living' });
  const [saves, setSaves] = useState<CanvasImportCandidate[]>([]);
  const [chosen, setChosen] = useState<string[]>([]);
  const [run, setRun] = useState<MoodboardAssistState | null>(null);
  const [editing, setEditing] = useState(false);
  const [preview, setPreview] = useState<{ i: number; got: MoodboardAssistPreview } | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [looks, setLooks] = useState(0);
  const key = useRef<string | null>(null);
  /** The person chose for themselves: from then on the room no longer changes what is chosen. */
  const touched = useRef(false);

  useEffect(() => {
    let live = true;
    void readAiStatus().then((r) => live && r.ok && setStatus(r.data));
    void latestAssist(docId).then((r) => {
      if (!live || !r.ok || !r.data.run) return;
      setRun(r.data.run);
      setBrief(r.data.run.brief);
    });
    return () => {
      live = false;
    };
  }, [docId]);

  // FR-1: the newest saves of the project's room are chosen first, so another room asks again.
  const { room } = brief;
  useEffect(() => {
    if (touched.current) return;
    let live = true;
    void importCandidates(docId, 'boards', room).then((r) => {
      if (!live || !r.ok || touched.current) return;
      setSaves(r.data.data.slice(0, 24));
      setChosen(r.data.data.slice(0, 6).map((c) => c.id));
    });
    return () => {
      live = false;
    };
  }, [docId, room]);

  const working = run?.status === 'working';
  const runId = run?.run_id;
  useEffect(() => {
    if (!working || !runId) return;
    let live = true;
    const t = setTimeout(() => {
      void readAssist(docId, runId).then((r) => {
        if (!live) return;
        if (r.ok) setRun(r.data);
        // No answer is not a failed run: say so and look again.
        setNote(r.ok ? '' : 'We could not check on this. It may still be working.');
        setLooks((n) => n + 1);
      });
    }, LOOK_MS);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [working, runId, looks, docId]);

  const cap = status?.capabilities.moodboard;
  const ask = async (b: MoodboardAssistBody['brief']) => {
    setBusy(true);
    setNote('');
    setPreview(null);
    key.current ??= crypto.randomUUID();
    const r = await startAssist(docId, { brief: b, save_item_ids: chosen }, key.current);
    setBusy(false);
    if (r.ok || r.status) key.current = null;
    if (!r.ok) {
      if (r.code === 'AI_LIMIT_REACHED') return setNote(limitWords(r.details.reset_at));
      if (r.code === 'AI_CONSENT_REQUIRED') {
        void readAiStatus().then((s) => s.ok && setStatus(s.data));
        return setNote('Tatva AI needs your agreement first.');
      }
      return setNote(
        r.status
          ? 'This did not start and nothing was used. Try again.'
          : 'Connect to the internet to ask Tatva AI.',
      );
    }
    setBrief(b);
    setEditing(false);
    const state = await readAssist(docId, r.data.run_id);
    if (state.ok) setRun(state.data);
    else setNote('Close this and open it again to see how it went.');
  };
  const look = async (i: number) => {
    if (!run) return;
    setNote('');
    const r = await previewAssist(docId, run.run_id, i);
    if (r.ok) setPreview({ i, got: r.data });
    else setNote('The preview did not load. Try again.');
  };
  const apply = async () => {
    if (!run || !preview) return;
    if (!saved) return setNote('Your last changes are still saving. Try again in a moment.');
    setBusy(true);
    const r = await applyAssist(docId, run.run_id, preview.i, version);
    setBusy(false);
    if (r.ok) onApplied(r.data.elements, r.data.version);
    else setNote('This was not added. Your moodboard has not changed. Try again.');
  };
  const agree = async () => {
    const id = status?.consent.notice_id;
    if (!id) return setNote('The notice did not load. Try again.');
    setBusy(true);
    const r = await giveAiConsent(id);
    setBusy(false);
    if (!r.ok) return setNote('Your choice was not saved. Try again.');
    const s = await readAiStatus();
    if (s.ok) setStatus(s.data);
  };

  const done = run?.status === 'done' && !editing;
  const reached = cap?.remaining === 0;
  const items = preview?.got.items ?? [];
  const w = Math.max(1, ...items.map((i) => i.x + i.w));
  const h = Math.max(1, ...items.map((i) => i.y + i.h));
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="assist-title"
      className={styles.dialog}
      data-testid="assist-dialog"
      onKeyDown={(e) => e.key === 'Escape' && onClose()}
    >
      <h2 id="assist-title">Suggest with Tatva AI</h2>
      <p className={styles.muted}>
        Suggestions only. Colours and picks come from your saves and the Tatva catalogue.
      </p>
      {cap?.remaining ? <p className={styles.muted}>{cap.remaining} left this month.</p> : null}
      {reached ? <p role="status">{limitWords(cap?.reset_at)}</p> : null}
      {working && !editing ? (
        <p role="status" data-testid="assist-working">
          {run.message}.
        </p>
      ) : done && preview ? (
        <>
          <h3>{run.directions[preview.i]!.name}</h3>
          <div
            role="img"
            aria-label={items.map((i) => i.name).join(', ')}
            className={styles.assistStage}
            style={{ aspectRatio: `${w} / ${h}` }}
          >
            {items.map((i, n) => (
              <div
                key={n}
                style={{
                  left: `${(i.x / w) * 100}%`,
                  top: `${(i.y / h) * 100}%`,
                  width: `${(i.w / w) * 100}%`,
                  height: `${(i.h / h) * 100}%`,
                  // The direction's own colours, drawn as they are; not theme colours.
                  ...(i.hex ? { background: i.hex } : {}),
                  ...(i.picture_url
                    ? { backgroundImage: `url(${JSON.stringify(i.picture_url)})` }
                    : {}),
                }}
              >
                {i.hex || i.picture_url ? null : i.name}
              </div>
            ))}
          </div>
          <p className={styles.muted}>Nothing is on your moodboard yet.</p>
          <div className={styles.dialogActions}>
            <button type="button" className={styles.textButton} onClick={() => setPreview(null)}>
              Discard
            </button>
            <Button disabled={busy} onClick={() => void apply()}>
              Apply direction
            </Button>
          </div>
        </>
      ) : done ? (
        <>
          <ul className={styles.importGrid} aria-label="Directions">
            {run.directions.map((d, i) => (
              <li key={d.name} data-testid="assist-direction">
                <h3>{d.name}</h3>
                <span aria-hidden="true" className={styles.paletteStrip}>
                  {d.palette.map((c) => (
                    <span key={c.hex} style={{ background: c.hex }} />
                  ))}
                </span>
                <p>
                  Colours: {d.palette.map((c) => c.name).join(', ')}. Materials and furniture:{' '}
                  {[...d.materials.slice(0, 3), ...d.furniture.slice(0, 3)].join(', ')}.
                </p>
                <p className={styles.muted}>
                  {d.why} {picks(d)}.{run.applied_direction === i ? ' On your moodboard.' : ''}
                </p>
                <button
                  type="button"
                  className={styles.textButton}
                  aria-label={`Preview ${d.name}`}
                  onClick={() => void look(i)}
                >
                  Preview
                </button>{' '}
                <button
                  type="button"
                  className={styles.textButton}
                  aria-label={`More like ${d.name}, uses one Tatva AI design`}
                  disabled={busy || reached}
                  onClick={() => void ask({ ...brief, note: `More like ${d.name}.` })}
                >
                  More like this (uses one)
                </button>
              </li>
            ))}
          </ul>
          <button type="button" className={styles.textButton} onClick={() => setEditing(true)}>
            Change the brief
          </button>
        </>
      ) : (
        <>
          {run && !editing ? <p role="alert">{run.message || FAILED}</p> : null}
          <div className={styles.fields}>
            <label>
              Room{' '}
              <select
                value={brief.room}
                onChange={(e) => setBrief({ ...brief, room: e.target.value as RoomType })}
              >
                {Object.entries(BRIEF_ROOM_LABEL).map(([r, l]) => (
                  <option key={r} value={r}>
                    {l}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Style{' '}
              <select
                value={brief.style ?? ''}
                onChange={(e) => setBrief({ ...brief, style: e.target.value || undefined })}
              >
                <option value="">Any style</option>
                {STYLE_SPECS.map((s) => (
                  <option key={s.slug} value={s.display_name}>
                    {s.display_name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Anything else (optional){' '}
              <input
                type="text"
                maxLength={200}
                value={brief.note ?? ''}
                onChange={(e) => setBrief({ ...brief, note: e.target.value || undefined })}
              />
            </label>
          </div>
          <fieldset className={`${styles.fields} ${styles.assistChoices}`}>
            <legend>Colours to avoid</legend>
            {ASSIST_AVOID_COLOURS.map((c) => {
              const list = brief.avoid_colours ?? [];
              const on = list.includes(c.hex);
              return (
                <label key={c.hex}>
                  <input
                    type="checkbox"
                    checked={on}
                    disabled={!on && list.length >= 5}
                    onChange={() => {
                      const next = on ? list.filter((x) => x !== c.hex) : [...list, c.hex];
                      setBrief({ ...brief, avoid_colours: next.length ? next : undefined });
                    }}
                  />
                  {c.name}
                </label>
              );
            })}
          </fieldset>
          <fieldset className={styles.fields}>
            <legend>Your saves, {chosen.length} of 12 chosen</legend>
            {saves.length < 4 ? (
              <p className={styles.muted}>
                Save a few ideas first. Suggestions work best with 4 or more.
              </p>
            ) : null}
            {saves.map((c) => {
              const on = chosen.includes(c.id);
              return (
                <label key={c.id}>
                  <input
                    type="checkbox"
                    checked={on}
                    disabled={!on && chosen.length >= 12}
                    onChange={() => {
                      touched.current = true;
                      setChosen(on ? chosen.filter((x) => x !== c.id) : [...chosen, c.id]);
                    }}
                  />
                  {c.title}
                </label>
              );
            })}
          </fieldset>
          {status?.consent.required ? (
            <>
              <h3>Before we use Tatva AI</h3>
              <p>
                For a moodboard, your brief and the tags and colours of the saves you choose are
                sent. No picture is sent.
              </p>
              <ConsentBody />
              <Button disabled={busy} onClick={() => void agree()}>
                Agree and continue
              </Button>
            </>
          ) : cap && !cap.enabled ? (
            <p>Tatva AI suggestions are switched off right now.</p>
          ) : (
            <Button disabled={busy || reached} onClick={() => void ask(brief)}>
              Suggest (uses one Tatva AI design)
            </Button>
          )}
        </>
      )}
      <p className={styles.muted} role="status">
        {note}
      </p>
      <div className={styles.dialogActions}>
        <button type="button" className={styles.textButton} onClick={onClose}>
          Close
        </button>
      </div>
    </div>
  );
}

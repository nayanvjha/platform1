'use client';

import {
  SITE_ANSWER_MAX,
  SITE_QUESTION_MAX,
  type FirmSite,
  type FirmSiteStage,
  type SitePhoto,
  type SiteQuestion,
  type SiteStage,
} from '@tatva/contracts';
import { buttonClass } from '@tatva/ui-web';
import { Button } from '@tatva/ui-web/ui/Button';
import { Field, SelectField, TextAreaField } from '@tatva/ui-web/ui/Field';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { photosProblem } from '@/lib/job-hub';
import { dayText } from '@/lib/job-estimate';
import type { MemberResult } from '@/lib/member-api';
import quote from '../quote.module.css';
import { FIRM_PATHS } from './firm-client';
import { siteApi, siteProblem, type SiteApi } from './site-api';
import styles from './site.module.css';
import { useFirmRead } from './use-firm-read';

const STAGE: Record<SiteStage, string> = {
  measured: 'Site measured',
  boards_cut: 'Boards cut',
  made: 'Made in the workshop',
  delivered: 'Delivered',
  fitted: 'Fitted',
};
/** A photo is checked for viruses before anyone sees it, which takes seconds. */
const CHECK_EVERY_MS = 3_000;
const CHECKS = 10;

type Save = (work: () => Promise<MemberResult<FirmSite>>) => Promise<boolean>;

/**
 * What is done, what comes next and what is still open, against the version the client agreed
 * to. Before that there is only what it waits for.
 */
export function SiteWork({
  api,
  client,
  onProposal,
}: {
  api: SiteApi;
  client: string;
  onProposal?: (() => void) | undefined;
}) {
  const { data, wait } = useFirmRead(useCallback(() => api.read(), [api]));
  if (!data) return wait;
  return <SiteView api={api} client={client} first={data} onProposal={onProposal} />;
}

export function SiteView({
  api,
  client,
  first,
  onProposal,
}: {
  api: SiteApi;
  client: string;
  first: FirmSite;
  onProposal?: (() => void) | undefined;
}) {
  const [site, setSite] = useState(first);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [checks, setChecks] = useState(0);
  const checking = [...site.stages, ...site.questions].some((x) =>
    x.photos.some((p) => p.thumb_path === null),
  );
  useEffect(() => {
    if (!checking || busy || checks >= CHECKS) return;
    let live = true;
    const t = setTimeout(
      () =>
        void api.read().then((r) => {
          if (!live) return;
          if (r.ok) setSite(r.data);
          setChecks((n) => n + 1);
        }),
      CHECK_EVERY_MS,
    );
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [api, checking, busy, checks]);
  const save: Save = async (work) => {
    setBusy(true);
    setProblem(null);
    const r = await work();
    setBusy(false);
    if (r.ok) {
      setSite(r.data);
      setChecks(0);
    } else setProblem(siteProblem(r));
    return r.ok;
  };
  const { agreed, can_write: write } = site;
  const toProposal = (primary: boolean) =>
    onProposal ? (
      <div>
        <Button variant={primary ? 'primary' : 'secondary'} onClick={onProposal}>
          Open the proposal
        </Button>
      </div>
    ) : null;
  if (!agreed)
    return (
      <section className={quote.stack} aria-labelledby="site-title">
        <h2 id="site-title" className="t-title-2">
          Work starts when {client} agrees
        </h2>
        <p className={quote.muted}>
          The steps, photos and questions of the work appear here, for exactly the version they say
          yes to.
        </p>
        {toProposal(true)}
      </section>
    );
  const now = site.stages.find((s) => s.done_at === null);
  const last = [...site.stages].reverse().find((s) => s.done_at !== null);
  const open = site.questions.filter((q) => q.answer === null);
  const answered = site.questions.filter((q) => q.answer !== null);
  const design = agreed.design_version;
  return (
    <section className={quote.stack} aria-labelledby="site-title">
      <div className={quote.tight}>
        <h2 id="site-title" className="t-title-2">
          {now ? `Next: ${STAGE[now.stage].toLowerCase()}` : 'All steps are done'}
        </h2>
        <p className={quote.muted} data-testid="site-version">
          {client} agreed to{' '}
          {design === null ? `quote version ${agreed.version}` : `version ${design} of the room`} on{' '}
          {dayText(agreed.at)}. The work follows that version.
        </p>
      </div>
      {agreed.moved_on ? (
        <div className={styles.note} role="note">
          <p>
            The design has changed since. Do not build the new one before {client} agrees to it.
          </p>
          {toProposal(false)}
        </div>
      ) : null}
      {problem ? <p role="alert">{problem}</p> : null}
      <ol className={quote.rows} data-testid="site-stages">
        {site.stages.map((s) => (
          <Stage
            key={s.stage}
            s={s}
            now={s === now}
            undo={s === last}
            version={agreed.version}
            write={write}
            busy={busy}
            save={save}
            api={api}
          />
        ))}
      </ol>
      <section className={quote.tight} aria-labelledby="site-questions">
        <h3 id="site-questions" className="t-title-3">
          {open.length === 0
            ? 'No open questions'
            : open.length === 1
              ? 'One open question'
              : `${open.length} open questions`}
        </h3>
        {site.rooms.length > 1 ? (
          <p className={quote.muted}>Questions belong to the job, so every room shows them.</p>
        ) : null}
        <ul className={quote.rows} data-testid="site-open">
          {open.map((q) => (
            <Question key={q.id} q={q} write={write} busy={busy} save={save} api={api} />
          ))}
        </ul>
        {write ? <Ask busy={busy} save={save} api={api} /> : null}
        {answered.length ? (
          <details>
            <summary>Answered ({answered.length})</summary>
            <ul className={quote.rows}>
              {answered.map((q) => (
                <Question key={q.id} q={q} write={false} busy={busy} save={save} api={api} />
              ))}
            </ul>
          </details>
        ) : null}
      </section>
    </section>
  );
}

function Stage({
  s,
  now,
  undo,
  version,
  write,
  busy,
  save,
  api,
}: {
  s: FirmSiteStage;
  now: boolean;
  undo: boolean;
  version: number;
  write: boolean;
  busy: boolean;
  save: Save;
  api: SiteApi;
}) {
  const [giving, setGiving] = useState(false);
  const name = STAGE[s.stage];
  const says = s.done_at
    ? `Done ${dayText(s.done_at)}${s.done_version === version ? '' : `, for quote version ${s.done_version}`}`
    : s.due
      ? `${s.late ? 'Late. It was due' : 'Due'} ${dayText(s.due)}`
      : 'No day yet';
  return (
    <li className={styles.item} aria-current={now ? 'step' : undefined}>
      <div className={styles.head}>
        <div className={quote.tight}>
          <strong>{name}</strong>
          <span className={s.late ? styles.late : quote.small}>{says}</span>
          {!s.done_at && s.moved ? (
            <span className={quote.small}>The day was moved: {s.moved}</span>
          ) : null}
        </div>
        {write && !giving ? (
          <div className={s.done_at ? `${quote.actions} ${styles.flush}` : quote.actions}>
            {now ? (
              <Button
                loading={busy}
                loadingLabel="Saving"
                aria-label={`Mark done: ${name}`}
                onClick={() => void save(() => api.stage(s.stage, { done: true }))}
              >
                Mark done
              </Button>
            ) : null}
            {s.done_at ? null : (
              <Button
                variant={now ? 'secondary' : 'tertiary'}
                disabled={busy}
                aria-label={`${s.due ? 'Move the day' : 'Give a day'}: ${name}`}
                onClick={() => setGiving(true)}
              >
                {s.due ? 'Move the day' : 'Give a day'}
              </Button>
            )}
            {undo ? (
              <Button
                variant="tertiary"
                disabled={busy}
                aria-label={`Not done after all: ${name}`}
                onClick={() => void save(() => api.stage(s.stage, { done: false }))}
              >
                Not done after all
              </Button>
            ) : null}
            {s.due ? (
              <AddPhotos label={name} busy={busy} save={save} api={api} on={{ stage: s.stage }} />
            ) : null}
          </div>
        ) : null}
      </div>
      {giving ? (
        <Day s={s} busy={busy} save={save} api={api} onClose={() => setGiving(false)} />
      ) : null}
      <Photos of={name} list={s.photos} />
    </li>
  );
}

function Day({
  s,
  busy,
  save,
  api,
  onClose,
}: {
  s: FirmSiteStage;
  busy: boolean;
  save: Save;
  api: SiteApi;
  onClose: () => void;
}) {
  const [due, setDue] = useState(s.due ?? '');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<'day' | 'reason' | null>(null);
  const moving = s.due !== null;
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!due) return setError('day');
    if (due === s.due) return onClose();
    if (moving && reason.trim().length < 5) return setError('reason');
    setError(null);
    const body = moving ? { due, reason: reason.trim() } : { due };
    if (await save(() => api.stage(s.stage, body))) onClose();
  };
  return (
    <form className={styles.form} noValidate onSubmit={(e) => void submit(e)}>
      <Field
        label="Day"
        type="date"
        value={due}
        error={error === 'day' ? 'Choose a day.' : null}
        onChange={(e) => setDue(e.target.value)}
      />
      {moving ? (
        <Field
          label="Why it moves"
          value={reason}
          maxLength={280}
          error={error === 'reason' ? 'Say in a few words why the day moves.' : null}
          onChange={(e) => setReason(e.target.value)}
        />
      ) : null}
      <div className={quote.actions}>
        <Button type="submit" variant="secondary" loading={busy} loadingLabel="Saving">
          Save the day
        </Button>
        <Button variant="tertiary" onClick={onClose}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function Question({
  q,
  write,
  busy,
  save,
  api,
}: {
  q: SiteQuestion;
  write: boolean;
  busy: boolean;
  save: Save;
  api: SiteApi;
}) {
  const [text, setText] = useState<string | null>(null);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (text?.trim()) void save(() => api.answer(q.id, text.trim()));
  };
  return (
    <li className={styles.item}>
      <div className={styles.head}>
        <div className={quote.tight}>
          <strong>{q.question}</strong>
          {q.answer ? <span>{q.answer}</span> : null}
          <span className={q.late ? styles.late : quote.small}>
            {q.answered_at
              ? `Answered${q.answered_by ? ` by ${q.answered_by}` : ''}, ${dayText(q.answered_at)}`
              : `Asked${q.asked_by ? ` by ${q.asked_by}` : ''}, ${dayText(q.asked_at)}${
                  q.due
                    ? `. ${q.late ? 'Late. It was needed by' : 'Needed by'} ${dayText(q.due)}`
                    : ''
                }`}
          </span>
        </div>
        {write && text === null ? (
          <div className={quote.actions}>
            <Button
              variant="secondary"
              disabled={busy}
              aria-label={`Answer: ${q.question}`}
              onClick={() => setText('')}
            >
              Answer
            </Button>
            <AddPhotos
              label={q.question}
              busy={busy}
              save={save}
              api={api}
              on={{ question_id: q.id }}
            />
          </div>
        ) : null}
      </div>
      {write && text !== null ? (
        <form className={styles.form} onSubmit={submit}>
          <TextAreaField
            label="The answer"
            rows={2}
            maxLength={SITE_ANSWER_MAX}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <div className={quote.actions}>
            <Button
              type="submit"
              variant="secondary"
              disabled={!text.trim()}
              loading={busy}
              loadingLabel="Saving"
            >
              Save the answer
            </Button>
            <Button variant="tertiary" onClick={() => setText(null)}>
              Cancel
            </Button>
          </div>
        </form>
      ) : null}
      <Photos of={q.question} list={q.photos} />
    </li>
  );
}

function Ask({ busy, save, api }: { busy: boolean; save: Save; api: SiteApi }) {
  const [asking, setAsking] = useState(false);
  const [text, setText] = useState('');
  const [due, setDue] = useState('');
  if (!asking)
    return (
      <div>
        <Button variant="secondary" disabled={busy} onClick={() => setAsking(true)}>
          Write down a question
        </Button>
      </div>
    );
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim() || !(await save(() => api.ask(text.trim(), due || null)))) return;
    setText('');
    setDue('');
    setAsking(false);
  };
  return (
    <form className={styles.form} onSubmit={(e) => void submit(e)}>
      <Field
        label="What has to be settled"
        value={text}
        maxLength={SITE_QUESTION_MAX}
        onChange={(e) => setText(e.target.value)}
      />
      <Field
        label="Needed by"
        helper="You can leave this empty."
        type="date"
        value={due}
        onChange={(e) => setDue(e.target.value)}
      />
      <div className={quote.actions}>
        <Button
          type="submit"
          variant="secondary"
          disabled={!text.trim()}
          loading={busy}
          loadingLabel="Saving"
        >
          Save the question
        </Button>
        <Button variant="tertiary" onClick={() => setAsking(false)}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function AddPhotos({
  label,
  busy,
  save,
  api,
  on,
}: {
  label: string;
  busy: boolean;
  save: Save;
  api: SiteApi;
  on: Parameters<SiteApi['photo']>[1];
}) {
  const [wrong, setWrong] = useState<string | null>(null);
  const add = async (files: File[]) => {
    const problem = photosProblem(files);
    setWrong(problem);
    if (problem) return;
    // One after another, so the ones before a failed one are kept.
    for (const f of files) if (!(await save(() => api.photo(f, on)))) return;
  };
  return (
    <>
      <label className={`${buttonClass('tertiary')} ${styles.pick}`}>
        Add photos
        <input
          type="file"
          multiple
          accept="image/jpeg,image/png,image/webp"
          aria-label={`Add photos: ${label}`}
          disabled={busy}
          onChange={(e) => {
            const files = [...(e.target.files ?? [])];
            e.target.value = '';
            if (files.length) void add(files);
          }}
        />
      </label>
      {wrong ? <p role="alert">{wrong}</p> : null}
    </>
  );
}

function Photos({ of, list }: { of: string; list: SitePhoto[] }) {
  if (list.length === 0) return null;
  return (
    <ul className={styles.photos}>
      {list.map((p, i) => (
        <li key={p.id}>
          {p.thumb_path ? (
            <a
              href={`/api/v1${p.display_path ?? p.thumb_path}`}
              target="_blank"
              rel="noreferrer"
              aria-label={`${of}, photo ${i + 1}. Opens in a new tab`}
            >
              {/* A short-lived signed picture from the API: next/image must not keep a copy. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`/api/v1${p.thumb_path}`} alt={`${of}, photo ${i + 1}`} />
            </a>
          ) : (
            <span className={quote.small}>Checking the photo</span>
          )}
        </li>
      ))}
    </ul>
  );
}

/**
 * On the job's page: a way to the site work of each room the client agreed to, or the work itself for
 * whoever cannot open a room (a designer sees no prices) and for a quote that was not made from one.
 */
export function JobSite({
  firmId,
  jobId,
  client,
  rooms,
}: {
  firmId: string;
  jobId: string;
  client: string;
  rooms: boolean;
}) {
  const [room, setRoom] = useState<string>();
  const api = useMemo(() => siteApi(firmId, jobId, room), [firmId, jobId, room]);
  const { data } = useFirmRead(useCallback(() => api.read(), [api]));
  if (!data?.agreed) return null;
  if (!rooms || !data.agreed.room_id)
    return (
      <>
        {data.rooms.length > 1 && data.agreed.room_id ? (
          <SelectField
            label="Site work of"
            value={data.agreed.room_id}
            onChange={(e) => setRoom(e.target.value)}
          >
            {data.rooms.map((r) => (
              <option key={r.room_id} value={r.room_id}>
                {r.title}
              </option>
            ))}
          </SelectField>
        ) : null}
        <SiteView key={data.agreed.room_id} api={api} client={client} first={data} />
      </>
    );
  const open = data.questions.filter((q) => q.answer === null).length;
  return (
    <section className={quote.tight} aria-labelledby="site-title">
      <h2 id="site-title" className="t-title-2">
        Site
      </h2>
      {open ? (
        <p className={quote.muted}>
          {open} open {open === 1 ? 'question' : 'questions'}
        </p>
      ) : null}
      <ul className={quote.rows} data-testid="job-site">
        {data.rooms.map((r) => (
          <li key={r.room_id} className={quote.row}>
            <span>
              {r.title}: {r.stages_done} of {data.stages.length} steps done
            </span>
            <Link
              href={`${FIRM_PATHS.room(firmId, jobId, r.room_id)}?tab=site`}
              className={buttonClass('secondary')}
              aria-label={`Open the site work of ${r.title}`}
            >
              Open the site work
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

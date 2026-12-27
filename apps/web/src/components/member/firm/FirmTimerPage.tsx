'use client';

import {
  firmRoleCan,
  TIMING_ASK_MS,
  TIMING_LIMIT_MS,
  TIMING_WORDS as W,
  TimingActivity,
  TimingAmendReason,
  TimingBy,
  TimingMethod,
  TimingMistake,
  TimingResult,
  TimingTask,
  type FirmRole,
  type FirmTiming,
  type FirmTimingList,
  type TimingAct,
} from '@tatva/contracts';
import { writeXlsx } from '@tatva/design';
import { buttonClass } from '@tatva/ui-web';
import { Dialog } from '@tatva/ui-web/ui/Dialog';
import { Field, SelectField } from '@tatva/ui-web/ui/Field';
import { useOnline } from '@tatva/ui-web/ui/useOnline';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { dayText } from '@/lib/job-estimate';
import { csrfToken } from '@/lib/member-api';
import { signInFor } from '@/lib/member-shell';
import styles from '../quote.module.css';
import spine from '../spine.module.css';
import { FIRM_PATHS, firmClient, firmProblem } from './firm-client';
import timer from './firm-timer.module.css';
import { timingApi, type TimingApi } from './pilot-api';
import {
  clockText,
  nextTaps,
  shownTiming,
  signMark,
  spanText,
  startedHere,
  tapAgo,
  tapStore,
  type Shown,
  type Tap,
  type TapAct,
  type TapClock,
} from './timer-store';
import { useFirmRead } from './use-firm-read';

const PAGE = crypto.randomUUID();
const CLOCK: TapClock = {
  page: PAGE,
  steady: () => performance.now(),
  day: () => Date.now(),
};
const RETRY_MS = 15_000;
/** Null where the browser does not allow a page to keep anything. */
function deviceStore(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** Time a task on a job, so the firm can compare its ways of working. */
export function FirmTimerPage({ firmId, jobId }: { firmId: string; jobId: string }) {
  const api = useMemo(() => timingApi(firmId, jobId), [firmId, jobId]);
  const { data: firm } = useFirmRead(useCallback(() => firmClient.get(firmId), [firmId]));
  const { data: job } = useFirmRead(
    useCallback(() => firmClient.job(firmId, jobId), [firmId, jobId]),
  );
  const { data: list, wait } = useFirmRead(api.list);
  if (!list || !firm || !job) return wait;
  return (
    <article className={spine.page} aria-labelledby="timer-title">
      <div className={styles.tight}>
        <div>
          <Link href={FIRM_PATHS.job(firmId, jobId)} className={styles.source}>
            Back to the job
          </Link>
        </div>
        <h1 id="timer-title" className="t-title-1">
          {W.title}
        </h1>
        <p className={styles.muted}>
          {job.title}. Only the times you tap are kept, never what you do on this page or any other.
          Nobody has to be timed, and a time is not a judgement of a person.
        </p>
      </div>
      <FirmTimer
        api={api}
        jobId={jobId}
        first={list}
        role={firm.role}
        privacy={FIRM_PATHS.privacy(firmId)}
      />
    </article>
  );
}

type Doing = { activity: TimingActivity; by: TimingBy };
const doingText = (d: Doing) =>
  d.by === 'firm' ? W.activity[d.activity] : `${W.activity[d.activity]}, ${W.by[d.by]}`;

export function FirmTimer({
  api,
  jobId,
  first,
  role,
  privacy,
  clock = CLOCK,
}: {
  api: TimingApi;
  jobId: string;
  first: FirmTimingList;
  role: FirmRole;
  privacy: string;
  clock?: TapClock;
}) {
  const online = useOnline();
  const store = useMemo(() => tapStore(jobId, deviceStore()), [jobId]);
  const [me] = useState(() => signMark(csrfToken()));
  const [taps, setTaps] = useState<Tap[]>(() => store.read());
  const [read, setRead] = useState(() => ({ list: first, at: clock.steady() }));
  const [said, setSaid] = useState<{ text: string; bad: boolean } | null>(null);
  const [starting, setStarting] = useState(false);
  const [, tick] = useState(0);
  const sending = useRef(false);
  const here = useRef(true);

  const put = useCallback(
    (t: FirmTiming) =>
      setRead(({ list, at }) => {
        const now = clock.steady();
        // The others were read earlier: their clock is moved on, so one time serves them all.
        const on = (o: FirmTiming) => ({
          ...o,
          now: new Date(Date.parse(o.now) + now - at).toISOString(),
        });
        const others = list.data.filter((o) => o.id !== t.id).map(on);
        const i = list.data.findIndex((o) => o.id === t.id);
        const data = i < 0 ? [t, ...others] : [...others.slice(0, i), t, ...others.slice(i)];
        return { list: { ...list, data }, at: now };
      }),
    [clock],
  );
  const again = useCallback(async () => {
    const r = await api.list();
    if (r.ok && here.current) setRead({ list: r.data, at: clock.steady() });
  }, [api, clock]);

  /** Sends what waits, in order, until none is left or the connection is gone. */
  const send = useCallback(async () => {
    if (sending.current) return;
    sending.current = true;
    for (let some = nextTaps(store.read(), me); some[0]; some = nextTaps(store.read(), me)) {
      const { timing, act } = some[0];
      const plain = ({ id, act: a }: Tap) => ({ id, act: a as TimingAct });
      const r =
        act.kind === 'start'
          ? await api.start({
              id: timing,
              ...act.of,
              first: {
                id: some[0].id,
                ago_ms: tapAgo(some[0], clock),
                activity: act.activity,
                by: act.by,
              },
            })
          : await api.taps(
              timing,
              some.map((t) => ({ ...plain(t), ago_ms: tapAgo(t, clock) })),
            );
      const sent = new Set(some.map((t) => t.id));
      if (r.ok) {
        put(r.data);
        setTaps(store.drop((t) => sent.has(t.id)));
        continue;
      }
      if (r.status === 401) {
        window.location.assign(signInFor(window.location.pathname));
        break;
      }
      // No connection, a busy server or a wrong answer: they stay on the device.
      if (r.status === 0 || r.status === 429 || r.status >= 500 || r.code === 'BAD_RESPONSE') break;
      // The server will never take them: say so, and draw what it has.
      setTaps(store.drop((t) => t.timing === timing));
      setSaid({ text: `${firmProblem(r)} Your last taps on this timer were not kept.`, bad: true });
      await again();
    }
    sending.current = false;
  }, [again, api, clock, me, put, store]);

  const tap = (timing: string, act: TapAct, unsure?: true) => {
    setSaid(null);
    setTaps(
      store.add({
        id: crypto.randomUUID(),
        timing,
        act,
        page: clock.page,
        steady: clock.steady(),
        day: clock.day(),
        by: me,
        ...(unsure ? { unsure } : {}),
      }),
    );
    void send();
  };

  useEffect(() => {
    here.current = true;
    if (online) void send();
    const retry = setInterval(() => {
      if (nextTaps(store.read(), me).length > 0) void send();
    }, RETRY_MS);
    return () => {
      here.current = false;
      clearInterval(retry);
    };
  }, [me, online, send, store]);
  // A device that slept has a clock that stood still: ask the server what time it is.
  useEffect(() => {
    const back = () => {
      if (document.visibilityState === 'visible' && store.read().length === 0) void again();
    };
    document.addEventListener('visibilitychange', back);
    return () => document.removeEventListener('visibilitychange', back);
  }, [again, store]);

  const { list, at } = read;
  const mine = taps.filter((t) => t.by === me);
  const strangers = taps.length - mine.length;
  const known = new Set(list.data.map((t) => t.id));
  const draws = [
    ...mine
      .filter((t) => t.act.kind === 'start' && !known.has(t.timing))
      .map((t) => ({
        timing: startedHere(t)!,
        since: t.page === clock.page ? clock.steady() - t.steady : 0,
      })),
    ...list.data.map((timing) => ({ timing, since: clock.steady() - at })),
  ].map((d) => {
    const waiting = mine
      .filter((t) => t.timing === d.timing.id)
      .map((t) => ({ act: t.act, ago: tapAgo(t, clock) }));
    return {
      ...d,
      waiting: waiting.length > 0,
      shown: shownTiming(d.timing, d.since, waiting),
    };
  });
  const running = draws.filter((d) => d.shown.state !== 'finished');
  const over = draws.filter((d) => d.shown.state === 'finished');
  const moving = running.some((d) => d.shown.state === 'running');
  useEffect(() => {
    if (!moving) return;
    const each = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(each);
  }, [moving]);

  const write = list.allowed && firmRoleCan(role, 'job.write');
  const act = (d: FirmTiming) => (a: TimingAct, unsure?: true) => tap(d.id, a, unsure);
  return (
    <>
      {said ? <p role={said.bad ? 'alert' : 'status'}>{said.text}</p> : null}
      {mine.length > 0 ? (
        <p role="status" data-testid="timer-waiting">
          {mine.length === 1 ? '1 tap is' : `${mine.length} taps are`} kept on this device and sent
          when you are connected again. Keep this page open: if it is closed first, the time around
          them counts as not known.
        </p>
      ) : null}
      {strangers > 0 ? (
        <div className={timer.ask}>
          <p>
            This device holds {strangers === 1 ? '1 tap' : `${strangers} taps`} from before you
            signed in. Send them only if you made them. When they were made is not known.
          </p>
          <div className={styles.actions}>
            <button
              type="button"
              className={buttonClass('secondary')}
              onClick={() => {
                const old = store.read().filter((t) => t.by !== me);
                store.drop((t) => t.by !== me);
                for (const t of old) store.add({ ...t, by: me, unsure: true });
                setTaps(store.read());
                void send();
              }}
            >
              They are mine, send them
            </button>
            <button
              type="button"
              className={buttonClass('tertiary')}
              onClick={() => setTaps(store.drop((t) => t.by !== me))}
            >
              Throw them away
            </button>
          </div>
        </div>
      ) : null}
      {list.allowed ? null : (
        <div className={`${styles.summary} ${styles.tight}`} data-testid="timer-off">
          <p>
            <strong>Your firm has not allowed timing.</strong>
          </p>
          <p>
            {role === 'owner' ? (
              <>
                You can allow it under <Link href={privacy}>Data and privacy</Link>.
              </>
            ) : (
              'An owner of the firm can allow it under Data and privacy.'
            )}
          </p>
        </div>
      )}
      {running.map((d) => (
        <Running
          key={d.timing.id}
          timing={d.timing}
          shown={d.shown}
          write={write}
          act={act(d.timing)}
        />
      ))}
      {write ? (
        running.length === 0 || starting ? (
          <Start
            last={draws[0]?.timing ?? null}
            onStart={(of, doing) => {
              setStarting(false);
              tap(crypto.randomUUID(), { kind: 'start', ...doing, of });
            }}
          />
        ) : (
          <div>
            <button
              type="button"
              className={buttonClass('tertiary')}
              onClick={() => setStarting(true)}
            >
              Time another task at the same time
            </button>
          </div>
        )
      ) : null}
      {over.length > 0 ? (
        <section className={styles.tight} aria-labelledby="timed">
          <h2 id="timed" className="t-title-2">
            Timed on this job
          </h2>
          <ul className={timer.list} data-testid="timed">
            {over.map((d) => (
              <Over
                key={d.timing.id}
                timing={d.timing}
                waiting={d.waiting}
                write={write}
                confirm={write && firmRoleCan(role, 'approval.record')}
                act={act(d.timing)}
              />
            ))}
          </ul>
        </section>
      ) : null}
      {firmRoleCan(role, 'firm.data') ? <Export api={api} /> : null}
    </>
  );
}

function Pick<T extends string>({
  label,
  helper,
  value,
  words,
  options,
  onChange,
}: {
  label: string;
  helper?: string;
  value: T;
  words: Record<T, string>;
  options: readonly T[];
  onChange: (v: T) => void;
}) {
  return (
    <SelectField
      label={label}
      helper={helper}
      value={value}
      onChange={(e) => onChange(e.target.value as T)}
    >
      {options.map((o) => (
        <option key={o} value={o}>
          {words[o]}
        </option>
      ))}
    </SelectField>
  );
}

function PickDoing({ doing, onChange }: { doing: Doing; onChange: (d: Doing) => void }) {
  return (
    <>
      <Pick
        label="What are you doing?"
        value={doing.activity}
        words={W.activity}
        options={TimingActivity.options}
        onChange={(activity) => onChange({ ...doing, activity })}
      />
      <Pick
        label="Whose time is it?"
        value={doing.by}
        words={W.by}
        options={TimingBy.options}
        onChange={(by) => onChange({ ...doing, by })}
      />
    </>
  );
}

const FIRST: Doing = { activity: 'work', by: 'firm' };

function Start({
  last,
  onStart,
}: {
  last: FirmTiming | null;
  onStart: (of: Pick<FirmTiming, 'job_code' | 'method' | 'task'>, doing: Doing) => void;
}) {
  const [code, setCode] = useState(last?.job_code ?? '');
  const [method, setMethod] = useState<TimingMethod>(last?.method ?? 'A');
  const [task, setTask] = useState<TimingTask>('quotation');
  const [doing, setDoing] = useState(FIRST);
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      className={timer.panel}
      aria-labelledby="start"
      onSubmit={(e) => {
        e.preventDefault();
        const job_code = code.trim().toUpperCase();
        if (!/^J\d{2}$/.test(job_code)) return setError('Type it as J and two digits, like J03.');
        onStart({ job_code, method, task }, doing);
      }}
    >
      <h2 id="start" className="t-title-2">
        Start a timer
      </h2>
      <div className={timer.fields} style={{ alignItems: 'start' }}>
        <Field
          label="Number of the job in the test"
          helper="Like J03. Not the name of the client."
          error={error}
          value={code}
          maxLength={3}
          autoComplete="off"
          onChange={(e) => {
            setCode(e.target.value);
            setError(null);
          }}
        />
        <Pick
          label="Way of working"
          value={method}
          words={W.method}
          options={TimingMethod.options}
          onChange={setMethod}
        />
        <Pick
          label="Task"
          value={task}
          words={W.task}
          options={TimingTask.options}
          onChange={setTask}
        />
        <PickDoing doing={doing} onChange={setDoing} />
      </div>
      <div className={timer.main}>
        <button type="submit" className={buttonClass('primary', 'lg')}>
          Start
        </button>
      </div>
    </form>
  );
}

const nameOf = (t: Pick<FirmTiming, 'job_code' | 'task'>) => `${t.job_code}, ${W.task[t.task]}`;

function Running({
  timing,
  shown,
  write,
  act,
}: {
  timing: FirmTiming;
  shown: Shown;
  write: boolean;
  act: (a: TimingAct, unsure?: true) => void;
}) {
  const [doing, setDoing] = useState<Doing>(shown.now ?? FIRST);
  const [mistake, setMistake] = useState<TimingMistake | ''>('');
  const [noted, setNoted] = useState<string | null>(null);
  const [finishing, setFinishing] = useState(false);
  const paused = shown.state === 'paused';
  const asks = !paused && shown.since_ms >= TIMING_ASK_MS;
  const other =
    shown.now !== null && (doing.activity !== shown.now.activity || doing.by !== shown.now.by);
  return (
    <section className={timer.panel} aria-label={nameOf(timing)} data-testid="timer">
      <div className={styles.tight}>
        <h2 className="t-title-2">{nameOf(timing)}</h2>
        <p className={styles.small}>
          {W.method[timing.method]}
          {timing.started_by ? `. Started by ${timing.started_by}` : ''}
        </p>
      </div>
      <div className={styles.tight}>
        <p className={timer.time} role="timer" aria-label="Time so far">
          {clockText(shown.total_ms)}
        </p>
        <p role="status">
          {paused ? 'Paused. This time is not counted.' : `${doingText(shown.now ?? FIRST)}.`}
        </p>
      </div>
      {asks && write ? (
        <div className={timer.ask} role="alert">
          <p>
            <strong>Are you still working on this?</strong>
          </p>
          <p>
            {shown.since_ms > TIMING_LIMIT_MS
              ? 'There was no tap for more than 45 minutes. That time counts as not known, unless you say you worked all of it.'
              : 'There was no tap for 30 minutes. After 45 minutes the time counts as not known, unless you say you worked all of it.'}
          </p>
          <div className={styles.actions}>
            <button
              type="button"
              className={buttonClass('primary')}
              onClick={() => act({ kind: 'still' })}
            >
              Yes, all of that time
            </button>
            <button
              type="button"
              className={buttonClass('secondary')}
              onClick={() => act({ kind: 'pause' }, true)}
            >
              No, I had stopped
            </button>
          </div>
        </div>
      ) : null}
      {write ? (
        <>
          <div className={timer.main}>
            {paused ? (
              <button
                type="button"
                className={buttonClass('primary', 'lg')}
                onClick={() => act({ kind: 'resume', ...doing })}
              >
                Go on
              </button>
            ) : (
              <button
                type="button"
                className={buttonClass('secondary', 'lg')}
                onClick={() => act({ kind: 'pause' })}
              >
                Pause
              </button>
            )}
            <button
              type="button"
              className={buttonClass(paused ? 'secondary' : 'primary', 'lg')}
              onClick={() => setFinishing(true)}
            >
              Finish
            </button>
          </div>
          <div className={timer.fields}>
            <PickDoing doing={doing} onChange={setDoing} />
            {paused ? null : (
              <button
                type="button"
                className={buttonClass('secondary')}
                disabled={!other}
                onClick={() => act({ kind: 'switch', ...doing })}
              >
                Change to this
              </button>
            )}
          </div>
          <div className={timer.fields}>
            <SelectField
              label="Found a mistake?"
              value={mistake}
              onChange={(e) => {
                setMistake(e.target.value as TimingMistake | '');
                setNoted(null);
              }}
            >
              <option value="">What was wrong</option>
              {TimingMistake.options.map((m) => (
                <option key={m} value={m}>
                  {W.mistake[m]}
                </option>
              ))}
            </SelectField>
            <button
              type="button"
              className={buttonClass('secondary')}
              disabled={!mistake}
              onClick={() => {
                if (!mistake) return;
                act({ kind: 'mistake', reason: mistake });
                setNoted(`${W.mistake[mistake]}: written down.`);
                setMistake('');
              }}
            >
              Write it down
            </button>
          </div>
          <p role="status" className={styles.small}>
            {noted}
          </p>
        </>
      ) : null}
      {finishing ? (
        <Finish
          name={nameOf(timing)}
          onClose={() => setFinishing(false)}
          onFinish={(a) => {
            setFinishing(false);
            act(a);
          }}
        />
      ) : null}
    </section>
  );
}

function Finish({
  name,
  onClose,
  onFinish,
}: {
  name: string;
  onClose: () => void;
  onFinish: (a: TimingAct) => void;
}) {
  const [result, setResult] = useState<TimingResult | ''>('');
  const [unknown, setUnknown] = useState('');
  const [error, setError] = useState<string | null>(null);
  return (
    <Dialog
      open
      title="Finish this timer?"
      body={`${name}. It cannot be started again, but its times can be corrected.`}
      confirmLabel="Finish"
      error={error}
      onClose={onClose}
      onConfirm={() => {
        if (!result) return setError('Choose how it ended.');
        if (!/^\d{1,3}$/.test(unknown.trim()))
          return setError('Type how many items are marked Not known, 0 if none.');
        onFinish({ kind: 'finish', result, not_known: Number(unknown) });
      }}
    >
      <SelectField
        label="How did it end?"
        value={result}
        onChange={(e) => setResult(e.target.value as TimingResult | '')}
      >
        <option value="">Choose one</option>
        {TimingResult.options.map((r) => (
          <option key={r} value={r}>
            {W.result[r]}
          </option>
        ))}
      </SelectField>
      <Field
        label="How many items are still Not known?"
        helper="Sizes, quantities or prices nobody could give. 0 if there are none."
        inputMode="numeric"
        maxLength={3}
        value={unknown}
        onChange={(e) => setUnknown(e.target.value)}
      />
    </Dialog>
  );
}

function Over({
  timing,
  waiting,
  write,
  confirm,
  act,
}: {
  timing: FirmTiming;
  waiting: boolean;
  write: boolean;
  confirm: boolean;
  act: (a: TimingAct) => void;
}) {
  const [amending, setAmending] = useState(false);
  const s = timing.summary;
  const sure = s.confirmed;
  return (
    <li className={timer.item}>
      <div className={spine.head}>
        <h3 className="t-title-3">
          {nameOf(timing)}
          {timing.started_at ? `, ${dayText(timing.started_at)}` : ''}
        </h3>
        <span className={styles.figure}>{waiting ? 'Not sent yet' : spanText(s.total_ms)}</span>
      </div>
      <p className={styles.small}>
        {[
          W.method[timing.method],
          timing.started_by ? `timed by ${timing.started_by}` : null,
          s.result ? W.result[s.result].toLowerCase() : null,
          `${s.not_known} not known`,
          ...s.mistakes.map(
            (m) => `${W.mistake[m.reason].toLowerCase()}${m.times > 1 ? ` ${m.times} times` : ''}`,
          ),
        ]
          .filter(Boolean)
          .join(', ')}
      </p>
      <dl className={timer.times}>
        {s.cells.map((c) => (
          <div key={`${c.activity} ${c.by}`}>
            <dt>{doingText(c)}</dt>
            <dd>
              {spanText(c.ms)}
              {c.ms === c.measured_ms ? '' : ` (measured ${spanText(c.measured_ms)})`}
            </dd>
          </div>
        ))}
        {s.break_ms > 0 ? (
          <div>
            <dt>Paused, not counted</dt>
            <dd>{spanText(s.break_ms)}</dd>
          </div>
        ) : null}
        {s.unknown_ms > 0 ? (
          <div>
            <dt>Not known, not counted</dt>
            <dd>{spanText(s.unknown_ms)}</dd>
          </div>
        ) : null}
      </dl>
      {s.amended.length > 0 ? (
        <p className={styles.small}>
          Corrected: {s.amended.map((r) => W.reason[r].toLowerCase()).join(', ')}. The measured
          times are kept.
        </p>
      ) : null}
      {waiting ? null : (
        <p>
          {sure
            ? `${timing.confirmed_by ?? 'Someone who has left'} says these times are right.`
            : 'Nobody has said yet that these times are right, so they are left out of the test.'}
        </p>
      )}
      {write && !waiting ? (
        <div className={styles.actions}>
          {confirm && !sure ? (
            <button
              type="button"
              className={buttonClass('secondary')}
              aria-label={`These times are right, ${nameOf(timing)}`}
              onClick={() => act({ kind: 'confirm' })}
            >
              These times are right
            </button>
          ) : null}
          <button
            type="button"
            className={buttonClass('tertiary')}
            aria-label={`Correct a time, ${nameOf(timing)}`}
            onClick={() => setAmending(true)}
          >
            Correct a time
          </button>
        </div>
      ) : null}
      {amending ? (
        <Amend
          timing={timing}
          onClose={() => setAmending(false)}
          onAmend={(a) => {
            setAmending(false);
            act(a);
          }}
        />
      ) : null}
    </li>
  );
}

function Amend({
  timing,
  onClose,
  onAmend,
}: {
  timing: FirmTiming;
  onClose: () => void;
  onAmend: (a: TimingAct) => void;
}) {
  const [doing, setDoing] = useState<Doing>(timing.summary.cells[0] ?? FIRST);
  const [minutes, setMinutes] = useState('');
  const [reason, setReason] = useState<TimingAmendReason | ''>('');
  const [error, setError] = useState<string | null>(null);
  const was = timing.summary.cells.find((c) => c.activity === doing.activity && c.by === doing.by);
  return (
    <Dialog
      open
      title="Correct a time"
      body={`${nameOf(timing)}. The measured time is kept beside yours, with your reason.`}
      confirmLabel="Save"
      error={error}
      onClose={onClose}
      onConfirm={() => {
        if (!/^\d{1,4}$/.test(minutes.trim()) || Number(minutes) > 6000)
          return setError('Type the right time in whole minutes.');
        if (!reason) return setError('Choose why it was wrong.');
        onAmend({
          kind: 'amend',
          activity: doing.activity,
          by: doing.by,
          minutes: Number(minutes),
          reason,
        });
      }}
    >
      <PickDoing doing={doing} onChange={setDoing} />
      <Field
        label="Right time in minutes"
        helper={`Now ${spanText(was?.ms ?? 0)}.`}
        inputMode="numeric"
        maxLength={4}
        value={minutes}
        onChange={(e) => setMinutes(e.target.value)}
      />
      <SelectField
        label="Why was it wrong?"
        value={reason}
        onChange={(e) => setReason(e.target.value as TimingAmendReason | '')}
      >
        <option value="">Choose one</option>
        {TimingAmendReason.options.map((r) => (
          <option key={r} value={r}>
            {W.reason[r]}
          </option>
        ))}
      </SelectField>
    </Dialog>
  );
}

/** For an owner: every timer of the firm, as rows for a private copy of the test workbook. */
function Export({ api }: { api: TimingApi }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const get = async () => {
    setBusy(true);
    setError(null);
    const r = await api.export();
    setBusy(false);
    if (!r.ok) return setError(firmProblem(r));
    const file = writeXlsx(
      r.data.sheets.map((s) => ({
        ...s,
        widths: (s.rows[0] ?? []).map((h) =>
          Math.max(10, Math.min(40, String(h ?? '').length + 2)),
        ),
      })),
    );
    const url = URL.createObjectURL(
      new Blob([file], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      }),
    );
    const a = document.createElement('a');
    a.href = url;
    a.download = 'task-times.xlsx';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  };
  return (
    <section className={styles.tight} aria-labelledby="times-export">
      <h2 id="times-export" className="t-title-2">
        Take the times out
      </h2>
      <p>
        An Excel file with every timer of your firm, for your copy of the test workbook. People are
        P1, P2 and so on. No client is in it.
      </p>
      {error ? <p role="alert">{error}</p> : null}
      <div>
        <button
          type="button"
          className={buttonClass('secondary')}
          disabled={busy}
          onClick={() => void get()}
        >
          {busy ? 'Making the file' : 'Download the times'}
        </button>
      </div>
    </section>
  );
}

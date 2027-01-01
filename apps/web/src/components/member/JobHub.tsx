'use client';

import {
  HomeProjectDetail,
  HomeProjectList,
  unstagedLine,
  JOB_START_WORDS as J,
  MILESTONE_NOTE_MAX,
  MilestoneDetail,
  ProjectActivityPage,
  ProjectEvidence,
  QUOTE_WORDS as Q,
  SITE_VISIT_STEP_PREFIX,
  StartChecklist,
  type Milestone,
  type ProjectIssue,
  type ProjectActivityItem,
} from '@tatva/contracts';
import { CLIENT_FEATURE, HEADER } from '@tatva/contracts';
import { buttonClass } from '@tatva/ui-web';
import { ErrorPanel } from '@tatva/ui-web/states/ErrorPanel';
import { Tabs, tabId, tabPanelId } from '@tatva/ui-web/ui/Tabs';
import { useOnline } from '@tatva/ui-web/ui/useOnline';
import Link from 'next/link';
import { useEffect, useState, type ReactNode } from 'react';
import { uploadRoomPhoto } from '@/components/ai-helpers/ai-client';
import { dayText } from '@/lib/job-estimate';
import {
  activityLine,
  HUB as H,
  ISSUE_WORD,
  milestoneWord,
  ownerWord,
  photosProblem,
  VISIT_NOTE_MAX,
} from '@/lib/job-hub';
import { memberFetch } from '@/lib/member-api';
import { inr } from '@/lib/project-record-admin';
import { MilestoneOwner, READS_OWNER } from './MilestoneOwner';
import styles from './quote.module.css';

/**
 * INT-06 FR-3 (switch `mvx_job_start`): what was agreed and the first things to do. A tick is a
 * record found, never a box typed. Nothing is drawn while the job has not started.
 */
export function JobStarted({
  jobId,
  refresh,
  chatId,
  milestones,
  onStale,
}: {
  jobId: string;
  refresh: number;
  /** The job's conversation, where a date is asked about. */
  chatId: string;
  /** The job's milestones; null while they could not be read. */
  milestones: readonly Milestone[] | null;
  /** A date moved while the dates were open: read the job again. */
  onStale: () => void;
}) {
  const base = `/projects/${encodeURIComponent(jobId)}/start-checklist`;
  const online = useOnline();
  const [s, setS] = useState<StartChecklist | null>(null);
  const [failed, setFailed] = useState(false);
  const [tick, setTick] = useState(0);
  const [open, setOpen] = useState<'note' | 'link' | 'dates' | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void memberFetch(base, StartChecklist).then((r) => {
      if (!live) return;
      if (r.ok) setS(r.data);
      // 404 and "not started yet" draw nothing; anything else can be tried again.
      setFailed(!r.ok && r.status !== 404 && r.status !== 403 && r.code !== 'PROJECT_STATE');
    });
    return () => {
      live = false;
    };
  }, [base, refresh, tick]);
  if (failed && !s) return <ErrorPanel onRetry={() => setTick((n) => n + 1)} />;
  if (!s) return null;
  const home = s.home_project_id;
  // A job on no project has nowhere to keep a note or invite family to.
  const needsHome = (key: string) =>
    !home && (key === 'site_visit_note' || key === 'invite_family');
  const hide = async () => {
    setBusy(true);
    setError(null);
    const r = await memberFetch(`${base}/dismiss`, StartChecklist, { method: 'POST', body: {} });
    setBusy(false);
    if (r.ok) setS(r.data);
    else setError(J.failed);
  };
  const save = async () => {
    if (!home || !note.trim()) return;
    setBusy(true);
    setError(null);
    const r = await memberFetch(`/home-projects/${encodeURIComponent(home)}/steps`, null, {
      method: 'POST',
      body: { title: `${SITE_VISIT_STEP_PREFIX}${note.trim()}` },
    });
    setBusy(false);
    if (!r.ok) return setError(J.noteFailed);
    setOpen(null);
    setNote('');
    setTick((n) => n + 1);
  };
  const stages = (milestones ?? []).filter((m) => m.status !== 'withdrawn');
  const confirmDates = async () => {
    setBusy(true);
    setError(null);
    const r = await memberFetch(`${base}/dates`, StartChecklist, {
      method: 'POST',
      body: { milestones: stages.map((m) => ({ id: m.id, due_date: m.due_date })) },
    });
    setBusy(false);
    if (!r.ok) {
      const moved = r.details?.reason === 'dates_changed';
      if (moved) onStale();
      return setError(moved ? J.datesChanged : J.datesFailed);
    }
    setOpen(null);
    setS(r.data);
  };
  const toggle = (part: 'note' | 'link' | 'dates') => {
    setError(null);
    setOpen(open === part ? null : part);
  };
  return (
    <section className={styles.summary} aria-labelledby="started-title" data-testid="job-started">
      <h2 id="started-title" className="t-title-2">
        {J.title}
      </h2>
      <span className={styles.small}>{Q.number(s.quote_number, s.version)}</span>
      <p>{J.agreed(s.total.display)}</p>
      {s.option ? <p>{Q.acceptOption(s.option.title, s.option.total.display)}</p> : null}
      {s.unstaged ? <p>{Q.unstaged(s.unstaged.display)}</p> : null}
      <p className={styles.muted}>
        {J.people}:{' '}
        {s.people
          .map((p) => (p.role === 'you' ? J.you : `${p.name} (${J.professional.toLowerCase()})`))
          .join(', ')}
      </p>
      {s.show ? (
        <div className={styles.tight} data-testid="start-checklist">
          <h3 className="t-title-3">
            {J.checklist}{' '}
            <span className={styles.small}>
              {J.progress(s.items.filter((i) => i.done).length, s.items.length)}
            </span>
          </h3>
          <ul className={styles.rows}>
            {s.items.map((i) => (
              <li key={i.key} className={styles.row}>
                <span>
                  {i.label}.{' '}
                  <span className={styles.muted}>
                    {i.done ? J.done : needsHome(i.key) ? J.linkFirst : J.open}
                  </span>
                </span>
                {i.done ? null : i.key === 'confirm_start_date' ? (
                  milestones ? (
                    <button
                      type="button"
                      className={buttonClass('tertiary')}
                      aria-expanded={open === 'dates'}
                      onClick={() => toggle('dates')}
                    >
                      {J.dates}
                    </button>
                  ) : null
                ) : needsHome(i.key) ? (
                  <button
                    type="button"
                    className={buttonClass('tertiary')}
                    aria-expanded={open === 'link'}
                    aria-label={`${J.linkChoose}: ${i.label}`}
                    onClick={() => toggle('link')}
                  >
                    {J.linkChoose}
                  </button>
                ) : i.key === 'invite_family' && home ? (
                  <Link href={`/projects/${encodeURIComponent(home)}#people-title`}>People</Link>
                ) : i.key === 'site_visit_note' && home ? (
                  <button
                    type="button"
                    className={buttonClass('tertiary')}
                    aria-expanded={open === 'note'}
                    onClick={() => toggle('note')}
                  >
                    {J.note}
                  </button>
                ) : i.key === 'set_reminders' ? (
                  <span className={styles.small}>{H.phoneOnly}</span>
                ) : null}
              </li>
            ))}
          </ul>
          {open === 'link' ? (
            <LinkProject
              jobId={jobId}
              online={online}
              onLinked={(next) => {
                setOpen(null);
                setS(next);
              }}
            />
          ) : null}
          {open === 'dates' ? (
            <div className={styles.tight} data-testid="job-dates">
              <p>{stages.length > 0 ? J.datesBody : J.datesNone}</p>
              {stages.length > 0 ? (
                <ul className={styles.rows}>
                  {stages.map((m) => (
                    <li key={m.id} className={styles.row}>
                      <span>{m.title}</span>
                      <span className={styles.small}>{dayText(m.due_date)}</span>
                    </li>
                  ))}
                </ul>
              ) : null}
              {stages.length > 0 ? (
                <button
                  type="button"
                  className={buttonClass('secondary')}
                  disabled={busy || !online}
                  onClick={() => void confirmDates()}
                >
                  {busy ? J.datesSaving : J.datesConfirm}
                </button>
              ) : null}
              <Link href={`/messages/${encodeURIComponent(chatId)}`}>
                {stages.length > 0 ? J.datesAsk : J.datesAskNone}
              </Link>
            </div>
          ) : null}
          {open === 'note' ? (
            <div className={styles.field}>
              <label htmlFor="visit-note">{J.note}</label>
              <textarea
                id="visit-note"
                rows={2}
                value={note}
                maxLength={VISIT_NOTE_MAX}
                aria-describedby="visit-note-help"
                onChange={(e) => setNote(e.target.value)}
              />
              <span id="visit-note-help" className={styles.small}>
                {online ? J.noteHelp : J.offline}
              </span>
              <button
                type="button"
                className={buttonClass('secondary')}
                disabled={busy || !online || !note.trim()}
                onClick={() => void save()}
              >
                {busy ? J.noteSaving : J.noteSave}
              </button>
            </div>
          ) : null}
          {error ? <p role="alert">{error}</p> : null}
          <button
            type="button"
            className={buttonClass('tertiary')}
            aria-describedby="hide-help"
            disabled={busy || !online}
            onClick={() => void hide()}
          >
            {J.hide}
          </button>
          <span id="hide-help" className={styles.small}>
            {J.hideHelp}
          </span>
        </div>
      ) : null}
    </section>
  );
}

/**
 * Fault 28: a job on no project goes on one the homeowner picks, or on a new one. Nothing is picked
 * for them, and what the professional will see is said before the choice.
 */
function LinkProject({
  jobId,
  online,
  onLinked,
}: {
  jobId: string;
  online: boolean;
  onLinked: (next: StartChecklist) => void;
}) {
  const [items, setItems] = useState<HomeProjectList['items'] | null>(null);
  const [chosen, setChosen] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    void memberFetch('/home-projects?limit=50', HomeProjectList).then((r) => {
      if (!live) return;
      if (r.ok) setItems(r.data.items);
      else setError(J.linkFailed);
    });
    return () => {
      live = false;
    };
  }, [tick]);
  const fresh = chosen === 'new' || items?.length === 0;
  const save = async () => {
    setBusy(true);
    setError(null);
    let home = chosen;
    if (fresh) {
      const made = await memberFetch('/home-projects', HomeProjectDetail, {
        method: 'POST',
        body: { name: name.trim() },
      });
      if (!made.ok) {
        setBusy(false);
        return setError(J.linkCreateFailed);
      }
      home = made.data.id;
    }
    const r = await memberFetch(
      `/projects/${encodeURIComponent(jobId)}/start-checklist/project`,
      StartChecklist,
      { method: 'POST', body: { home_project_id: home } },
    );
    setBusy(false);
    if (r.ok) return onLinked(r.data);
    // A project made just now is in the list to choose, so it is never made twice.
    setError(J.linkFailed);
    if (fresh) {
      setChosen(home);
      setName('');
      setTick((n) => n + 1);
    }
  };
  return (
    <form
      className={styles.field}
      data-testid="link-project"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <p>{J.linkBody}</p>
      <p id="link-shows" className={styles.small}>
        {J.linkShows} {J.linkPeople}
      </p>
      {items === null ? (
        error ? (
          <button
            type="button"
            className={buttonClass('tertiary')}
            onClick={() => {
              setError(null);
              setTick((n) => n + 1);
            }}
          >
            Try again
          </button>
        ) : (
          <p className={styles.muted}>{J.linkLoading}</p>
        )
      ) : items.length === 0 ? (
        <p>{J.linkNone}</p>
      ) : (
        <>
          <label htmlFor="link-choice">{J.linkTitle}</label>
          <select
            id="link-choice"
            value={chosen}
            aria-describedby="link-shows"
            onChange={(e) => setChosen(e.target.value)}
          >
            <option value="">{J.linkChoose}</option>
            {items.map((p) => (
              <option key={p.id} value={p.id}>
                {`${p.name} (${J.linkOption(p.plan_count, dayText(p.updated_at))})`}
              </option>
            ))}
            <option value="new">{J.linkNew}</option>
          </select>
        </>
      )}
      {items && fresh ? (
        <>
          <label htmlFor="link-name">{J.linkNewName}</label>
          <input
            id="link-name"
            value={name}
            maxLength={80}
            onChange={(e) => setName(e.target.value)}
          />
        </>
      ) : null}
      {items ? <p className={styles.small}>{J.linkOnce}</p> : null}
      {error ? <p role="alert">{error}</p> : null}
      {items ? (
        <button
          type="submit"
          className={buttonClass('secondary')}
          disabled={busy || !online || (fresh ? !name.trim() : !chosen)}
        >
          {busy ? J.linkSaving : fresh ? J.linkCreate : J.linkSave}
        </button>
      ) : null}
    </form>
  );
}

type Part = 'milestones' | 'issues' | 'documents' | 'activity';

/** INT-06 FR-4 to FR-7: the job's milestones, issues, documents and activity on one page. */
export function JobHub({
  jobId,
  homeowner,
  milestones,
  agreedPaise,
  issues,
  documents,
  refresh,
  onChanged,
}: {
  jobId: string;
  homeowner: boolean;
  milestones: Milestone[];
  /** What was agreed for the job, or null when this page does not say it. */
  agreedPaise: number | null;
  issues: ProjectIssue[];
  documents: ReactNode;
  refresh: number;
  /** A milestone moved: the page reads the job again. */
  onChanged: () => void;
}) {
  const [part, setPart] = useState<Part>('milestones');
  return (
    <section id="job-parts" className={styles.stack} aria-label={H.tabsLabel} data-testid="job-hub">
      <Tabs
        label={H.tabsLabel}
        idPrefix="job"
        value={part}
        onChange={setPart}
        tabs={(['milestones', 'issues', 'documents', 'activity'] as const).map((key) => ({
          key,
          label: H.tabs[key],
        }))}
      />
      <div role="tabpanel" id={tabPanelId('job', part)} aria-labelledby={tabId('job', part)}>
        {part === 'milestones' ? (
          <Milestones
            jobId={jobId}
            homeowner={homeowner}
            list={milestones}
            agreedPaise={agreedPaise}
            refresh={refresh}
            onChanged={onChanged}
          />
        ) : part === 'issues' ? (
          <Issues list={issues} />
        ) : part === 'documents' ? (
          documents
        ) : (
          <Activity jobId={jobId} refresh={refresh} />
        )}
      </div>
    </section>
  );
}

function Milestones({
  jobId,
  homeowner,
  list,
  agreedPaise,
  refresh,
  onChanged,
}: {
  jobId: string;
  homeowner: boolean;
  list: Milestone[];
  agreedPaise: number | null;
  refresh: number;
  onChanged: () => void;
}) {
  const shown = list.filter((m) => m.status !== 'withdrawn');
  const [picked, setPicked] = useState<string | null>(null);
  const id = picked ?? shown.find((m) => m.status !== 'confirmed')?.id ?? shown[0]?.id ?? null;
  if (id === null) return <p className={styles.muted}>{H.noMilestones}</p>;
  const stateOf = (m: Milestone) =>
    m.owner
      ? `${milestoneWord(m, homeowner)}. ${H.owner}: ${ownerWord(m.owner, homeowner ? 'homeowner' : 'professional')}`
      : milestoneWord(m, homeowner);
  const rest =
    agreedPaise === null
      ? null
      : unstagedLine(
          agreedPaise,
          shown.flatMap((m) => m.agreed_amount_paise ?? []),
        );
  return (
    <div className={styles.hub}>
      <ol className={styles.rows}>
        {shown.map((m, i) => (
          <li key={m.id}>
            <button
              type="button"
              className={styles.pick}
              aria-pressed={m.id === id}
              aria-label={J.milestone(
                i + 1,
                shown.length,
                m.title,
                dayText(m.due_date),
                stateOf(m),
              )}
              onClick={() => setPicked(m.id)}
            >
              <strong>{m.title}</strong>
              <span className={styles.small}>
                {dayText(m.due_date)}. {stateOf(m)}
              </span>
            </button>
          </li>
        ))}
        {shown.every((m) => m.status === 'confirmed') ? <li>{H.allConfirmed}</li> : null}
        {rest ? <li>{rest}</li> : null}
      </ol>
      <OneMilestone
        key={id}
        jobId={jobId}
        id={id}
        homeowner={homeowner}
        refresh={refresh}
        onChanged={onChanged}
      />
    </div>
  );
}

function OneMilestone({
  jobId,
  id,
  homeowner,
  refresh,
  onChanged,
}: {
  jobId: string;
  id: string;
  homeowner: boolean;
  refresh: number;
  onChanged: () => void;
}) {
  const base = `/projects/${encodeURIComponent(jobId)}`;
  const online = useOnline();
  const [m, setM] = useState<MilestoneDetail | null | 'failed'>(null);
  const [tick, setTick] = useState(0);
  const [note, setNote] = useState('');
  const [sending, setSending] = useState<string | null>(null);
  const [said, setSaid] = useState<{ text: string; bad: boolean } | null>(null);
  useEffect(() => {
    let live = true;
    void memberFetch(`${base}/milestones/${encodeURIComponent(id)}`, MilestoneDetail, {
      headers: READS_OWNER,
    }).then((r) => live && setM(r.ok ? r.data : 'failed'));
    return () => {
      live = false;
    };
  }, [base, id, refresh, tick]);
  if (m === null)
    return (
      <p role="status" className={styles.muted}>
        Loading
      </p>
    );
  if (m === 'failed')
    return (
      <ErrorPanel
        onRetry={() => {
          setM(null);
          setTick((n) => n + 1);
        }}
      />
    );
  const add = async (files: File[]) => {
    if (files.length === 0) return;
    const problem = photosProblem(files);
    if (problem) return setSaid({ text: problem, bad: true });
    setSaid(null);
    const lost: string[] = [];
    // One after another, so a failed one is named and the others still arrive.
    for (const [i, file] of files.entries()) {
      setSending(H.adding(i + 1, files.length));
      const up = await uploadRoomPhoto(file, undefined, { purpose: 'project_evidence' });
      const r = up.ok
        ? await memberFetch(`${base}/evidence`, ProjectEvidence, {
            method: 'POST',
            body: { file_id: up.fileId, milestone_id: id },
          })
        : null;
      if (!r?.ok) lost.push(file.name);
    }
    setSending(null);
    setSaid(
      lost.length > 0
        ? { text: H.notAdded(lost.join(', ')), bad: true }
        : { text: H.added(files.length), bad: false },
    );
    setTick((n) => n + 1);
  };
  /** INT-06 FR-5: the professional starts a milestone and hands it over to be confirmed. */
  const move = async (what: 'start' | 'submit') => {
    setSending(what === 'start' ? 'Starting' : 'Submitting');
    setSaid(null);
    const r = await memberFetch(`${base}/milestones/${encodeURIComponent(id)}/${what}`, null, {
      method: 'POST',
      body: what === 'submit' && note.trim() ? { note: note.trim() } : {},
    });
    setSending(null);
    if (r.ok) {
      setNote('');
      onChanged();
    } else
      setSaid({
        text:
          r.code === 'BLOCKED_TEXT' ? 'Remove phone numbers and links from your note.' : J.failed,
        bad: true,
      });
  };
  const canAdd = m.status !== 'confirmed' && m.status !== 'withdrawn';
  return (
    <div className={styles.tight} data-testid="milestone-detail">
      <h3 className="t-title-3">{m.title}</h3>
      <p>
        {milestoneWord(m, homeowner)}. {dayText(m.due_date)}
      </p>
      {m.agreed_amount_paise === null ? null : <p>{J.agreed(inr(m.agreed_amount_paise))}</p>}
      {m.agreed_condition ? (
        <p>
          {H.condition}: {m.agreed_condition}
        </p>
      ) : null}
      {m.note ? <p>{m.note}</p> : null}
      {m.date_changes.map((c) => (
        <p key={c.created_at} className={styles.small}>
          {H.moved(dayText(c.from_date), dayText(c.to_date), c.reason)}
        </p>
      ))}
      {/* QA-05: absent from an older server, which leaves this out. */}
      {m.owner === undefined ? null : (
        <MilestoneOwner
          jobId={jobId}
          id={id}
          owner={m.owner}
          mySide={homeowner ? 'homeowner' : 'professional'}
          canChange={canAdd}
          online={online}
          onSaved={(next) => {
            setM(next);
            onChanged();
          }}
          onStale={onChanged}
        />
      )}
      <p className={styles.muted}>{H.photos(m.evidence.length)}</p>
      <ul className={styles.photos}>
        {m.evidence.map((e, i) => {
          const src = e.thumb_path ?? e.display_path;
          return (
            <li key={e.id}>
              {src ? (
                // A short-lived signed picture from the API: next/image must not keep a copy.
                // eslint-disable-next-line @next/next/no-img-element
                <img src={`/api/v1${src}`} alt={H.photoAlt(i + 1, m.title, e.caption)} />
              ) : (
                <span className={styles.small}>{H.checking}</span>
              )}
            </li>
          );
        })}
      </ul>
      {canAdd ? (
        <div className={styles.field}>
          <label htmlFor="milestone-photos">{H.add}</label>
          <input
            id="milestone-photos"
            type="file"
            multiple
            accept="image/jpeg,image/png,image/webp"
            aria-describedby="milestone-photos-help"
            disabled={sending !== null || !online}
            onChange={(e) => {
              const files = [...(e.target.files ?? [])];
              e.target.value = '';
              void add(files);
            }}
          />
          <span id="milestone-photos-help" className={styles.small}>
            {online ? H.addHelp : J.offline}
          </span>
        </div>
      ) : null}
      {!homeowner && m.status === 'planned' ? (
        <button
          type="button"
          className={buttonClass('secondary')}
          disabled={sending !== null || !online}
          onClick={() => void move('start')}
        >
          {H.start}
        </button>
      ) : null}
      {!homeowner && m.status === 'in_progress' ? (
        <>
          <label className={styles.field}>
            {H.submitNote}
            <textarea
              rows={2}
              maxLength={MILESTONE_NOTE_MAX}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </label>
          <button
            type="button"
            className={buttonClass('secondary')}
            disabled={sending !== null || !online}
            onClick={() => void move('submit')}
          >
            {H.submit}
          </button>
        </>
      ) : null}
      {sending ? <p role="status">{sending}</p> : null}
      {said ? <p role={said.bad ? 'alert' : 'status'}>{said.text}</p> : null}
    </div>
  );
}

function Issues({ list }: { list: ProjectIssue[] }) {
  if (list.length === 0) return <p className={styles.muted}>{H.noIssues}</p>;
  return (
    <ul className={styles.rows}>
      {list.map((i) => (
        <li key={i.id} className={styles.row}>
          <span>
            {i.title}
            {i.room ? <span className={styles.small}> {i.room.name}</span> : null}
          </span>
          <span className={styles.muted}>
            {ISSUE_WORD[i.status]}
            {i.due_date ? `, due ${dayText(i.due_date)}` : ''}
          </span>
        </li>
      ))}
    </ul>
  );
}

function Activity({ jobId, refresh }: { jobId: string; refresh: number }) {
  const base = `/projects/${encodeURIComponent(jobId)}/activity`;
  const [rows, setRows] = useState<ProjectActivityItem[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [tick, setTick] = useState(0);
  const read = (after: string | null) =>
    memberFetch(
      `${base}${after ? `?cursor=${encodeURIComponent(after)}` : ''}`,
      ProjectActivityPage,
      // The weekly line is sent only to a page that says it can draw it.
      { headers: { [HEADER.clientFeatures]: CLIENT_FEATURE.jobWeekly } },
    );
  useEffect(() => {
    let live = true;
    void read(null).then((r) => {
      if (!live) return;
      setFailed(!r.ok);
      if (!r.ok) return;
      setRows(r.data.data);
      setCursor(r.data.next_cursor);
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `read` depends on `base` only
  }, [base, refresh, tick]);
  const more = async () => {
    const r = await read(cursor);
    setFailed(!r.ok);
    if (!r.ok) return;
    setRows((x) => [...(x ?? []), ...r.data.data]);
    setCursor(r.data.next_cursor);
  };
  if (failed && !rows) return <ErrorPanel onRetry={() => setTick((n) => n + 1)} />;
  if (!rows)
    return (
      <p role="status" className={styles.muted}>
        Loading
      </p>
    );
  if (rows.length === 0) return <p className={styles.muted}>{H.noActivity}</p>;
  return (
    <>
      <ul className={styles.rows} data-testid="job-activity">
        {rows.map((i) => (
          <li key={i.id} className={styles.row}>
            <span>{activityLine(i)}</span>
            <span className={styles.small}>{dayText(i.created_at)}</span>
          </li>
        ))}
      </ul>
      {failed ? <p role="alert">{J.failed}</p> : null}
      {cursor ? (
        <button type="button" className={buttonClass('secondary')} onClick={() => void more()}>
          {H.more}
        </button>
      ) : null}
    </>
  );
}

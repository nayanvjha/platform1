'use client';

import {
  CONSULTATION_MODE_LABELS,
  consultationTimeWords,
  LEAD_NOTE_MAX,
  Me,
  Pipeline,
  PIPELINE_STAGE_LABELS,
  PIPELINE_STAGES,
  PipelineLead,
  ProfileCompleteness,
  ProMetrics,
  proMetricLines,
  proNextStep,
  type PipelineStage,
  type ProfessionalVerificationStatus,
} from '@tatva/contracts';
import { buttonClass } from '@tatva/ui-web';
import { useOnline } from '@tatva/ui-web/ui/useOnline';
import Link from 'next/link';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { CHECKLIST_PATH, checklistItemPath } from '@/lib/checklist-path';
import { memberFetch } from '@/lib/member-api';
import { signInFor } from '@/lib/member-shell';
import { LeadRequest } from './LeadRequest';
import { FinishRegistration } from './FinishRegistration';
import styles from './pro-pipeline.module.css';

const OFFLINE_WORDS =
  'You are offline. These are your leads as last loaded. You can change a stage or a note once you are connected.';

const VERIFICATION_WORDS: Record<ProfessionalVerificationStatus, string> = {
  not_started: 'Not started',
  pending: 'Being reviewed',
  needs_more: 'More information needed',
  verified: 'Verified',
  rejected: 'Not approved',
  suspended: 'Suspended',
};

type State =
  | { kind: 'loading' }
  | {
      kind: 'ready';
      pipeline: Pipeline;
      metrics: ProMetrics;
      /** Null while profile completeness is off or could not be read: the block is left out. */
      profile: ProfileCompleteness | null;
      verification: string | null;
    }
  | { kind: 'gone' }
  | { kind: 'failed' };

/** Reads the board; null after sending a signed-out person away. */
async function read(): Promise<State | null> {
  const [p, m, c, me] = await Promise.all([
    memberFetch('/professionals/me/pipeline', Pipeline),
    memberFetch('/professionals/me/metrics', ProMetrics),
    memberFetch('/professionals/me/completeness', ProfileCompleteness),
    memberFetch('/me', Me),
  ]);
  if (p.ok && m.ok) {
    const status = me.ok ? me.data.professional?.verification_status : undefined;
    return {
      kind: 'ready',
      pipeline: p.data,
      metrics: m.data,
      profile: c.ok ? c.data : null,
      verification: VERIFICATION_WORDS[status as ProfessionalVerificationStatus] ?? null,
    };
  }
  const status = !p.ok ? p.status : !m.ok ? m.status : 0;
  if (status === 401) {
    window.location.assign(signInFor('/pro'));
    return null;
  }
  return { kind: status === 404 || status === 403 ? 'gone' : 'failed' };
}

/**
 * HZ-10: the professional's leads as a board of the seven stages on a wide screen and a list on a
 * narrow one, with their own response numbers. It reads the same routes as the phone; the API
 * decides whose leads these are. A private note is shown only here, to the professional. Offline the
 * last loaded leads stay on screen, read only (section 6), and are read again on reconnecting.
 */
export function ProPipeline({ thread = false }: { thread?: boolean }) {
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [problem, setProblem] = useState<string | null>(null);
  const online = useOnline();
  const wasOnline = useRef(online);
  const offlineId = useId();

  const load = useCallback(async () => {
    const next = await read();
    // A read that fails keeps the leads already on screen; Try again shows only when there are none.
    if (next) setState((old) => (next.kind === 'failed' && old.kind === 'ready' ? old : next));
  }, []);

  useEffect(() => {
    // Back online: what is on screen may be old.
    if (online && !wasOnline.current) void load();
    wasOnline.current = online;
  }, [online, load]);

  useEffect(() => {
    let current = true;
    void read().then((next) => {
      if (current && next) setState(next);
    });
    return () => {
      current = false;
    };
  }, []);

  /** A hand move or a note; the page is read again so the counts and order stay the server's. */
  async function write(id: string, what: 'stage' | 'note', body: object) {
    setProblem(null);
    const res = await memberFetch(`/professionals/me/conversations/${id}/${what}`, PipelineLead, {
      method: what === 'stage' ? 'PATCH' : 'PUT',
      body,
    });
    if (!res.ok)
      setProblem(
        res.code === 'INVALID_STATE'
          ? 'This job is accepted, so it stays Won.'
          : "Couldn't save that. Try again in a moment.",
      );
    await load();
  }

  if (state.kind === 'loading') return <p role="status">Loading your leads...</p>;
  if (state.kind === 'gone')
    return (
      <FinishRegistration>
        <p>Leads are not available for this account.</p>
      </FinishRegistration>
    );
  if (state.kind === 'failed')
    return (
      <div>
        <p role="alert">We could not load your leads. Check your connection and try again.</p>
        <button type="button" className={buttonClass('secondary')} onClick={() => void load()}>
          Try again
        </button>
      </div>
    );

  const { pipeline, metrics, profile, verification } = state;
  const upcoming = pipeline.leads
    .filter((l) => l.consultation)
    .sort((a, b) => a.consultation!.date.localeCompare(b.consultation!.date));
  const reviews = pipeline.review_requests_due;
  return (
    <div className={styles.page}>
      <h1 className="t-title-1">Leads</h1>
      <section aria-labelledby="pro-today">
        <h2 id="pro-today" className="t-title-3">
          Today
        </h2>
        <p role="status">
          {pipeline.reply_due === 0
            ? 'No replies due.'
            : `${pipeline.reply_due} ${pipeline.reply_due === 1 ? 'reply' : 'replies'} due.`}
        </p>
        {upcoming.length > 0 ? (
          <ul className={styles.plain} aria-label="Upcoming consultations">
            {upcoming.slice(0, 3).map((l) => (
              <li key={l.conversation_id}>
                Consultation with {l.homeowner_first_name ?? 'a client'}:{' '}
                {consultationTimeWords(l.consultation!)}
              </li>
            ))}
          </ul>
        ) : null}
        {reviews > 0 ? (
          <p>
            {reviews} finished {reviews === 1 ? 'job has' : 'jobs have'} no review request. Ask for
            a review in the Tatva app.
          </p>
        ) : null}
      </section>
      {profile || verification ? (
        <section aria-labelledby="pro-profile">
          <h2 id="pro-profile" className="t-title-3">
            Your profile
          </h2>
          {verification ? <p>Verification: {verification}</p> : null}
          {profile ? (
            <p>
              {profile.visible
                ? 'Homeowners can find your profile.'
                : (profile.reason_if_hidden ?? 'Homeowners cannot find your profile yet.')}
            </p>
          ) : null}
          {profile && profile.missing.length > 0 ? (
            <ul className={styles.plain} aria-label="Still missing">
              {profile.missing.map((m) => (
                <li key={m.code}>
                  {/* HZ-02 FR-5: each missing item goes to where it is added. */}
                  <Link href={checklistItemPath(m.code)} className={styles.missing}>
                    {m.label}
                  </Link>
                  <span className={styles.muted}>{m.reason}</span>
                </li>
              ))}
            </ul>
          ) : null}
          {profile ? (
            <Link href={CHECKLIST_PATH} className={styles.thread}>
              Profile checklist and preview
            </Link>
          ) : null}
        </section>
      ) : null}
      {problem ? <p role="alert">{problem}</p> : null}
      <section aria-labelledby="pro-numbers">
        <h2 id="pro-numbers" className="t-title-3">
          How you are doing
        </h2>
        <ul className={styles.plain}>
          {proMetricLines(metrics).map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
        <p className={styles.muted}>{metrics.note}</p>
      </section>
      {online ? null : (
        <p role="status" id={offlineId}>
          {OFFLINE_WORDS}
        </p>
      )}
      {pipeline.leads.length === 0 ? (
        <NoLeads profile={profile} />
      ) : (
        <div className={styles.board}>
          {PIPELINE_STAGES.map((stage) => (
            <section
              key={stage}
              aria-label={`${PIPELINE_STAGE_LABELS[stage]}, ${pipeline.counts[stage]}`}
              className={pipeline.counts[stage] === 0 ? styles.emptyColumn : styles.column}
            >
              <h2 className="t-title-3">
                {PIPELINE_STAGE_LABELS[stage]} {pipeline.counts[stage]}
              </h2>
              <ul className={styles.plain}>
                {pipeline.leads
                  .filter((l) => l.stage === stage)
                  .map((lead) => (
                    <Lead
                      key={lead.conversation_id}
                      lead={lead}
                      thread={thread}
                      write={write}
                      readOnlyWhy={online ? undefined : offlineId}
                    />
                  ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

/** The empty board: what to do next, (HZ-10 section 6). */
function NoLeads({ profile }: { profile: ProfileCompleteness | null }) {
  // Whether the profile is complete could not be read, so nothing is claimed about it.
  if (!profile) return <p>No requests yet. They show here when a homeowner asks for you.</p>;
  if (profile.missing.length === 0)
    return <p>No requests yet. They show here when a homeowner asks for you.</p>;
  return (
    <p>
      No requests yet. <Link href={CHECKLIST_PATH}>Complete your profile</Link> to be found.
    </p>
  );
}

function Lead({
  lead,
  thread,
  write,
  readOnlyWhy,
}: {
  lead: PipelineLead;
  thread: boolean;
  write: (id: string, what: 'stage' | 'note', body: object) => Promise<void>;
  /** Offline: the id of the line that says why nothing here can be changed. */
  readOnlyWhy?: string;
}) {
  const readOnly = readOnlyWhy !== undefined;
  const [note, setNote] = useState(lead.note ?? '');
  const name = lead.homeowner_first_name ?? 'A client';
  const next = proNextStep(lead);
  return (
    <li className={styles.lead}>
      <strong>{name}</strong>
      {lead.reply_due ? <span>Reply due</span> : null}
      {lead.request ? (
        <>
          <span>
            {lead.request.room_type.replace(/_/g, ' ')},{' '}
            {CONSULTATION_MODE_LABELS[lead.request.mode].toLowerCase()}
          </span>
          <LeadRequest conversationId={lead.conversation_id} name={name} />
        </>
      ) : null}
      {lead.consultation ? (
        <span>Consultation: {consultationTimeWords(lead.consultation)}</span>
      ) : null}
      {lead.lost_reason ? <span>{lead.lost_reason}</span> : null}
      {lead.manual ? <span className={styles.muted}>Marked by you</span> : null}
      {next ? <span>{next}</span> : null}
      {thread ? (
        <Link
          href={`/messages/${lead.conversation_id}`}
          aria-label={`Conversation with ${name}`}
          className={styles.thread}
        >
          Open the conversation
        </Link>
      ) : null}
      <label className={styles.field}>
        Stage
        <select
          aria-label={`Stage for ${name}`}
          value={lead.stage}
          disabled={readOnly}
          aria-describedby={readOnlyWhy}
          onChange={(e) =>
            void write(lead.conversation_id, 'stage', { stage: e.target.value as PipelineStage })
          }
        >
          {PIPELINE_STAGES.map((s) => (
            <option key={s} value={s}>
              {PIPELINE_STAGE_LABELS[s]}
            </option>
          ))}
        </select>
      </label>
      <label className={styles.field}>
        Your private note
        <textarea
          aria-label={`Private note about ${name}`}
          value={note}
          maxLength={LEAD_NOTE_MAX}
          rows={2}
          readOnly={readOnly}
          aria-describedby={readOnlyWhy}
          onChange={(e) => setNote(e.target.value)}
        />
      </label>
      <button
        type="button"
        className={buttonClass('secondary')}
        disabled={readOnly}
        // The kit draws a disabled button from this attribute.
        aria-disabled={readOnly || undefined}
        aria-describedby={readOnlyWhy}
        onClick={() => void write(lead.conversation_id, 'note', { body: note.trim() || null })}
      >
        Save note
      </button>
    </li>
  );
}

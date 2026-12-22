'use client';

import {
  CONSULTATION_MODE_LABELS,
  consultationTimeWords,
  LEAD_NOTE_MAX,
  Pipeline,
  PIPELINE_STAGE_LABELS,
  PIPELINE_STAGES,
  PipelineLead,
  ProMetrics,
  proMetricLines,
  type PipelineStage,
} from '@tatva/contracts';
import { buttonClass } from '@tatva/ui-web';
import { useCallback, useEffect, useState } from 'react';
import { memberFetch } from '@/lib/member-api';
import { signInFor } from '@/lib/member-shell';
import styles from './pro-pipeline.module.css';

type State =
  | { kind: 'loading' }
  | { kind: 'ready'; pipeline: Pipeline; metrics: ProMetrics }
  | { kind: 'gone' }
  | { kind: 'failed' };

/** Reads the board; null after sending a signed-out person away. */
async function read(): Promise<State | null> {
  const [p, m] = await Promise.all([
    memberFetch('/professionals/me/pipeline', Pipeline),
    memberFetch('/professionals/me/metrics', ProMetrics),
  ]);
  if (p.ok && m.ok) return { kind: 'ready', pipeline: p.data, metrics: m.data };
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
 * decides whose leads these are. A private note is shown only here, to the professional.
 */
export function ProPipeline() {
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [problem, setProblem] = useState<string | null>(null);

  const load = useCallback(async () => {
    const next = await read();
    if (next) setState(next);
  }, []);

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
  if (state.kind === 'gone') return <p>Leads are not available for this account.</p>;
  if (state.kind === 'failed')
    return (
      <div>
        <p role="alert">We could not load your leads. Check your connection and try again.</p>
        <button type="button" className={buttonClass('secondary')} onClick={() => void load()}>
          Try again
        </button>
      </div>
    );

  const { pipeline, metrics } = state;
  return (
    <div className={styles.page}>
      <h1 className="t-title-1">Leads</h1>
      <p role="status">
        {pipeline.reply_due === 0
          ? 'No replies due.'
          : `${pipeline.reply_due} ${pipeline.reply_due === 1 ? 'reply' : 'replies'} due.`}
      </p>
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
      {pipeline.leads.length === 0 ? (
        <p>No requests yet. Complete your profile in the Tatva app to be found.</p>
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
                    <Lead key={lead.conversation_id} lead={lead} write={write} />
                  ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

function Lead({
  lead,
  write,
}: {
  lead: PipelineLead;
  write: (id: string, what: 'stage' | 'note', body: object) => Promise<void>;
}) {
  const [note, setNote] = useState(lead.note ?? '');
  const name = lead.homeowner_first_name ?? 'A client';
  return (
    <li className={styles.lead}>
      <strong>{name}</strong>
      {lead.reply_due ? <span>Reply due</span> : null}
      {lead.request ? (
        <span>
          {lead.request.room_type.replace(/_/g, ' ')},{' '}
          {CONSULTATION_MODE_LABELS[lead.request.mode].toLowerCase()}
        </span>
      ) : null}
      {lead.consultation ? (
        <span>Consultation: {consultationTimeWords(lead.consultation)}</span>
      ) : null}
      {lead.lost_reason ? <span>{lead.lost_reason}</span> : null}
      {lead.manual ? <span className={styles.muted}>Marked by you</span> : null}
      <label className={styles.field}>
        Stage
        <select
          aria-label={`Stage for ${name}`}
          value={lead.stage}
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
          onChange={(e) => setNote(e.target.value)}
        />
      </label>
      <button
        type="button"
        className={buttonClass('secondary')}
        onClick={() => void write(lead.conversation_id, 'note', { body: note.trim() || null })}
      >
        Save note
      </button>
    </li>
  );
}

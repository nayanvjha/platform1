'use client';

import {
  type ConsultationRequest,
  type ConsultationRespond,
  type ConsultationWindow,
  consultationPartFor,
  consultationPartsLeft,
} from '@tatva/contracts';
import { useState } from 'react';
import styles from '../plan-studio/studio.module.css';
import { threadApi } from './consultation-client';
import {
  answerRefusal,
  CONSULT_COPY,
  PART_LABELS,
  todayInIndia,
  windowWords,
} from './consultation-copy';

/**
 * HZ-09 FR-7 (web): the professional accepts one of the times asked for, or suggests another. The
 * server posts the answer into the thread as a message, so the homeowner is told the usual way.
 */
export function AnswerForm({
  request,
  onAnswered,
  onRequest,
}: {
  request: ConsultationRequest;
  onAnswered: (r: ConsultationRequest) => void;
  /** The homeowner sent a newer request: it takes the place of the one shown. */
  onRequest: (r: ConsultationRequest) => void;
}) {
  const [date, setDate] = useState('');
  const [pickedPart, setPart] = useState<ConsultationWindow['part']>('morning');
  // A part of today that is over gives way to the next one.
  const part = consultationPartFor(date, pickedPart);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const today = todayInIndia();

  async function answer(body: ConsultationRespond) {
    if (busy) return;
    setBusy(true);
    setError(null);
    const r = await threadApi.respond(request.conversation_id, body);
    // The answer was for an older request: show the one the server holds now, then say so.
    if (!r.ok && r.code === 'INVALID_STATE') {
      const now = await threadApi.request(request.conversation_id);
      if (now.ok) onRequest(now.data);
    }
    setBusy(false);
    if (r.ok) onAnswered(r.data);
    else setError(answerRefusal(r.status, r.code));
  }

  return (
    <div
      style={{ display: 'grid', gap: 'var(--tv-space-12)', marginTop: 'var(--tv-space-16)' }}
      data-testid="consult-answer"
    >
      {request.windows.map((w, i) =>
        w.date >= today ? (
          <div key={`${w.date}-${w.part}`}>
            <button
              type="button"
              className={styles.btnPrimary}
              disabled={busy}
              onClick={() =>
                void answer({ action: 'accept', request_id: request.id, window_index: i })
              }
            >
              {CONSULT_COPY.accept(windowWords(w))}
            </button>
          </div>
        ) : (
          <p key={`${w.date}-${w.part}`} className={styles.muted}>
            {CONSULT_COPY.dayPassed(windowWords(w))}
          </p>
        ),
      )}
      <form
        className={styles.row}
        style={{ alignItems: 'flex-end' }}
        onSubmit={(e) => {
          e.preventDefault();
          if (!date || date < today || !consultationPartsLeft(date).includes(part))
            setError(CONSULT_COPY.pastDay);
          else void answer({ action: 'propose', request_id: request.id, window: { date, part } });
        }}
        noValidate
      >
        <label className={styles.field}>
          <span>{CONSULT_COPY.day}</span>
          <input
            type="date"
            min={today}
            className={styles.input}
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
        </label>
        <label className={styles.field}>
          <span>{CONSULT_COPY.part}</span>
          <select
            className={styles.select}
            value={part}
            onChange={(e) => setPart(e.target.value as ConsultationWindow['part'])}
          >
            {consultationPartsLeft(date).map((p) => (
              <option key={p} value={p}>
                {PART_LABELS[p]}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className={styles.btn} disabled={busy}>
          {CONSULT_COPY.propose}
        </button>
      </form>
      {error ? (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      ) : null}
      <p className={styles.caption}>{CONSULT_COPY.answerHint}</p>
    </div>
  );
}

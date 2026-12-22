'use client';

import {
  RATING_WORDS,
  REVIEW_ANSWER_LABELS,
  REVIEW_BODY_MAX,
  REVIEW_BODY_MIN,
  REVIEW_TITLE_MAX,
  type ReviewAnswers,
  type ReviewRequestView,
} from '@tatva/contracts';
import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { useOnline } from '@/components/ui/useOnline';
import styles from '../plan-studio/studio.module.css';
import { signInHref } from '../sharing/return-path';
import { reviewWriteApi } from './review-write-client';
import { REVIEW_WEB_COPY as COPY } from './review-write-copy';
import mine from './review-write.module.css';

type State =
  | { kind: 'loading' | 'failed' | 'signedout' | 'wrong' | 'expired' | 'unavailable' | 'sent' }
  | { kind: 'ready'; job: ReviewRequestView };

const RATINGS = [1, 2, 3, 4, 5] as const;
const ANSWERS = Object.keys(REVIEW_ANSWER_LABELS) as (keyof ReviewAnswers)[];

/**
 * HZ-05 SCR-53 (web): where the professional's one-time review link lands in a browser. The server
 * decides everything: only the job's homeowner, signed in, while the link is unused and in date.
 * The token is in the address only; the page sends no referrer and is never indexed. Behind
 * `mvx_reviews` (the review wording waits for counsel), so every answer is 404 while it is off.
 */
export function ReviewWritePage({ token, signInOn }: { token: string; signInOn: boolean }) {
  const [state, setState] = useState<State>({ kind: 'loading' });

  const load = useCallback(async () => {
    setState({ kind: 'loading' });
    const r = await reviewWriteApi.open(token);
    if (r.ok) setState(r.data.already_reviewed ? { kind: 'sent' } : { kind: 'ready', job: r.data });
    else if (r.status === 401) setState({ kind: 'signedout' });
    else if (r.status === 403) setState({ kind: 'wrong' });
    else if (r.status === 404) setState({ kind: 'unavailable' });
    else if (r.details.rule === 'link_expired') setState({ kind: 'expired' });
    else setState({ kind: 'failed' });
  }, [token]);
  useEffect(() => {
    // load() changes state only after its first await.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  return (
    <main className={styles.accountPage} data-testid="review-write">
      <h1 className={styles.display}>{COPY.title}</h1>
      {state.kind === 'loading' ? (
        <p className={styles.muted} role="status">
          {COPY.loading}
        </p>
      ) : null}
      {state.kind === 'failed' ? (
        <div role="alert">
          <p className={styles.error}>{COPY.failed}</p>
          <button type="button" className={styles.btn} onClick={() => void load()}>
            {COPY.retry}
          </button>
        </div>
      ) : null}
      {state.kind === 'signedout' ? (
        signInOn ? (
          <p>
            {COPY.signIn} <a href={signInHref(`/reviews/${token}`)}>{COPY.signInLink}</a>
          </p>
        ) : (
          <p>{COPY.appOnly}</p>
        )
      ) : null}
      {state.kind === 'wrong' ? <p role="alert">{COPY.wrongPerson}</p> : null}
      {state.kind === 'expired' ? <p>{COPY.expired}</p> : null}
      {state.kind === 'unavailable' ? <p>{COPY.unavailable}</p> : null}
      {state.kind === 'sent' ? <p role="status">{COPY.already}</p> : null}
      {state.kind === 'ready' ? <Form token={token} job={state.job} /> : null}
      {state.kind === 'signedout' || state.kind === 'ready' ? (
        <p>
          <a href={`tatva://review/${token}`}>{COPY.openInApp}</a>
        </p>
      ) : null}
    </main>
  );
}

function Form({ token, job }: { token: string; job: ReviewRequestView }) {
  const online = useOnline();
  const [rating, setRating] = useState<number | null>(null);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [answers, setAnswers] = useState<ReviewAnswers>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const length = body.trim().length;
  const ready = rating !== null && length >= REVIEW_BODY_MIN && online && !busy;

  async function send(e: FormEvent) {
    e.preventDefault();
    if (!ready || rating === null) return;
    setBusy(true);
    setError(null);
    const r = await reviewWriteApi.write(job.project_id, {
      rating,
      ...(title.trim() ? { title: title.trim() } : {}),
      body: body.trim(),
      answers,
      request_token: token,
    });
    setBusy(false);
    if (r.ok) setSent(true);
    else {
      const rule = r.details.rule;
      setError((typeof rule === 'string' ? COPY.refused[rule] : undefined) ?? COPY.sendFailed);
    }
  }

  if (sent) return <p role="status">{COPY.sent}</p>;
  return (
    <form className={mine.form} onSubmit={(e) => void send(e)}>
      <p className={styles.muted}>{COPY.intro}</p>
      <h2>{COPY.forJob(job.project_title, job.professional_name)}</h2>
      <fieldset className={mine.group}>
        <legend>{COPY.ratingLabel}</legend>
        {RATINGS.map((n) => (
          <label key={n} className={mine.choice}>
            <input
              type="radio"
              name="rating"
              value={n}
              checked={rating === n}
              onChange={() => setRating(n)}
            />
            {COPY.ratingText(n, RATING_WORDS[n])}
          </label>
        ))}
      </fieldset>
      <label className={mine.field}>
        {COPY.titleLabel}
        <input
          type="text"
          value={title}
          maxLength={REVIEW_TITLE_MAX}
          onChange={(e) => setTitle(e.target.value)}
        />
      </label>
      <label className={mine.field}>
        {COPY.bodyLabel}
        <textarea
          rows={6}
          value={body}
          maxLength={REVIEW_BODY_MAX}
          aria-describedby="review-body-hint"
          onChange={(e) => setBody(e.target.value)}
        />
      </label>
      <p id="review-body-hint" className={styles.muted}>
        {COPY.bodyHint(length, REVIEW_BODY_MIN, REVIEW_BODY_MAX)}
      </p>
      <fieldset className={mine.group}>
        <legend>{COPY.answersLabel}</legend>
        {ANSWERS.map((key) => (
          <label key={key} className={mine.choice}>
            <input
              type="checkbox"
              checked={answers[key] === true}
              onChange={(e) =>
                setAnswers((a) => {
                  const next = { ...a };
                  if (e.target.checked) next[key] = true;
                  else delete next[key];
                  return next;
                })
              }
            />
            {REVIEW_ANSWER_LABELS[key]}
          </label>
        ))}
      </fieldset>
      {!online ? <p role="status">{COPY.offline}</p> : null}
      {error ? (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      ) : null}
      <button type="submit" className={styles.btnPrimary} disabled={!ready}>
        {busy ? COPY.sending : COPY.send}
      </button>
    </form>
  );
}

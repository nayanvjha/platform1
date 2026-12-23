'use client';

/*
 * AI-08 (`mvx_ai_results`) on the web, under a finished picture: "Another look" (two more takes on
 * the picture shown) and "Was this useful?". Another look spends a design, so it says what it uses
 * and starts only on Make it, once per press; a retry after a lost answer is the same request
 * (`studio-client`). Feedback is free and kept with the picture, as on the phone.
 */

import { AiRunOutput, type AiFeedback } from '@tatva/contracts';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { memberFetch } from '@/lib/member-api';
import { refusalText } from './StudioTools';
import { startVariations } from './studio-client';
import styles from './workspace.module.css';

export const EXTRAS_COPY = {
  anotherLook: 'Another look',
  title: 'Make another look?',
  body: 'Two more takes on this picture, added to the strip.',
  make: 'Make another look',
  making: 'Starting',
  notNow: 'Not now',
  started: 'Two more looks are on their way. They will join the strip.',
  useful: 'Was this useful?',
  yes: 'Yes, this is good',
  no: 'No, something is wrong',
  why: 'What was wrong?',
  thanks: 'Thanks. Your answer was sent.',
  failed: "Couldn't send. Nothing was lost. Try again.",
  reason: {
    wrong_room: 'It is not my room',
    changed_structure: 'The shape or windows moved',
    wrong_style: 'Not the style I asked for',
    low_quality: 'Not good enough',
    other: 'Something else',
  } satisfies Record<Exclude<AiFeedback, 'liked'>, string>,
} as const;

/** How many takes "Another look" asks for (FR-4). */
export const ANOTHER_LOOK_COUNT = 2;

export function AnotherLook({
  projectId,
  versionId,
  cost,
  disabled,
  withConsent,
  onStarted,
}: {
  projectId: string;
  versionId: string;
  /** The cost line with the designs left. */
  cost: string;
  disabled: boolean;
  withConsent: (run: () => void) => void;
  onStarted: () => void;
}) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ bad: boolean; text: string } | null>(null);
  const starting = useRef(false);

  const make = () =>
    withConsent(() => {
      // Set before any await, so a double press is one request.
      if (starting.current) return;
      starting.current = true;
      setBusy(true);
      setSaid(null);
      void startVariations(projectId, versionId, ANOTHER_LOOK_COUNT).then((r) => {
        starting.current = false;
        setBusy(false);
        if (!r.ok) return setSaid({ bad: true, text: refusalText(r) });
        setAsking(false);
        setSaid({ bad: false, text: EXTRAS_COPY.started });
        onStarted();
      });
    });

  return (
    <div className={styles.dialogFields} data-another-look="">
      {asking ? (
        <div className={styles.chatProposal} aria-live="polite">
          <p className={styles.label}>{EXTRAS_COPY.title}</p>
          <p className={styles.help}>{EXTRAS_COPY.body}</p>
          <p className={styles.meta} data-look-cost="">
            {cost}
          </p>
          <div className={styles.row}>
            <Button
              size="sm"
              loading={busy}
              loadingLabel={EXTRAS_COPY.making}
              disabled={busy || disabled}
              onClick={make}
              data-look-action="make"
            >
              {EXTRAS_COPY.make}
            </Button>
            <button
              type="button"
              className={styles.iconButton}
              disabled={busy}
              data-look-action="not-now"
              onClick={() => setAsking(false)}
            >
              {EXTRAS_COPY.notNow}
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          className={styles.iconButton}
          disabled={disabled}
          data-look-action="ask"
          onClick={() => {
            setSaid(null);
            setAsking(true);
          }}
        >
          {EXTRAS_COPY.anotherLook}
        </button>
      )}
      {said ? (
        <p role={said.bad ? 'alert' : 'status'} className={said.bad ? styles.error : styles.help}>
          {said.text}
        </p>
      ) : null}
    </div>
  );
}

const REASONS = Object.keys(EXTRAS_COPY.reason) as (keyof typeof EXTRAS_COPY.reason)[];

/** Thumbs on one Tatva AI picture. The answer is about the picture, never a score of the room. */
export function ResultFeedback({
  runId,
  outputId,
  disabled,
}: {
  runId: string;
  outputId: string;
  disabled: boolean;
}) {
  const [answer, setAnswer] = useState<AiFeedback | null>(null);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  const send = async (feedback: AiFeedback) => {
    setBusy(true);
    setFailed(false);
    const r = await memberFetch(`/ai/runs/${runId}/outputs/${outputId}`, AiRunOutput, {
      method: 'PATCH',
      body: { feedback },
    });
    if (!live.current) return;
    setBusy(false);
    if (!r.ok) return setFailed(true);
    setAnswer(feedback);
    setAsking(false);
  };
  const off = disabled || busy;
  return (
    <div className={styles.dialogFields} data-result-feedback="">
      <div className={styles.resultBar} role="group" aria-label={EXTRAS_COPY.useful}>
        <span className={styles.meta}>{EXTRAS_COPY.useful}</span>
        <button
          type="button"
          className={styles.iconButton}
          aria-pressed={answer === 'liked'}
          disabled={off}
          data-feedback="up"
          onClick={() => void send('liked')}
        >
          {EXTRAS_COPY.yes}
        </button>
        <button
          type="button"
          className={styles.iconButton}
          aria-pressed={answer !== null && answer !== 'liked'}
          aria-expanded={asking}
          disabled={off}
          data-feedback="down"
          onClick={() => setAsking((v) => !v)}
        >
          {EXTRAS_COPY.no}
        </button>
      </div>
      {asking ? (
        <div className={styles.resultBar} role="group" aria-label={EXTRAS_COPY.why}>
          {REASONS.map((r) => (
            <button
              key={r}
              type="button"
              className={styles.iconButton}
              aria-pressed={answer === r}
              disabled={off}
              data-feedback={r}
              onClick={() => void send(r)}
            >
              {EXTRAS_COPY.reason[r]}
            </button>
          ))}
        </div>
      ) : null}
      {failed ? (
        <p role="alert" className={styles.error}>
          {EXTRAS_COPY.failed}
        </p>
      ) : answer ? (
        <p role="status" className={styles.help}>
          {EXTRAS_COPY.thanks}
        </p>
      ) : null}
    </div>
  );
}

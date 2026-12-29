'use client';

import {
  COUNTER_NOTICE_MAX,
  CLIENT_FEATURE,
  CounterNoticeSent,
  HEADER,
  MemberRightsCaseList,
  type MemberRightsCase,
} from '@tatva/contracts';
import {
  counterNoticeProblemText,
  counterNoticeSettled,
  DECISIONS,
  RIGHTS_CASES,
} from '@tatva/core';
import { buttonClass, Sheet } from '@tatva/ui-web';
import { EmptyState } from '@tatva/ui-web/states/EmptyState';
import { CheckboxField, TextAreaField } from '@tatva/ui-web/ui/Field';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { memberFetch } from '@/lib/member-api';
import { signInFor } from '@/lib/member-shell';
import { RowSkeleton } from './NotificationsList';
import styles from './decisions.module.css';

/**
 * PT-10 (FR-6, `mvx_rights_notice`) on the web, as on the phone: open complaints about who owns
 * something of the member's, and the one answer each takes. Never who complained. `alone` when the page
 * has no list of decisions under it. The words await legal review (`RIGHTS_CASES`, CQ-05, CQ-07).
 */
export function RightsCases({
  alone,
  day,
  onSaid,
  onOpen,
}: {
  alone: boolean;
  /** How many are open, each time the list is read. */
  onOpen?: (count: number) => void;
  day: (iso: string) => string;
  onSaid: (said: string) => void;
}) {
  const [items, setItems] = useState<MemberRightsCase[] | null>(null);
  const [state, setState] = useState<'ok' | 'failed' | 'off'>('ok');
  const [tick, setTick] = useState(0);
  const [answering, setAnswering] = useState<MemberRightsCase | null>(null);
  useEffect(() => {
    let live = true;
    void memberFetch('/me/rights-cases', MemberRightsCaseList, {
      headers: { [HEADER.clientFeatures]: CLIENT_FEATURE.rightsHeld },
    }).then((r) => {
      if (!live) return;
      if (r.status === 401) return window.location.assign(signInFor('/account/decisions'));
      // Switched off since this page opened: the part is simply not there.
      setState(r.ok ? 'ok' : r.status === 404 ? 'off' : 'failed');
      if (r.ok) {
        setItems(r.data.data);
        onOpen?.(r.data.data.length);
      }
    });
    return () => {
      live = false;
    };
  }, [tick, onOpen]);
  const reload = () => setTick((t) => t + 1);

  const none = alone ? (
    <EmptyState icon="status-success" title={RIGHTS_CASES.empty} headingLevel={2}>
      {RIGHTS_CASES.emptyBody}
    </EmptyState>
  ) : null;
  if (state === 'off') return none;
  if (items === null)
    return state === 'failed' ? (
      <EmptyState icon="status-attention" title={RIGHTS_CASES.failed} headingLevel={2}>
        <button type="button" className={buttonClass('secondary')} onClick={reload}>
          {DECISIONS.retry}
        </button>
      </EmptyState>
    ) : (
      <RowSkeleton label="Loading complaints" />
    );
  if (items.length === 0) return none;

  return (
    <section className={styles.cases} aria-labelledby="rights-cases-title">
      <h2 id="rights-cases-title" className="t-title-2">
        {RIGHTS_CASES.heading}
      </h2>
      <p className={styles.muted}>{RIGHTS_CASES.intro}</p>
      <ul className={styles.list}>
        {items.map((c) => (
          <li key={c.id} data-testid={`rights-case-${c.id}`}>
            <h3 className="t-title-3">{DECISIONS.what(c.content, c.title)}</h3>
            {c.held ? <p>{RIGHTS_CASES.held}</p> : null}
            <p className={styles.muted}>
              {c.answered_at
                ? RIGHTS_CASES.answered(day(c.answered_at))
                : RIGHTS_CASES.received(day(c.received_at))}
            </p>
            {c.answered_at ? null : (
              <button
                type="button"
                className={buttonClass('secondary')}
                onClick={() => setAnswering(c)}
              >
                {RIGHTS_CASES.answer}
                <span className="visually-hidden">: {DECISIONS.what(c.content, c.title)}</span>
              </button>
            )}
          </li>
        ))}
      </ul>
      <Sheet
        open={answering !== null}
        title={RIGHTS_CASES.sheetTitle}
        onClose={() => setAnswering(null)}
      >
        {answering ? (
          <AnswerForm
            key={answering.id}
            item={answering}
            onSettled={reload}
            onSent={() => {
              onSaid(RIGHTS_CASES.sent);
              setAnswering(null);
            }}
          />
        ) : null}
      </Sheet>
    </section>
  );
}

function AnswerForm({
  item,
  onSent,
  onSettled,
}: {
  item: MemberRightsCase;
  onSent: () => void;
  /** Sent, or no longer possible: the list is read again. */
  onSettled: () => void;
}) {
  const [text, setText] = useState('');
  const [stated, setStated] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const sending = useRef(false);
  async function send(e: FormEvent) {
    e.preventDefault();
    if (sending.current) return;
    if (!text.trim()) return setProblem(RIGHTS_CASES.needWords);
    if (!stated) return setProblem(RIGHTS_CASES.needStatement);
    sending.current = true;
    setBusy(true);
    setProblem(null);
    const r = await memberFetch(`/me/removals/${item.id}/counter-notice`, CounterNoticeSent, {
      method: 'POST',
      body: { text: text.trim(), statement: true },
    });
    sending.current = false;
    setBusy(false);
    if (r.ok) {
      onSettled();
      return onSent();
    }
    if (r.status === 401) return window.location.assign(signInFor('/account/decisions'));
    setProblem(counterNoticeProblemText(r.code));
    if (counterNoticeSettled(r.code)) onSettled();
  }
  return (
    <form className={styles.form} onSubmit={(e) => void send(e)} noValidate>
      <p>
        <strong>{DECISIONS.what(item.content, item.title)}</strong>
      </p>
      <p className={styles.muted}>{RIGHTS_CASES.note}</p>
      <TextAreaField
        label={RIGHTS_CASES.text}
        value={text}
        maxLength={COUNTER_NOTICE_MAX}
        rows={5}
        onChange={(e) => {
          setText(e.target.value);
          setProblem(null);
        }}
      />
      <CheckboxField
        label={RIGHTS_CASES.statement}
        checked={stated}
        onChange={(e) => {
          setStated(e.target.checked);
          setProblem(null);
        }}
      />
      {problem ? (
        <p role="alert" className={styles.problem}>
          {problem}
        </p>
      ) : null}
      <div>
        <button type="submit" className={buttonClass('primary')} aria-disabled={busy}>
          {busy ? DECISIONS.sending : DECISIONS.send}
        </button>
      </div>
    </form>
  );
}

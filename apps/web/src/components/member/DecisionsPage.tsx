'use client';

import {
  APPEAL_REASON_MAX,
  AppealRequested,
  MemberRemovalList,
  type MemberRemoval,
} from '@tatva/contracts';
import { appealProblemText, DECISIONS } from '@tatva/core';
import { buttonClass, Sheet } from '@tatva/ui-web';
import { EmptyState } from '@tatva/ui-web/states/EmptyState';
import { TextAreaField } from '@tatva/ui-web/ui/Field';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { memberFetch } from '@/lib/member-api';
import { signInFor } from '@/lib/member-shell';
import { RowSkeleton } from './NotificationsList';
import { RightsCases } from './RightsCases';
import styles from './decisions.module.css';

const day = (iso: string) =>
  new Date(iso).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  });

/**
 * PT-10 part 3 (FR-7) on the web: what our team hid or removed of the member's own, why in one plain
 * sentence, and the one second look each decision allows. Never who reported it.
 */
function DecisionList({
  onSaid,
  quiet,
}: {
  onSaid: (said: string) => void;
  /** Complaints are open above, so an empty list says nothing instead of "No decisions". */
  quiet: boolean;
}) {
  const [items, setItems] = useState<MemberRemoval[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [tick, setTick] = useState(0);
  const [asking, setAsking] = useState<MemberRemoval | null>(null);
  useEffect(() => {
    let live = true;
    void memberFetch('/me/removals', MemberRemovalList).then((r) => {
      if (!live) return;
      if (r.status === 401) return window.location.assign(signInFor('/account/decisions'));
      setFailed(!r.ok);
      if (r.ok) setItems(r.data.data);
    });
    return () => {
      live = false;
    };
  }, [tick]);
  const reload = () => setTick((t) => t + 1);

  return (
    <>
      {items === null && failed ? (
        <EmptyState icon="status-attention" title={DECISIONS.failed} headingLevel={2}>
          <button type="button" className={buttonClass('secondary')} onClick={reload}>
            {DECISIONS.retry}
          </button>
        </EmptyState>
      ) : items === null ? (
        <RowSkeleton label="Loading decisions" />
      ) : items.length === 0 ? (
        quiet ? null : (
          <EmptyState icon="status-success" title={DECISIONS.empty} headingLevel={2}>
            {DECISIONS.emptyBody}
          </EmptyState>
        )
      ) : (
        <>
          <p className={styles.muted}>{DECISIONS.intro}</p>
          <ul className={styles.list}>
            {items.map((d) => (
              <li key={d.id} data-testid={`decision-${d.id}`}>
                <h2 className="t-title-3">{DECISIONS.what(d.content, d.title)}</h2>
                <p>{d.reason}</p>
                <p className={styles.muted}>{DECISIONS.decided(day(d.decided_at))}</p>
                {d.appeal ? (
                  <p className={styles.muted}>{DECISIONS.state[d.appeal.state]}</p>
                ) : d.can_appeal ? (
                  <button
                    type="button"
                    className={buttonClass('secondary')}
                    onClick={() => setAsking(d)}
                  >
                    {DECISIONS.ask}
                    <span className="visually-hidden">: {DECISIONS.what(d.content, d.title)}</span>
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        </>
      )}
      <Sheet open={asking !== null} title={DECISIONS.askTitle} onClose={() => setAsking(null)}>
        {asking ? (
          <AppealForm
            key={asking.id}
            decision={asking}
            onSettled={reload}
            onSent={() => {
              onSaid(DECISIONS.sent);
              setAsking(null);
            }}
          />
        ) : null}
      </Sheet>
    </>
  );
}

/**
 * "Decisions about your content" (PT-10): complaints waiting for the member's answer
 * (`mvx_rights_notice`) above what our team decided (`mvx_moderation_appeals`). Each part has its own
 * switch and its own read, so one never hides the other.
 */
export function DecisionsPage({
  decisions = true,
  rights = false,
}: {
  decisions?: boolean;
  rights?: boolean;
}) {
  const [said, setSaid] = useState('');
  const [open, setOpen] = useState(0);
  return (
    <section className={styles.page} aria-labelledby="decisions-title">
      <h1 id="decisions-title" className="t-title-1">
        {DECISIONS.title}
      </h1>
      <p role="status" className={said ? styles.muted : 'visually-hidden'}>
        {said}
      </p>
      {rights ? (
        <RightsCases alone={!decisions} day={day} onSaid={setSaid} onOpen={setOpen} />
      ) : null}
      {decisions ? <DecisionList onSaid={setSaid} quiet={rights && open > 0} /> : null}
    </section>
  );
}

function AppealForm({
  decision,
  onSent,
  onSettled,
}: {
  decision: MemberRemoval;
  onSent: () => void;
  /** Sent, or no longer possible: the list is read again. */
  onSettled: () => void;
}) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const sending = useRef(false);
  async function send(e: FormEvent) {
    e.preventDefault();
    if (sending.current) return;
    if (!text.trim()) return setProblem(DECISIONS.needWords);
    sending.current = true;
    setBusy(true);
    setProblem(null);
    const r = await memberFetch(`/me/removals/${decision.id}/appeal`, AppealRequested, {
      method: 'POST',
      body: { reason: text.trim() },
    });
    sending.current = false;
    setBusy(false);
    if (r.ok) {
      onSettled();
      return onSent();
    }
    if (r.status === 401) return window.location.assign(signInFor('/account/decisions'));
    setProblem(appealProblemText(r.code));
    if (r.code === 'APPEAL_EXISTS' || r.code === 'APPEAL_NOT_POSSIBLE') onSettled();
  }
  return (
    <form className={styles.form} onSubmit={(e) => void send(e)} noValidate>
      <p>
        <strong>{DECISIONS.what(decision.content, decision.title)}</strong>
      </p>
      <p className={styles.muted}>{DECISIONS.askNote}</p>
      <TextAreaField
        label={DECISIONS.reason}
        helper={DECISIONS.reasonHelper}
        value={text}
        maxLength={APPEAL_REASON_MAX}
        rows={5}
        onChange={(e) => {
          setText(e.target.value);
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

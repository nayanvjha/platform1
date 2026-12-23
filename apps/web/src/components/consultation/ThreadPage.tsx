'use client';

import type { ConsultationRequest, ConversationDetail, Message } from '@tatva/contracts';
import { useCallback, useEffect, useRef, useState } from 'react';
import styles from '../plan-studio/studio.module.css';
import { DECLINE_REASON_LABEL } from '@tatva/core';
import { ReportBlock } from '@/components/community/ReportBlock';
import { AnswerForm } from './AnswerForm';
import { ThreadLook } from './LookCard';
import { ProTools } from './ProTools';
import { threadApi } from './consultation-client';
import {
  CONSULT_COPY,
  counterpartName,
  mergeMessages,
  receivedDesignPath,
  refreshDelay,
  replyRefusal,
  requestFacts,
  requestStatus,
} from './consultation-copy';

/**
 * HZ-09 FR-6 (web): the one conversation thread. The consultation request sits at the top with where
 * it stands, then the messages, then the reply box. Call links open, plans open on the web, a board or
 * brief is named; anything else reads as its plain line. Read and reply only; other inbox features stay with UX-08. Refreshes
 * every 15 seconds while the tab is visible and backs off to 60 seconds after five empty refreshes.
 */
export function ThreadPage({
  conversationId,
  plans = false,
  look = false,
}: {
  conversationId: string;
  /** The web plan pages are on, so a plan sent here can be opened. */
  plans?: boolean;
  /** `mvx_look_search` is on: show the look sent with the request. */
  look?: boolean;
}) {
  const [msgs, setMsgs] = useState<Message[] | 'loading' | 'failed' | 'gone'>('loading');
  const [detail, setDetail] = useState<ConversationDetail | null>(null);
  const [request, setRequest] = useState<ConsultationRequest | null>(null);
  const [earlier, setEarlier] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const empties = useRef(0);
  const lastId = useRef<string | null>(null);
  const loadedOnce = useRef(false);
  // One id per text, so sending the same words again after a lost answer never posts them twice.
  const sending = useRef<{ body: string; id: string } | null>(null);

  const load = useCallback(async () => {
    const r = await threadApi.messages(conversationId);
    if (!r.ok) {
      setMsgs((m) => (Array.isArray(m) ? m : r.status === 404 ? 'gone' : 'failed'));
      return;
    }
    const newest = r.data.data.at(-1)?.id ?? null;
    const changed = newest !== lastId.current;
    empties.current = changed ? 0 : empties.current + 1;
    lastId.current = newest;
    setMsgs((m) => mergeMessages(Array.isArray(m) ? m : [], r.data.data));
    if (!loadedOnce.current) setEarlier(r.data.next_cursor);
    if (changed || !loadedOnce.current) {
      loadedOnce.current = true;
      if (newest) void threadApi.markRead(conversationId, newest);
      const [d, c] = await Promise.all([
        threadApi.detail(conversationId),
        threadApi.request(conversationId),
      ]);
      if (d.ok) setDetail(d.data);
      if (c.ok) setRequest(c.data);
    }
  }, [conversationId]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    const tick = async () => {
      if (stopped) return;
      if (document.visibilityState === 'visible') await load();
      if (stopped) return;
      timer = setTimeout(() => void tick(), refreshDelay(empties.current));
    };
    void tick();
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
    };
  }, [load]);

  /** After a report or a block: the messages, and whether the thread still takes a reply. */
  async function refresh() {
    empties.current = 0;
    await load();
    const d = await threadApi.detail(conversationId);
    if (d.ok) setDetail(d.data);
  }

  async function showEarlier() {
    if (!earlier) return;
    const r = await threadApi.messages(conversationId, earlier);
    if (!r.ok) return;
    setEarlier(r.data.next_cursor);
    setMsgs((m) => mergeMessages(Array.isArray(m) ? m : [], r.data.data));
  }

  async function send(e: React.FormEvent) {
    e.preventDefault();
    const body = text.trim();
    if (!body || busy) return;
    if (sending.current?.body !== body) sending.current = { body, id: crypto.randomUUID() };
    setBusy(true);
    setError(null);
    const r = await threadApi.send(conversationId, { body, client_msg_id: sending.current.id });
    setBusy(false);
    if (r.ok) {
      sending.current = null;
      setText('');
      empties.current = 0;
      await load();
    } else setError(replyRefusal(r.code));
  }

  const name = detail ? counterpartName(detail) : null;
  const pro = detail?.counterpart.kind === 'homeowner';
  // PT-10: report or block the other person here, or report one message under it. Read again after.
  const safety =
    detail && !detail.counterpart.is_former_member
      ? {
          block: { conversation_id: conversationId },
          name: name ?? CONSULT_COPY.them,
          onBlocked: () => void refresh(),
          onReported: () => void refresh(),
        }
      : null;
  if (msgs === 'gone')
    return (
      <main className={styles.accountPage} data-testid="thread">
        <h1 className={styles.display}>{CONSULT_COPY.threadTitle}</h1>
        <p>{CONSULT_COPY.threadGone}</p>
      </main>
    );
  return (
    <main className={styles.accountPage} data-testid="thread">
      <h1 className={styles.display}>{name ?? CONSULT_COPY.threadTitle}</h1>
      {safety ? (
        <ReportBlock target={{ type: 'user', conversation_id: conversationId }} {...safety} />
      ) : null}
      {request ? (
        <section aria-labelledby="request-title" data-testid="consult-card">
          <h2 id="request-title">{CONSULT_COPY.cardTitle}</h2>
          <p data-testid="consult-status">{requestStatus(request, pro)}</p>
          <ul className={styles.list}>
            {requestFacts(request).map((f) => (
              <li key={f}>{f}</li>
            ))}
          </ul>
          {pro &&
          detail.can_send &&
          (request.status === 'requested' || request.status === 'proposed') ? (
            <AnswerForm
              request={request}
              onRequest={setRequest}
              onAnswered={(r) => {
                setRequest(r);
                empties.current = 0;
                void load();
              }}
            />
          ) : null}
        </section>
      ) : null}
      {look ? <ThreadLook conversationId={conversationId} /> : null}
      {msgs === 'loading' ? <p className={styles.muted}>{CONSULT_COPY.loading}</p> : null}
      {msgs === 'failed' ? (
        <div role="alert">
          <p className={styles.error}>{CONSULT_COPY.threadFailed}</p>
          <button type="button" className={styles.btn} onClick={() => void load()}>
            {CONSULT_COPY.tryAgain}
          </button>
        </div>
      ) : null}
      {Array.isArray(msgs) && msgs.length === 0 ? <p>{CONSULT_COPY.threadEmpty}</p> : null}
      {earlier ? (
        <div>
          <button type="button" className={styles.btnGhost} onClick={() => void showEarlier()}>
            {CONSULT_COPY.earlier}
          </button>
        </div>
      ) : null}
      {Array.isArray(msgs) ? (
        <ul className={styles.list} aria-label="Messages" aria-live="polite">
          {msgs.map((m) => (
            <li key={m.id} data-testid={`msg-${m.sender}`}>
              {m.sender === 'system' ? null : (
                <span className={styles.caption}>
                  {m.sender === 'me' ? 'You' : (name ?? CONSULT_COPY.them)}
                </span>
              )}
              <MessageLine message={m} conversationId={conversationId} plans={plans} />
              {safety && m.sender === 'counterpart' && !m.hidden ? (
                <ReportBlock
                  target={{ type: 'message', id: m.id }}
                  onReported={safety.onReported}
                />
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {pro && detail.can_send ? (
        <ProTools
          detail={detail}
          onSent={() => {
            empties.current = 0;
            void load();
          }}
          onDeclined={(d) => {
            setDetail(d);
            void load();
          }}
        />
      ) : null}
      {detail && !detail.can_send ? (
        <div data-testid="read-only">
          <p className={styles.muted}>{CONSULT_COPY.readOnly}</p>
          {detail.declined && !pro ? (
            <a className={styles.btn} href="/professionals">
              {CONSULT_COPY.findOthers}
            </a>
          ) : null}
        </div>
      ) : (
        <form onSubmit={(e) => void send(e)} style={{ display: 'grid', gap: 'var(--tv-space-8)' }}>
          <label className={styles.field}>
            <span>{CONSULT_COPY.reply}</span>
            <textarea
              className={styles.textarea}
              maxLength={4000}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
          </label>
          {error ? (
            <p role="alert" className={styles.error}>
              {error}
            </p>
          ) : null}
          <div>
            <button type="submit" className={styles.btnPrimary} disabled={busy || !text.trim()}>
              {CONSULT_COPY.sendReply}
            </button>
          </div>
        </form>
      )}
    </main>
  );
}

function MessageLine({
  message: m,
  conversationId,
  plans,
}: {
  message: Message;
  conversationId: string;
  plans: boolean;
}) {
  if (m.hidden) return <p className={styles.muted}>{CONSULT_COPY.hidden}</p>;
  if (m.kind === 'call_link' && m.call_link)
    return m.call_link.replaced ? (
      <p className={styles.muted}>{CONSULT_COPY.linkReplaced}</p>
    ) : (
      <p>
        <a href={m.call_link.url} target="_blank" rel="noopener noreferrer nofollow">
          {CONSULT_COPY.joinCall(m.call_link.host_label)}
        </a>
      </p>
    );
  if (m.kind === 'system')
    return (
      <p className={styles.muted}>
        {m.system_event?.type === 'enquiry_declined'
          ? m.system_event.reason_code
            ? CONSULT_COPY.declinedWhy(DECLINE_REASON_LABEL[m.system_event.reason_code])
            : CONSULT_COPY.systemDeclined
          : CONSULT_COPY.systemOther}
      </p>
    );
  // A plan opens for the person it was sent to; the sender has it in their own project.
  const planLink = (planId: string) =>
    plans && m.sender === 'counterpart' ? (
      <a href={`/studio/plan/received/${conversationId}/${planId}`}>{CONSULT_COPY.openPlan}</a>
    ) : null;
  if (m.kind === 'plan' && m.plan)
    return (
      <p data-testid="card-plan">
        {CONSULT_COPY.planCard(m.plan.title, m.plan.version)}{' '}
        {m.plan.shared ? planLink(m.plan.plan_id) : CONSULT_COPY.noLongerShared}
      </p>
    );
  if (m.kind === 'board' && m.card)
    return (
      <p data-testid="card-board">
        {m.card.state === 'active'
          ? `${CONSULT_COPY.boardCard(m.card.title)}. ${CONSULT_COPY.openInApp}`
          : CONSULT_COPY.noLongerShared}
      </p>
    );
  if (m.kind === 'project_share' && m.project_share)
    return (
      <div data-testid="card-project">
        <p>{CONSULT_COPY.sharedFrom(m.project_share.project_name)}</p>
        <ul className={styles.list}>
          {m.project_share.items.map((x) => (
            <li key={x.kind === 'brief' ? 'brief' : x.kind === 'plan' ? x.plan_id : x.board_id}>
              {x.kind === 'plan' ? (
                <>
                  {CONSULT_COPY.planCard(x.title, x.version)} {planLink(x.plan_id)}
                </>
              ) : (
                `${x.kind === 'board' ? CONSULT_COPY.boardCard(x.title) : CONSULT_COPY.briefCard}. ${CONSULT_COPY.openInApp}`
              )}
            </li>
          ))}
        </ul>
      </div>
    );
  // The words keep their line breaks: a request is written one fact to a line.
  const design = receivedDesignPath(m.body);
  return (
    <>
      <p style={{ whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}>
        {m.body ?? CONSULT_COPY.other}
      </p>
      {design ? <a href={design}>{CONSULT_COPY.openDesign}</a> : null}
    </>
  );
}

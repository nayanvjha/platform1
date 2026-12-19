'use client';

import type { Message } from '@tatva/contracts';
import { useCallback, useEffect, useRef, useState } from 'react';
import styles from '../plan-studio/studio.module.css';
import { threadApi } from './consultation-client';
import { CONSULT_COPY } from './consultation-copy';

/**
 * HZ-09 FR-6 (web): the one conversation thread: text messages, replies and a plain line for
 * anything the web does not draw yet (cards, plans, files: "Open Tatva"). Read and reply only;
 * other inbox features stay with UX-08. Refreshes every 15 seconds while the tab is visible and
 * backs off to 60 seconds after five empty refreshes. TODO(UX-03): shared states kit.
 */
export function ThreadPage({ conversationId }: { conversationId: string }) {
  const [msgs, setMsgs] = useState<Message[] | 'loading' | 'failed'>('loading');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const empties = useRef(0);
  const lastCount = useRef(0);

  const load = useCallback(async () => {
    const r = await threadApi.messages(conversationId);
    if (!r.ok) {
      setMsgs((m) => (Array.isArray(m) ? m : 'failed'));
      return;
    }
    const list = [...r.data.data].sort((a, b) => a.created_at.localeCompare(b.created_at));
    empties.current = list.length === lastCount.current ? empties.current + 1 : 0;
    lastCount.current = list.length;
    setMsgs(list);
  }, [conversationId]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    const tick = async () => {
      if (stopped) return;
      if (document.visibilityState === 'visible') await load();
      timer = setTimeout(() => void tick(), empties.current >= 5 ? 60_000 : 15_000);
    };
    void tick();
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
    };
  }, [load]);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    const body = text.trim();
    if (!body) return;
    setBusy(true);
    setError(null);
    const r = await threadApi.send(conversationId, { body, client_msg_id: crypto.randomUUID() });
    setBusy(false);
    if (r.ok) {
      setText('');
      empties.current = 0;
      await load();
    } else setError(CONSULT_COPY.failed);
  }

  return (
    <main className={styles.accountPage} data-testid="thread">
      <h1 className={styles.display}>{CONSULT_COPY.threadTitle}</h1>
      {msgs === 'loading' ? <p className={styles.muted}>Loading</p> : null}
      {msgs === 'failed' ? (
        <div role="alert">
          <p className={styles.error}>{CONSULT_COPY.threadFailed}</p>
          <button type="button" className={styles.btn} onClick={() => void load()}>
            Try again
          </button>
        </div>
      ) : null}
      {Array.isArray(msgs) && msgs.length === 0 ? <p>{CONSULT_COPY.threadEmpty}</p> : null}
      {Array.isArray(msgs) ? (
        <ul className={styles.list} aria-label="Messages" aria-live="polite">
          {msgs.map((m) => (
            <li key={m.id} data-testid={`msg-${m.sender}`}>
              <span className={styles.caption}>
                {m.sender === 'me' ? 'You' : m.sender === 'counterpart' ? 'Them' : 'Tatva'}
              </span>
              <p>
                {m.hidden
                  ? 'This message is hidden.'
                  : m.kind === 'text' && m.body
                    ? m.body
                    : (m.body ?? CONSULT_COPY.other)}
              </p>
            </li>
          ))}
        </ul>
      ) : null}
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
    </main>
  );
}

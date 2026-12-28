'use client';

import {
  ConversationDetail,
  ConversationList,
  Message,
  MessageList,
  type ConversationSummary,
} from '@tatva/contracts';
import { buttonClass } from '@tatva/ui-web';
import { DeniedPanel } from '@tatva/ui-web/states/DeniedPanel';
import { EmptyState } from '@tatva/ui-web/states/EmptyState';
import { ErrorPanel } from '@tatva/ui-web/states/ErrorPanel';
import { tabId, tabPanelId, Tabs } from '@tatva/ui-web/ui/Tabs';
import { useOnline } from '@tatva/ui-web/ui/useOnline';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { memberFetch } from '@/lib/member-api';
import { signInFor } from '@/lib/member-shell';
import { readDraft, writeDraft } from '@/lib/reply-draft';
import type { MemberRole } from '@/lib/site-nav';
import { NotificationsList, RowSkeleton } from './NotificationsList';
import styles from './inbox.module.css';

type Segment = 'messages' | 'updates';
/** Under the 5 s in which a reply sent in the app must show here (INT-08), with room for the read. */
const POLL_MS = 4000;

export const nameOf = (c: ConversationSummary) =>
  c.counterpart.kind === 'professional'
    ? c.counterpart.display_name
    : (c.counterpart.name ?? 'A homeowner');

const when = (iso: string) => {
  const d = new Date(iso);
  return d.toDateString() === new Date().toDateString()
    ? d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })
    : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
};

const SHARED_WORDS: Partial<Record<Message['kind'], string>> = {
  board: 'A board was shared. Open it in the Tatva app.',
};

const SYSTEM_WORDS = {
  enquiry_declined: 'This enquiry was declined.',
  enquiry_reopened: 'The enquiry was opened again.',
  professional_unavailable: 'This professional is not available at the moment.',
  professional_available: 'This professional is available again.',
  member_left: 'This person is no longer on Tatva.',
} as const;

const previewOf = (c: ConversationSummary) =>
  c.last_message
    ? `${c.last_message.sender_is_me ? 'You: ' : ''}${c.last_message.snippet ?? 'Sent something. Open to see it.'}`
    : 'No messages yet';

/** Go to an Inbox address without a server round trip, so Back works on a phone browser. */
const go = (query: string) =>
  window.history.pushState(null, '', query ? `/inbox?${query}` : '/inbox');

const here = () => `${window.location.pathname}${window.location.search}`;

/**
 * UX-08 FR-2: Messages and Updates. From 1024 px the thread list and the open thread sit side by
 * side; narrower, one at a time with Back. The server checks membership on every read and write.
 */
export function Inbox({ role }: { role: MemberRole }) {
  const params = useSearchParams();
  const segment: Segment = params.get('segment') === 'updates' ? 'updates' : 'messages';
  const waiting = role === 'professional' && params.get('filter') === 'needs_reply';
  const open = params.get('c');
  return (
    <section className={styles.page} aria-labelledby="inbox-title">
      <div className={open ? styles.headHidden : styles.head}>
        <h1 id="inbox-title" className="t-title-1">
          Inbox
        </h1>
        <Tabs<Segment>
          label="Inbox"
          idPrefix="inbox"
          value={segment}
          onChange={(k) => go(k === 'updates' ? 'segment=updates' : '')}
          tabs={[
            { key: 'messages', label: 'Messages' },
            { key: 'updates', label: 'Updates' },
          ]}
        />
      </div>
      <div
        role="tabpanel"
        id={tabPanelId('inbox', segment)}
        aria-labelledby={tabId('inbox', segment)}
      >
        {segment === 'updates' ? (
          <NotificationsList />
        ) : (
          <Messages open={open} waiting={waiting} role={role} />
        )}
      </div>
    </section>
  );
}

type ListState =
  | { kind: 'loading' }
  | { kind: 'failed' }
  | { kind: 'ready'; rows: ConversationSummary[]; cursor: string | null };

function Messages({
  open,
  waiting,
  role,
}: {
  open: string | null;
  waiting: boolean;
  role: MemberRole;
}) {
  const [list, setList] = useState<ListState>({ kind: 'loading' });
  const [tick, setTick] = useState(0);
  const base = waiting ? '/conversations?limit=50&filter=needs_reply' : '/conversations?limit=50';

  const load = useCallback(
    (after: string | null) =>
      memberFetch(
        after ? `${base}&cursor=${encodeURIComponent(after)}` : base,
        ConversationList,
      ).then((r) => {
        if (!r.ok && r.status === 401) return window.location.assign(signInFor(here()));
        setList((was) => {
          if (!r.ok) return was.kind === 'ready' ? was : { kind: 'failed' };
          const before = after && was.kind === 'ready' ? was.rows : [];
          return { kind: 'ready', rows: [...before, ...r.data.data], cursor: r.data.next_cursor };
        });
      }),
    [base],
  );
  useEffect(() => {
    void load(null);
  }, [load, tick]);

  const keep = waiting ? 'filter=needs_reply&' : '';
  return (
    <div className={styles.panes}>
      <div className={open ? styles.listPaneHidden : styles.listPane}>
        {waiting ? (
          <p className={styles.muted}>
            Waiting for your reply.{' '}
            <button type="button" className={styles.textButton} onClick={() => go('')}>
              Show all messages
            </button>
          </p>
        ) : null}
        {list.kind === 'loading' ? <RowSkeleton label="Loading messages" /> : null}
        {list.kind === 'failed' ? <ErrorPanel onRetry={() => setTick((n) => n + 1)} /> : null}
        {list.kind === 'ready' && list.rows.length === 0 ? (
          <EmptyState icon="messages" title="No messages yet">
            {role === 'professional' ? (
              'Enquiries from homeowners will show here.'
            ) : (
              <>
                Write to a <Link href="/professionals">professional</Link> and the conversation
                shows here.
              </>
            )}
          </EmptyState>
        ) : null}
        {list.kind === 'ready' && list.rows.length > 0 ? (
          <ul className={styles.rows} aria-label="Conversations">
            {list.rows.map((c) => {
              const unread = c.unread_count > 0 && c.id !== open;
              return (
                <li key={c.id}>
                  <button
                    type="button"
                    className={`${styles.row} ${unread ? styles.unread : ''}`}
                    aria-current={c.id === open ? 'true' : undefined}
                    onClick={() => go(`${keep}c=${c.id}`)}
                  >
                    <span className={styles.line}>
                      {unread ? <span className={styles.dot} aria-hidden="true" /> : null}
                      <span className={styles.name}>{nameOf(c)}</span>
                      {unread ? <span className={styles.new}>New</span> : null}
                      <span className={styles.time}>
                        {c.last_message_at ? when(c.last_message_at) : ''}
                      </span>
                    </span>
                    <span className={styles.preview}>{previewOf(c)}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        ) : null}
        {list.kind === 'ready' && list.cursor ? (
          <button
            type="button"
            className={buttonClass('tertiary')}
            onClick={() => void load(list.cursor)}
          >
            More conversations
          </button>
        ) : null}
      </div>
      {open ? (
        <Thread
          key={open}
          id={open}
          onBack={() => go(waiting ? 'filter=needs_reply' : '')}
          onChanged={() => setTick((n) => n + 1)}
        />
      ) : (
        <p className={styles.pick}>Choose a conversation to read it.</p>
      )}
    </div>
  );
}

type ThreadState =
  | { kind: 'loading' }
  | { kind: 'failed' }
  | { kind: 'denied' }
  | { kind: 'ready'; detail: ConversationDetail; earlier: string | null };

/** New and changed messages replace their older copy; the order is the time they were written. */
export function merge(have: Message[], more: Message[]): Message[] {
  const byId = new Map(have.map((m) => [m.id, m]));
  for (const m of more) byId.set(m.id, m);
  return [...byId.values()].sort((a, b) => a.created_at.localeCompare(b.created_at));
}

export function Thread({
  id,
  onBack,
  onChanged,
}: {
  id: string;
  onBack: () => void;
  onChanged: () => void;
}) {
  const [state, setState] = useState<ThreadState>({ kind: 'loading' });
  const [messages, setMessages] = useState<Message[]>([]);
  const [tick, setTick] = useState(0);
  const since = useRef<string | null>(null);
  const marked = useRef<string | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const changed = useRef(onChanged);
  useEffect(() => {
    changed.current = onChanged;
  });

  const markRead = useCallback(
    async (rows: Message[]) => {
      const last = [...rows].reverse().find((m) => m.sender !== 'me');
      if (!last || marked.current === last.id) return;
      marked.current = last.id;
      const r = await memberFetch(`/conversations/${id}/read`, null, {
        method: 'POST',
        body: { last_read_message_id: last.id },
      });
      if (r.ok) changed.current();
    },
    [id],
  );

  useEffect(() => {
    let live = true;
    void Promise.all([
      memberFetch(`/conversations/${id}`, ConversationDetail),
      memberFetch(`/conversations/${id}/messages?limit=50`, MessageList),
    ]).then(([d, m]) => {
      if (!live) return;
      if (!d.ok || !m.ok) {
        const status = !d.ok ? d.status : (m as { status: number }).status;
        if (status === 401) return window.location.assign(signInFor(here()));
        return setState({ kind: status === 404 || status === 403 ? 'denied' : 'failed' });
      }
      since.current = m.data.server_time;
      setMessages(m.data.data);
      setState({ kind: 'ready', detail: d.data, earlier: m.data.next_cursor });
      if (d.data.unread_count > 0) void markRead(m.data.data);
    });
    return () => {
      live = false;
    };
  }, [id, tick, markRead]);

  const ready = state.kind === 'ready';
  useEffect(() => {
    if (!ready) return;
    const poll = async () => {
      if (document.visibilityState !== 'visible' || !since.current) return;
      const r = await memberFetch(
        `/conversations/${id}/messages?since=${encodeURIComponent(since.current)}`,
        MessageList,
      );
      if (!r.ok) return;
      since.current = r.data.server_time;
      if (r.data.data.length === 0) return;
      setMessages((have) => merge(have, r.data.data));
      void markRead(r.data.data);
    };
    const timer = window.setInterval(() => void poll(), POLL_MS);
    return () => window.clearInterval(timer);
  }, [ready, id, markRead]);

  const newest = messages.at(-1)?.id;
  useEffect(() => {
    end.current?.scrollIntoView?.({ block: 'nearest' });
  }, [newest]);

  const earlier = async (cursor: string) => {
    const r = await memberFetch(
      `/conversations/${id}/messages?limit=50&cursor=${encodeURIComponent(cursor)}`,
      MessageList,
    );
    if (!r.ok) return;
    setMessages((have) => merge(have, r.data.data));
    setState((was) => (was.kind === 'ready' ? { ...was, earlier: r.data.next_cursor } : was));
  };

  const back = (
    <button type="button" className={styles.back} onClick={onBack}>
      Back to messages
    </button>
  );
  if (state.kind === 'loading') return <RowSkeleton label="Loading the conversation" />;
  if (state.kind === 'denied')
    return (
      <div className={styles.thread}>
        <DeniedPanel back={back} title="You cannot open this conversation">
          Only the people in a conversation can read it.
        </DeniedPanel>
      </div>
    );
  if (state.kind === 'failed')
    return (
      <div className={styles.thread}>
        {back}
        <ErrorPanel onRetry={() => setTick((n) => n + 1)} />
      </div>
    );
  const { detail } = state;
  return (
    <section className={styles.thread} aria-labelledby="thread-title">
      {back}
      <header className={styles.threadHead}>
        <h2 id="thread-title" className="t-title-2">
          {nameOf(detail)}
        </h2>
        {detail.project_name ? <p className={styles.muted}>{detail.project_name}</p> : null}
      </header>
      {state.earlier ? (
        <button
          type="button"
          className={buttonClass('tertiary')}
          onClick={() => void earlier(state.earlier!)}
        >
          Show earlier messages
        </button>
      ) : null}
      <ol className={styles.messages} aria-live="polite" aria-relevant="additions">
        {messages.map((m) => (
          <MessageRow key={m.id} message={m} name={nameOf(detail)} />
        ))}
      </ol>
      <div ref={end} />
      {detail.can_send ? (
        <Reply
          conversationId={id}
          onSent={(m) => {
            setMessages((have) => merge(have, [m]));
            changed.current();
          }}
        />
      ) : (
        <p className={styles.note} role="status">
          {detail.read_only_reason === 'declined'
            ? 'This enquiry was declined, so no more messages can be sent.'
            : detail.read_only_reason === 'account_suspended'
              ? 'Your account is read only at the moment.'
              : 'Messages cannot be sent in this conversation.'}
        </p>
      )}
    </section>
  );
}

function MessageRow({ message: m, name }: { message: Message; name: string }) {
  if (m.sender === 'system' || m.system_event)
    return (
      <li className={styles.system}>
        {m.system_event ? SYSTEM_WORDS[m.system_event.type] : (m.body ?? '')}
      </li>
    );
  const mine = m.sender === 'me';
  const link = m.call_link && /^https:\/\//.test(m.call_link.url) ? m.call_link : null;
  return (
    <li className={mine ? styles.mine : styles.theirs}>
      <span className={styles.who}>{mine ? 'You' : name}</span>
      {m.hidden ? (
        <span className={styles.muted}>This message is hidden.</span>
      ) : link ? (
        <a href={link.url} target="_blank" rel="noopener noreferrer">
          Join the call on {link.host_label}
        </a>
      ) : (
        <span className={styles.body}>{SHARED_WORDS[m.kind] ?? m.body}</span>
      )}
      <span className={styles.meta}>
        {when(m.created_at)}
        {mine ? ' · Sent' : ''}
      </span>
    </li>
  );
}

/** Text replies. Enter sends, Shift and Enter adds a line; unsent words are kept (FR-9). */
function Reply({
  conversationId,
  onSent,
}: {
  conversationId: string;
  onSent: (m: Message) => void;
}) {
  const [draft, setDraft] = useState(() => readDraft(conversationId));
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const online = useOnline();
  const body = draft?.body ?? '';

  const type = (text: string) => {
    const next = text ? { body: text, id: crypto.randomUUID() } : null;
    setDraft(next);
    writeDraft(conversationId, next);
  };

  const send = async () => {
    if (!draft || !draft.body.trim() || sending || !online) return;
    setSending(true);
    setFailed(null);
    const r = await memberFetch(`/conversations/${conversationId}/messages`, Message, {
      method: 'POST',
      body: { body: draft.body.trim(), client_msg_id: draft.id },
    });
    setSending(false);
    if (!r.ok)
      return setFailed(
        r.status === 401
          ? 'You are signed out. Sign in again; your words are kept here.'
          : 'Not sent. Your words are kept here. Try again.',
      );
    setDraft(null);
    writeDraft(conversationId, null);
    onSent(r.data);
  };

  return (
    <form
      className={styles.reply}
      onSubmit={(e) => {
        e.preventDefault();
        void send();
      }}
    >
      <label htmlFor="reply" className="visually-hidden">
        Your reply
      </label>
      <textarea
        id="reply"
        rows={2}
        maxLength={4000}
        placeholder="Write a reply"
        value={body}
        readOnly={sending}
        onChange={(e) => type(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            void send();
          }
        }}
      />
      <button
        type="submit"
        className={buttonClass('primary')}
        disabled={!online || sending || !body.trim()}
      >
        {sending ? 'Sending' : 'Send'}
      </button>
      {failed ? (
        <p role="alert" className={styles.note}>
          {failed}
        </p>
      ) : null}
      {!online ? <p className={styles.note}>You are offline, so sending is paused.</p> : null}
      <p className={styles.hint}>Attachments and voice notes are in the Tatva app.</p>
    </form>
  );
}

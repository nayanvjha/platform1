'use client';

import { NotificationList, SENT_DESIGN_COPY, redesignFromPersonPath } from '@tatva/contracts';
import { buttonClass } from '@tatva/ui-web';
import { EmptyState } from '@tatva/ui-web/states/EmptyState';
import { ErrorPanel } from '@tatva/ui-web/states/ErrorPanel';
import { useOnline } from '@tatva/ui-web/ui/useOnline';
import { useEffect, useState } from 'react';
import { memberFetch } from '@/lib/member-api';
import { signInFor } from '@/lib/member-shell';
import styles from './inbox.module.css';

type State = { kind: 'loading' } | { kind: 'ready'; list: NotificationList } | { kind: 'failed' };

/** AI-12 FR-5: a design sent to the member has a page here, at the same path as on the phone. */
const SENT_TO_ME = redesignFromPersonPath('');

const when = (iso: string) =>
  new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

/**
 * G-03 task 7 and UX-08: the Inbox's Updates, newest first. A notice whose deep link is a phone
 * screen only shows its words. Unread is a dot, bold words and "New", never colour alone.
 */
export function NotificationsList() {
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [tick, setTick] = useState(0);
  const [markFailed, setMarkFailed] = useState(false);
  const online = useOnline();
  useEffect(() => {
    let live = true;
    void memberFetch('/notifications?limit=50', NotificationList).then((r) => {
      if (!live) return;
      if (r.ok) return setState({ kind: 'ready', list: r.data });
      if (r.status === 401) return window.location.assign(signInFor('/inbox?segment=updates'));
      setState({ kind: 'failed' });
    });
    return () => {
      live = false;
    };
  }, [tick]);

  const markAll = async () => {
    const r = await memberFetch('/notifications/read', null, {
      method: 'POST',
      body: { all: true },
    });
    setMarkFailed(!r.ok);
    if (r.ok) setTick((n) => n + 1);
  };

  if (state.kind === 'loading') return <RowSkeleton label="Loading updates" />;
  if (state.kind === 'failed') return <ErrorPanel onRetry={() => setTick((n) => n + 1)} />;
  const items = state.list.data;
  if (items.length === 0)
    return (
      <EmptyState icon="notifications" title="Nothing new">
        Messages, reviews and updates on your projects will show here.
      </EmptyState>
    );
  return (
    <div className={styles.updates}>
      {items.some((n) => !n.read_at) ? (
        <button
          type="button"
          className={buttonClass('tertiary')}
          disabled={!online}
          onClick={() => void markAll()}
        >
          Mark all as read
        </button>
      ) : null}
      {markFailed ? (
        <p role="alert" className={styles.muted}>
          Could not mark them as read. Try again.
        </p>
      ) : null}
      <ul className={styles.rows}>
        {items.map((n) => (
          <li key={n.id} className={`${styles.update} ${n.read_at ? '' : styles.unread}`}>
            <span className={styles.line}>
              {n.read_at ? null : <span className={styles.dot} aria-hidden="true" />}
              <span className={styles.name}>{n.title}</span>
              {n.read_at ? null : <span className={styles.new}>New</span>}
              <span className={styles.time}>{when(n.created_at)}</span>
            </span>
            {n.body ? <span className={styles.muted}>{n.body}</span> : null}
            {!n.stale && n.deep_link?.startsWith(SENT_TO_ME) ? (
              <a href={n.deep_link}>{SENT_DESIGN_COPY.open}</a>
            ) : null}
            {n.stale ? <span className={styles.muted}>This is no longer available.</span> : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Rows while a list is read; the words are for screen readers. */
export function RowSkeleton({ label }: { label: string }) {
  return (
    <div role="status" className={styles.skeleton}>
      <span className="visually-hidden">{label}</span>
      {[0, 1, 2].map((i) => (
        <span key={i} className={styles.bone} aria-hidden="true" />
      ))}
    </div>
  );
}

'use client';

import { CreditBalance, NotificationPreferences, type PreferenceGroup } from '@tatva/contracts';
import { buttonClass } from '@tatva/ui-web';
import { useOnline } from '@tatva/ui-web/ui/useOnline';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { memberFetch } from '@/lib/member-api';
import { RowSkeleton } from './NotificationsList';
import styles from './account.module.css';

const PREFS = '/me/notification-preferences?channels=email,sms';
const GROUPS: Record<PreferenceGroup['group'], string> = {
  messages: 'Messages',
  security: 'Sign-in and security',
  account: 'Account status',
  verification: 'Verification',
  safety: 'Safety',
};

function Failed({ title, onRetry }: { title: string; onRetry: () => void }) {
  return (
    <>
      <p role="alert">{title}</p>
      <button type="button" className={buttonClass('secondary')} onClick={onRetry}>
        Try again
      </button>
    </>
  );
}

/** One read with Retry; `set` takes the answer of a write. */
function useRead<T>(path: string, schema: Parameters<typeof memberFetch<T>>[1]) {
  const [state, setState] = useState<{ data: T | null; failed: boolean }>({
    data: null,
    failed: false,
  });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    void memberFetch(path, schema).then((r) => {
      if (live) setState(r.ok ? { data: r.data, failed: false } : { data: null, failed: true });
    });
    return () => {
      live = false;
    };
  }, [path, schema, tick]);
  return {
    ...state,
    retry: () => setTick((t) => t + 1),
    set: (data: T) => setState({ data, failed: false }),
  };
}

/**
 * UX-08 FR-5: the same choices the app has. Locked notices are listed without a switch; email and
 * text rows appear only when the server has them. Adding an email stays in the app.
 */
export function NotificationChoices({ professional }: { professional: boolean }) {
  const { data, failed, retry, set } = useRead(PREFS, NotificationPreferences);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState('');
  const online = useOnline();

  if (failed) return <Failed title="We couldn't load your notification choices." onRetry={retry} />;
  if (!data) return <RowSkeleton label="Loading your notification choices" />;

  const change = async (g: PreferenceGroup, enabled: boolean) => {
    setBusy(true);
    setSaid('');
    const r = await memberFetch(PREFS, NotificationPreferences, {
      method: 'PUT',
      body: {
        groups: [
          { group: g.group, ...(g.channel === 'push' ? {} : { channel: g.channel }), enabled },
        ],
      },
    });
    setBusy(false);
    if (r.ok) set(r.data);
    setSaid(r.ok ? 'Saved' : "We couldn't save that change. Try again.");
  };
  const row = (g: PreferenceGroup, label: string) => (
    <li key={`${g.channel}-${g.group}`}>
      <label className={styles.choice}>
        <span>{label}</span>
        <input
          type="checkbox"
          checked={g.enabled}
          disabled={busy || !online || g.locked}
          onChange={(e) => void change(g, e.target.checked)}
        />
      </label>
    </li>
  );
  const open = (channel: PreferenceGroup['channel']) =>
    data.groups.filter((g) => g.channel === channel && !g.locked);
  const locked = data.groups.filter((g) => g.channel === 'push' && g.locked);
  return (
    <>
      <ul className={styles.rows}>
        {open('push').map((g) =>
          row(
            g,
            g.group === 'messages'
              ? `${professional ? 'Enquiries and messages' : 'Messages and enquiries'}, on your phone`
              : `${GROUPS[g.group]}, on your phone`,
          ),
        )}
        {data.email?.status === 'verified'
          ? open('email').map((g) => row(g, `Email for ${GROUPS[g.group]}`))
          : null}
        {data.sms ? open('sms').map((g) => row(g, `Text messages for ${GROUPS[g.group]}`)) : null}
      </ul>
      {locked.length > 0 ? (
        <p className={styles.muted}>
          Always on: {locked.map((g) => GROUPS[g.group].toLowerCase()).join(', ')}.
        </p>
      ) : null}
      {data.email && data.email.status !== 'verified' ? (
        <p className={styles.muted}>Add an email in the Tatva app to get notices by email.</p>
      ) : null}
      {!online ? <p className={styles.muted}>Connect to make changes.</p> : null}
      <p role="status" className={said ? styles.muted : 'visually-hidden'}>
        {said}
      </p>
    </>
  );
}

/** UX-08 FR-5: what the member has left for Tatva AI, from the same balance the app shows. */
export function TatvaAiUsage() {
  const { data, failed, retry } = useRead('/me/credits', CreditBalance);
  if (failed) return <Failed title="We couldn't load your Tatva AI credits." onRetry={retry} />;
  if (!data) return <RowSkeleton label="Loading your Tatva AI credits" />;
  if (!data.enabled) return <p>Usage appears here once Tatva AI is on.</p>;
  return (
    <>
      <p>
        {data.available} {data.available === 1 ? 'credit' : 'credits'} ready to use.
        {data.held > 0 ? ` ${data.held} held by runs still going.` : ''}
      </p>
      <p>
        <Link href="/account/credits">Credit history</Link>
      </p>
    </>
  );
}

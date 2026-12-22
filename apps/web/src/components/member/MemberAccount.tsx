'use client';

import { ACCESSIBILITY_COPY, type Me, type MemberSession } from '@tatva/contracts';
import { buttonClass } from '@tatva/ui-web';
import { ErrorPanel } from '@tatva/ui-web/states/ErrorPanel';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import {
  listSessions,
  readMember,
  revokeSession,
  signOut,
  signOutEverywhere,
} from '@/components/plan-studio/account/member-client';
import { ACCOUNT_COPY } from '@/components/plan-studio/account/AccountPages';
import { clearAllOutboxes, outboxKeys } from '@/components/plan-studio/account/outbox';
import { signInFor } from '@/lib/member-shell';
import { clearDrafts } from '@/lib/reply-draft';
import { RowSkeleton } from './NotificationsList';
import styles from './account.module.css';

const SECTIONS = [
  ['profile', 'Profile'],
  ['language', 'Language'],
  ['notifications', 'Notifications'],
  ['tatva-ai', 'Tatva AI'],
  ['privacy', 'Privacy'],
  ['help', 'Help'],
] as const;

const date = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
    : 'Not yet';

/**
 * UX-08 FR-5: the account, one heading and anchor per section. What the web session cannot change
 * (notification choices, download, deletion) says where it is done instead of showing a dead
 * control.
 */
export function MemberAccount({
  accessibility = false,
  privacyHref = null,
}: {
  accessibility?: boolean;
  privacyHref?: string | null;
}) {
  const [me, setMe] = useState<Me | null>(null);
  const [failed, setFailed] = useState(false);
  const [sessions, setSessions] = useState<MemberSession[] | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  const loadSessions = useCallback(
    () =>
      listSessions().then((r) => {
        if (r.ok) setSessions(r.data.items);
        else setError(ACCOUNT_COPY.failed);
      }),
    [],
  );
  useEffect(() => {
    void readMember().then((m) => {
      if (m.kind === 'signed_out') return window.location.assign(signInFor('/account'));
      if (m.kind !== 'signed_in') return setFailed(true);
      setFailed(false);
      setMe(m.me);
      void loadSessions();
    });
  }, [loadSessions, tick]);

  const done = () => {
    clearDrafts();
    clearAllOutboxes();
    window.location.assign('/');
  };

  if (failed) return <ErrorPanel onRetry={() => setTick((n) => n + 1)} />;
  if (!me) return <RowSkeleton label="Loading your account" />;
  return (
    <div className={styles.page} data-testid="account-page">
      <h1 className="t-title-1">Account</h1>
      <div className={styles.columns}>
        <nav aria-label="Account sections" className={styles.anchors}>
          <ul>
            {SECTIONS.map(([id, label]) => (
              <li key={id}>
                <a href={`#${id}`}>{label}</a>
              </li>
            ))}
          </ul>
        </nav>
        <div className={styles.sections}>
          <section aria-labelledby="profile">
            <h2 id="profile" className="t-title-3">
              Profile
            </h2>
            {me.name ? <p>{me.name}</p> : null}
            <p className={styles.muted}>{ACCOUNT_COPY.phone(me.phone_last2)}</p>
            <p>
              <Link href="/projects">{ACCOUNT_COPY.projects}</Link>
            </p>
            <h3 className={styles.subhead}>{ACCOUNT_COPY.sessions}</h3>
            {outboxKeys().length > 0 ? <p>{ACCOUNT_COPY.unsent}</p> : null}
            {error ? <p role="alert">{error}</p> : null}
            <ul className={styles.rows}>
              {(sessions ?? []).map((s) => (
                <li key={s.id}>
                  <span>
                    {s.device_label}
                    {s.current ? ` (${ACCOUNT_COPY.this_browser})` : ''}
                    <span className={styles.seen}>
                      {ACCOUNT_COPY.last_seen}: {date(s.last_seen_at ?? s.created_at)}
                    </span>
                  </span>
                  <button
                    type="button"
                    className={buttonClass('tertiary')}
                    onClick={() =>
                      void (s.current ? signOut() : revokeSession(s.id)).then((r) => {
                        if (!r.ok) return setError(ACCOUNT_COPY.failed);
                        if (s.current) done();
                        else void loadSessions();
                      })
                    }
                  >
                    {s.current ? ACCOUNT_COPY.sign_out : ACCOUNT_COPY.sign_out_device}
                  </button>
                </li>
              ))}
            </ul>
            {confirm ? (
              <div role="alertdialog" aria-label={ACCOUNT_COPY.everywhere}>
                <p>{ACCOUNT_COPY.everywhere_confirm}</p>
                <div className={styles.actions}>
                  <button
                    type="button"
                    className={buttonClass('primary')}
                    onClick={() =>
                      void signOutEverywhere().then((r) =>
                        r.ok ? done() : setError(ACCOUNT_COPY.failed),
                      )
                    }
                  >
                    {ACCOUNT_COPY.yes}
                  </button>
                  <button
                    type="button"
                    className={buttonClass('tertiary')}
                    onClick={() => setConfirm(false)}
                  >
                    {ACCOUNT_COPY.cancel}
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                className={buttonClass('secondary')}
                onClick={() => setConfirm(true)}
              >
                {ACCOUNT_COPY.everywhere}
              </button>
            )}
          </section>
          <section aria-labelledby="language">
            <h2 id="language" className="t-title-3">
              Language
            </h2>
            <p>English (India). The website has no other language yet.</p>
          </section>
          <section aria-labelledby="notifications">
            <h2 id="notifications" className="t-title-3">
              Notifications
            </h2>
            <p>Choose what Tatva tells you about in the Tatva app.</p>
            <p>
              <Link href="/inbox?segment=updates">See your updates</Link>
            </p>
          </section>
          <section aria-labelledby="tatva-ai">
            <h2 id="tatva-ai" className="t-title-3">
              Tatva AI
            </h2>
            <p>Usage appears here once Tatva AI is on.</p>
            <p>
              <Link href="/account/credits">Credits</Link>
            </p>
          </section>
          <section aria-labelledby="privacy">
            <h2 id="privacy" className="t-title-3">
              Privacy
            </h2>
            <p>Download your data or delete your account in the Tatva app.</p>
            {privacyHref ? (
              <p>
                <a href={privacyHref}>Privacy notice</a>
              </p>
            ) : null}
          </section>
          <section aria-labelledby="help">
            <h2 id="help" className="t-title-3">
              Help
            </h2>
            <p>
              <Link href="/help">Help and support</Link>
            </p>
            {accessibility ? (
              <p>
                <Link href="/account/accessibility">{ACCESSIBILITY_COPY.title}</Link>
              </p>
            ) : null}
          </section>
        </div>
      </div>
    </div>
  );
}

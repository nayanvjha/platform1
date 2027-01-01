'use client';

import { ACCESSIBILITY_COPY, type GoogleSignInOutcome, type MemberSession } from '@tatva/contracts';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import styles from '../studio.module.css';
import { clearAllOutboxes, outboxKeys } from './outbox';
import {
  listSessions,
  readMember,
  revokeSession,
  signOut,
  signOutEverywhere,
  type MemberState,
} from './member-client';
import { SignInForm, SIGN_IN_COPY } from './SignInForm';

export const ACCOUNT_COPY = {
  title: 'Your account',
  phone: (last2: string | null) =>
    last2 ? `Signed in with the number ending ${last2}` : 'Signed in with Google',
  sessions: 'Where you are signed in',
  this_browser: 'This browser',
  sign_out: 'Sign out',
  sign_out_device: 'Sign out of this device',
  everywhere: 'Sign out everywhere',
  everywhere_confirm:
    'Sign out of every browser and the Tatva app? You will need a new code to sign in again.',
  yes: 'Sign out everywhere',
  cancel: 'Cancel',
  unsent:
    'Some changes in this browser are not saved to your account yet. If you sign out, they stay in this browser as designs you can open, but they are not sent to your account.',
  signed_out: 'You are signed out.',
  sign_in: 'Sign in',
  projects: 'Your home projects',
  studio: 'Back to Plan Studio',
  loading: 'Loading',
  failed: 'We could not reach Tatva. Check your connection and try again.',
  last_seen: 'Last used',
} as const;

const date = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
    : 'Not yet';

/** DS-008 task 12: the sign-in screen; after sign-in, back to `next` (always under /studio/plan). */
export function SignInPage({
  next,
  title = SIGN_IN_COPY.title,
  back = { href: '/studio/plan', label: 'Continue on this device' },
  welcome,
  google,
}: {
  next: string;
  /** What Google answered, when it just sent the person back here. */
  google?: GoogleSignInOutcome;
  title?: string;
  /** G-04: web onboarding (`/welcome`); a member who has not finished it goes there first, then on to `next`. */
  welcome?: string;
  /** EC-018: the general `/sign-in` page goes back to the page that sent the person. */
  back?: { href: string; label: string };
}) {
  const router = useRouter();
  return (
    <div className={styles.accountPage}>
      <h1 className={styles.display}>{title}</h1>
      <SignInForm
        google={{ next, outcome: google }}
        onSignedIn={(me) =>
          router.push(
            // Nothing else opens to a member who is leaving, and the welcome is not for them.
            next.startsWith('/account/delete')
              ? next
              : me.status === 'deletion_pending'
                ? '/account/delete'
                : welcome && (!me.onboarding.name_done || !me.onboarding.role_done)
                  ? next === '/'
                    ? welcome
                    : `${welcome}?next=${encodeURIComponent(next)}`
                  : next,
          )
        }
      />
      <a href={back.href}>{back.label}</a>
    </div>
  );
}

/** DS-008 task 14: masked phone, sessions with "This browser" marked, and sign-out. */
export function AccountPage({
  accessibility = false,
  portfolioImport = false,
  portfolioRequests = false,
}: {
  /** SMC-29: the Accessibility row, while `smc_accessibility_settings` is on. */
  accessibility?: boolean;
  /** HZ-04: "Import a finished job", while `mvx_portfolio_import` is on. */
  portfolioImport?: boolean;
  /** HZ-04: "Portfolio requests", while `portfolio_consent` is on. */
  portfolioRequests?: boolean;
} = {}) {
  const router = useRouter();
  const [member, setMember] = useState<MemberState>({ kind: 'loading' });
  const [sessions, setSessions] = useState<MemberSession[] | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
      setMember(m);
      if (m.kind === 'signed_in') void loadSessions();
    });
  }, [loadSessions]);

  const done = () => {
    clearAllOutboxes();
    router.push('/studio/plan');
  };
  const unsent = outboxKeys().length > 0;

  if (member.kind === 'loading')
    return (
      <div className={styles.accountPage}>
        <p className={styles.muted}>{ACCOUNT_COPY.loading}</p>
      </div>
    );
  if (member.kind !== 'signed_in')
    return (
      <div className={styles.accountPage}>
        <h1 className={styles.display}>{ACCOUNT_COPY.title}</h1>
        <p>{ACCOUNT_COPY.signed_out}</p>
        <a href="/sign-in?next=/studio/plan/account">{ACCOUNT_COPY.sign_in}</a>
      </div>
    );

  return (
    <div className={styles.accountPage} data-testid="account-page">
      <h1 className={styles.display}>{ACCOUNT_COPY.title}</h1>
      <p>{ACCOUNT_COPY.phone(member.me.phone_last2)}</p>
      <p>
        <a href="/studio/plan/projects">{ACCOUNT_COPY.projects}</a> ·{' '}
        <a href="/account/credits">Credits</a> ·{' '}
        {portfolioImport ? (
          <>
            <a href="/account/portfolio-import">Import a finished job</a> ·{' '}
          </>
        ) : null}
        {portfolioRequests ? (
          <>
            <a href="/account/portfolio-requests">Portfolio requests</a> ·{' '}
          </>
        ) : null}
        {accessibility ? (
          <>
            <a href="/account/accessibility">{ACCESSIBILITY_COPY.title}</a> ·{' '}
          </>
        ) : null}
        <a href="/studio/plan">{ACCOUNT_COPY.studio}</a>
      </p>
      {unsent ? <p className={styles.notice}>{ACCOUNT_COPY.unsent}</p> : null}
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
      <h2 className={styles.cardTitle}>{ACCOUNT_COPY.sessions}</h2>
      <ul className={styles.projectCards}>
        {(sessions ?? []).map((s) => (
          <li key={s.id} className={styles.projectCard}>
            <span>
              {s.device_label}
              {s.current ? ` (${ACCOUNT_COPY.this_browser})` : ''}
            </span>
            <span className={styles.muted}>
              {ACCOUNT_COPY.last_seen}: {date(s.last_seen_at ?? s.created_at)}
            </span>
            <button
              type="button"
              className={styles.btn}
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
        <div className={styles.column} role="alertdialog" aria-label={ACCOUNT_COPY.everywhere}>
          <p>{ACCOUNT_COPY.everywhere_confirm}</p>
          <div className={styles.row}>
            <button
              type="button"
              className={`${styles.btn} ${styles.btnPrimary}`}
              onClick={() =>
                void signOutEverywhere().then((r) =>
                  r.ok ? done() : setError(ACCOUNT_COPY.failed),
                )
              }
            >
              {ACCOUNT_COPY.yes}
            </button>
            <button type="button" className={styles.btnGhost} onClick={() => setConfirm(false)}>
              {ACCOUNT_COPY.cancel}
            </button>
          </div>
        </div>
      ) : (
        <button type="button" className={styles.btn} onClick={() => setConfirm(true)}>
          {ACCOUNT_COPY.everywhere}
        </button>
      )}
    </div>
  );
}

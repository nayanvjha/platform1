'use client';

import { ACCESSIBILITY_COPY, AI_USAGE_COPY, type Me, type MemberSession } from '@tatva/contracts';
import { DECISIONS } from '@tatva/core';
import { Icon } from '@tatva/icons/web';
import { buttonClass } from '@tatva/ui-web';
import { Button } from '@tatva/ui-web/ui/Button';
import { ErrorPanel } from '@tatva/ui-web/states/ErrorPanel';
import Link from 'next/link';
import { useCallback, useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import {
  listSessions,
  readMember,
  revokeSession,
  signOut,
  signOutEverywhere,
} from '@/components/plan-studio/account/member-client';
import { ACCOUNT_COPY } from '@/components/plan-studio/account/AccountPages';
import { clearAllOutboxes, outboxKeys } from '@/components/plan-studio/account/outbox';
import { USAGE_PATH } from '@/components/ai-workspace/paths';
import { WELCOME_COPY } from '@/content/site/welcome';
import { signInFor } from '@/lib/member-shell';
import { PRO_REGISTER_PATH, switchRole } from '@/lib/pro-registration';
import { clearDrafts } from '@/lib/reply-draft';
import { NotificationChoices, TatvaAiConsent, TatvaAiUsage } from './AccountSettings';
import { RowSkeleton } from './NotificationsList';
import styles from './account.module.css';

/** One account, two sides: which one is in use, and the other one press away (the phone's words). */
function RoleSwitch({ pro }: { pro: boolean }) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const go = async () => {
    setBusy(true);
    setFailed(false);
    // A full load, so the menu and Home are drawn again for the other side.
    if (await switchRole(pro ? 'homeowner' : 'professional'))
      return window.location.assign('/home');
    setBusy(false);
    setFailed(true);
  };
  return (
    <div data-testid="role-switch">
      <p>{pro ? 'Viewing as Professional' : 'Viewing as Homeowner'}</p>
      {failed ? (
        <p role="alert">We couldn&apos;t switch. Check your connection and try again.</p>
      ) : null}
      <Button variant="secondary" loading={busy} onClick={() => void go()}>
        {pro ? 'Switch to homeowner' : 'Switch to professional'}
      </Button>
    </div>
  );
}

const SECTIONS = [
  ['profile', 'Profile'],
  ['language', 'Language'],
  ['notifications', 'Notifications'],
  ['tatva-ai', 'Tatva AI'],
  ['privacy', 'Privacy'],
  ['help', 'Help'],
] as const;

const SMALL = '(max-width: 767px)';

function onHash(changed: () => void) {
  window.addEventListener('hashchange', changed);
  return () => window.removeEventListener('hashchange', changed);
}

/** The section named in the address, else the first: what the side list marks. */
function useCurrentSection() {
  const hash = useSyncExternalStore(
    onHash,
    () => window.location.hash.slice(1),
    () => '',
  );
  return SECTIONS.some(([id]) => id === hash) ? hash : SECTIONS[0][0];
}

function useSmallScreen() {
  return useSyncExternalStore(
    (changed) => {
      const q = window.matchMedia?.(SMALL);
      q?.addEventListener('change', changed);
      return () => q?.removeEventListener('change', changed);
    },
    () => window.matchMedia?.(SMALL).matches ?? false,
    () => false,
  );
}

/** A section head that opens and closes on a small screen, and is a plain heading otherwise. */
function Section({
  id,
  label,
  small,
  open,
  onToggle,
  children,
}: {
  id: string;
  label: string;
  small: boolean;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={id}>
      <h2 id={id} className="t-title-2">
        {small ? (
          <button
            type="button"
            className={styles.toggle}
            aria-expanded={open}
            aria-controls={`${id}-body`}
            onClick={onToggle}
          >
            {label}
            <Icon name={open ? 'chevron-up' : 'chevron-down'} size={20} />
          </button>
        ) : (
          label
        )}
      </h2>
      <div id={`${id}-body`} className={styles.content} hidden={small && !open}>
        {children}
      </div>
    </section>
  );
}

const date = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
    : 'Not yet';

/**
 * UX-08 FR-5: the account, one heading and anchor per section; below 768 px an accordion. What the
 * web session cannot do says where it is done instead of showing a dead control. A member who signs in
 * with Google has no phone app, so their deletion is here.
 */
export function MemberAccount({
  accessibility = false,
  privacyHref = null,
  portfolioImport = false,
  portfolioRequests = false,
  decisions = false,
  proRegistration = false,
  interests = false,
  taste = false,
  aiRuns = false,
  jobs = false,
}: {
  accessibility?: boolean;
  privacyHref?: string | null;
  /** HZ-04: "Import a finished job", while `mvx_portfolio_import` is on. */
  portfolioImport?: boolean;
  /** HZ-04: "Portfolio requests", while `portfolio_consent` is on. */
  portfolioRequests?: boolean;
  /** PT-10 part 3: "Decisions about your content", while `mvx_moderation_appeals` or `mvx_rights_notice` is on. */
  decisions?: boolean;
  /** HZ-01 FR-6: professional registration on the website, while `mvx_pro_registration_web` is on. */
  proRegistration?: boolean;
  /** UX-05 FR-8: "Change my interests and goals", for a homeowner while `mvx_onboarding_intent` is on. */
  interests?: boolean;
  /** PT-01 FR-4: "Your taste", while `mvx_taste_onboarding` is on. */
  taste?: boolean;
  /** AI-10: what each run used, while `mvx_ai_allowance` is on. */
  aiRuns?: boolean;
  /** UX-07 FR-8: a professional's "All jobs", while `quotation_studio` is on. */
  jobs?: boolean;
}) {
  const [me, setMe] = useState<Me | null>(null);
  const [failed, setFailed] = useState(false);
  const [sessions, setSessions] = useState<MemberSession[] | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const small = useSmallScreen();
  const current = useCurrentSection();
  const [opened, setOpened] = useState<string[]>(() => [
    (typeof window !== 'undefined' && window.location.hash.slice(1)) || 'profile',
  ]);
  const section = (id: string) => ({
    id,
    label: SECTIONS.find(([s]) => s === id)![1],
    small,
    open: opened.includes(id),
    onToggle: () => setOpened((o) => (o.includes(id) ? o.filter((x) => x !== id) : [...o, id])),
  });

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
        <nav aria-label="Account sections" className={styles.anchors} hidden={small}>
          <ul>
            {SECTIONS.map(([id, label]) => (
              <li key={id}>
                <a href={`#${id}`} aria-current={id === current ? 'true' : undefined}>
                  {label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <div className={styles.sections}>
          <Section {...section('profile')}>
            {me.name ? <p>{me.name}</p> : null}
            <p className={styles.muted}>{ACCOUNT_COPY.phone(me.phone_last2)}</p>
            <p>
              <Link href="/projects">{ACCOUNT_COPY.projects}</Link>
            </p>
            {jobs && me.active_role === 'professional' ? (
              <p>
                <Link href="/account/jobs">All jobs</Link>
              </p>
            ) : null}
            {me.roles.length > 1 ? <RoleSwitch pro={me.active_role === 'professional'} /> : null}
            {interests && me.roles.includes('homeowner') ? (
              <p>
                <Link href="/account/interests">{WELCOME_COPY.intent.changeRow}</Link>
              </p>
            ) : null}
            {taste ? (
              <p>
                <Link href="/account/taste">Your taste</Link>
              </p>
            ) : null}
            {proRegistration && !me.roles.includes('professional') ? (
              <p>
                <Link href={PRO_REGISTER_PATH}>Work with Tatva as a professional</Link>
              </p>
            ) : null}
            {portfolioImport && me.roles.includes('professional') ? (
              <p>
                <Link href="/account/portfolio-import">Import a finished job</Link>
              </p>
            ) : null}
            {portfolioRequests ? (
              <p>
                <Link href="/account/portfolio-requests">Portfolio requests</Link>
              </p>
            ) : null}
            <h3 className={`t-title-2 ${styles.subhead}`}>{ACCOUNT_COPY.sessions}</h3>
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
          </Section>
          <Section {...section('language')}>
            <p>English (India). The website has no other language yet.</p>
          </Section>
          <Section {...section('notifications')}>
            <NotificationChoices professional={me.active_role === 'professional'} />
            <p>
              <Link href="/inbox?segment=updates">See your updates</Link>
            </p>
          </Section>
          <Section {...section('tatva-ai')}>
            <TatvaAiUsage />
            {aiRuns ? (
              <p>
                <Link href={USAGE_PATH}>{AI_USAGE_COPY.title}</Link>
              </p>
            ) : null}
            <TatvaAiConsent />
          </Section>
          <Section {...section('privacy')}>
            {decisions ? (
              <p>
                <Link href="/account/decisions">{DECISIONS.row}</Link>
              </p>
            ) : null}
            {me.phone_last2 ? (
              <p>
                For a copy of your data, ask Tatva support. Delete your account in the Tatva app.
              </p>
            ) : (
              <>
                <p>For a copy of your data, ask Tatva support.</p>
                <p>
                  <Link href="/account/delete">Delete account</Link>
                </p>
              </>
            )}
            {privacyHref ? (
              <p>
                <a href={privacyHref}>Privacy notice</a>
              </p>
            ) : null}
          </Section>
          <Section {...section('help')}>
            <p>
              <Link href="/help">Help and support</Link>
            </p>
            {accessibility ? (
              <p>
                <Link href="/account/accessibility">{ACCESSIBILITY_COPY.title}</Link>
              </p>
            ) : null}
          </Section>
        </div>
      </div>
    </div>
  );
}

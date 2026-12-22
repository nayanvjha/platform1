'use client';

import {
  ProfessionalPreview,
  ProfileCompleteness,
  type ProfileMinimumCode,
} from '@tatva/contracts';
import { Button } from '@tatva/ui-web/ui/Button';
import { Banner } from '@tatva/ui-web/ui/Status';
import { Skeleton } from '@tatva/ui-web/ui/Skeleton';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { DirectoryCard } from '@/components/public/DirectoryCard';
import { signInHref } from '@/components/sharing/return-path';
import { memberFetch } from '@/lib/member-api';
import { PRO_REGISTER_PATH } from '@/lib/pro-registration';
import styles from './pro-checklist.module.css';

export const CHECKLIST_PATH = '/professionals/checklist';

/** The seven published items in order, with the words shown once an item is done. */
export const ITEMS: { code: ProfileMinimumCode; done: string }[] = [
  { code: 'headline', done: 'Headline' },
  { code: 'bio', done: 'About you' },
  { code: 'service_area', done: 'Areas you work in' },
  { code: 'budget_band', done: 'Budgets you take on' },
  { code: 'language', done: 'Languages you work in' },
  { code: 'cover', done: 'Logo or cover picture' },
  { code: 'project_photos', done: 'A published project with photos' },
];

/**
 * Where each fix lives on the web. Areas and preferences open the web registration steps; the
 * headline, about, picture and portfolio are edited in the Tatva app for now.
 */
export function fixFor(jumpTo: string): { href: string; label: string } | null {
  if (jumpTo === 'registration.areas')
    return { href: `${PRO_REGISTER_PATH}?step=areas`, label: 'Add' };
  if (jumpTo === 'registration.preferences')
    return { href: `${PRO_REGISTER_PATH}?step=work`, label: 'Add' };
  return null;
}

type Load =
  | { kind: 'loading' }
  | { kind: 'signed_out' }
  | { kind: 'failed'; offline: boolean }
  | { kind: 'ready'; c: ProfileCompleteness; p: ProfessionalPreview | null };

/**
 * HZ-02 SCR-61 and SCR-51 on the web: the status in words ("Hidden from clients, 2 things
 * missing", "Waiting for Tatva verification", "Visible to clients"), the seven items each ticked or
 * with its reason and fix, the published rule, and the preview: the profile exactly as the public
 * route builds it under "Only you can see this preview". Never shows the phone number or documents.
 */
export function ProChecklist() {
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [preview, setPreview] = useState(false);

  const read = useCallback(async () => {
    const [c, p] = await Promise.all([
      memberFetch('/professionals/me/completeness', ProfileCompleteness),
      memberFetch('/professionals/me/preview', ProfessionalPreview),
    ]);
    if (!c.ok) {
      setLoad(
        c.status === 401 ? { kind: 'signed_out' } : { kind: 'failed', offline: c.status === 0 },
      );
      return;
    }
    setLoad({ kind: 'ready', c: c.data, p: p.ok ? p.data : null });
  }, []);

  useEffect(() => {
    // One read on arrival; Retry reads again.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void read();
  }, [read]);

  if (load.kind === 'loading')
    return (
      <section className={styles.page} aria-busy="true" aria-label="Loading your checklist">
        <Skeleton lines={8} label="Loading your checklist" />
      </section>
    );
  if (load.kind === 'signed_out')
    return (
      <section className={styles.page}>
        <h1 className="t-title-1">Your profile checklist</h1>
        <p>
          <Link href={signInHref(CHECKLIST_PATH)}>Sign in</Link> to see what clients need before
          your profile is listed.
        </p>
      </section>
    );
  if (load.kind === 'failed')
    return (
      <section className={styles.page}>
        <h1 className="t-title-1">Your profile checklist</h1>
        <Banner
          tone="danger"
          title={load.offline ? 'You are offline.' : "Couldn't load your checklist."}
        />
        <Button variant="secondary" onClick={() => void read()}>
          Try again
        </Button>
      </section>
    );

  const { c, p } = load;
  const missing = new Map(c.missing.map((m) => [m.code, m]));
  const n = c.missing.length;
  const title = c.visible
    ? 'Visible to clients'
    : n === 0
      ? 'Waiting for Tatva verification'
      : `Hidden from clients, ${n} ${n === 1 ? 'thing' : 'things'} missing`;
  const message = c.visible
    ? 'Everything needed is done.'
    : n === 0
      ? 'Your profile is complete. Clients see it once Tatva verifies it.'
      : c.reason_if_hidden;

  return (
    <section className={styles.page} aria-labelledby="checklist-title">
      <div aria-live="polite">
        <h1 id="checklist-title" className="t-title-1">
          {title}
        </h1>
        {message ? <p className={styles.muted}>{message}</p> : null}
      </div>
      <ul className={styles.list} aria-label="Profile checklist">
        {ITEMS.map(({ code, done }) => {
          const item = missing.get(code);
          if (!item)
            return (
              <li key={code} className={styles.row}>
                <span className={styles.flex}>{done}</span>
                <span className={styles.done}>Done</span>
              </li>
            );
          const fix = fixFor(item.jump_to);
          return (
            <li key={code} className={styles.row}>
              <span className={styles.flex}>
                <span>{item.label}</span>
                <span className={styles.muted}>{item.reason}</span>
              </span>
              {fix ? (
                <Link href={fix.href} className={styles.fix}>
                  {fix.label}
                </Link>
              ) : (
                <span className={styles.muted}>Add it in the Tatva app</span>
              )}
            </li>
          );
        })}
      </ul>
      <p className={styles.muted}>{c.rule}</p>
      {p ? (
        <Button variant="secondary" onClick={() => setPreview((v) => !v)} aria-expanded={preview}>
          {preview ? 'Close preview' : 'Preview as client'}
        </Button>
      ) : null}
      {preview && p ? <Preview p={p} /> : null}
    </section>
  );
}

function Preview({ p }: { p: ProfessionalPreview }) {
  const pr = p.profile;
  return (
    <article className={styles.preview} aria-label="Preview as client">
      <div className={styles.banner} role="status">
        {p.banner}
      </div>
      <h3 className="t-title-3">Your card in the directory</h3>
      <DirectoryCard card={pr} />
      <h3 className="t-title-3">Your profile</h3>
      <h2 className="t-title-2">{pr.display_name}</h2>
      {pr.business_name ? <p className={styles.muted}>{pr.business_name}</p> : null}
      {pr.headline ? <p>{pr.headline}</p> : null}
      <p className={styles.muted}>
        {pr.verification.verified_at
          ? 'Verified by Tatva'
          : 'Not verified yet. Clients see your profile once Tatva verifies it.'}
      </p>
      <p>{pr.categories.map((cat) => cat.name).join(', ')}</p>
      {pr.localities.length ? <p>Works in {pr.localities.map((l) => l.name).join(', ')}</p> : null}
      {pr.bio ? (
        <>
          <h3 className="t-title-3">About</h3>
          <p>{pr.bio}</p>
        </>
      ) : null}
      <h3 className="t-title-3">Your first project</h3>
      <p className={styles.muted}>
        {pr.projects[0]
          ? `${pr.projects[0].title}, ${pr.projects[0].image_count} photos`
          : 'No published project yet. Clients choose by real work: publish one with at least 3 photos.'}
      </p>
      <p className={styles.muted}>Your phone number and documents are never shown to clients.</p>
    </article>
  );
}

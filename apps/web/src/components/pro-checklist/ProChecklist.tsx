'use client';

import {
  ProfessionalPhotoChecks,
  ProfessionalPreview,
  ProfileCompleteness,
  type ProfileMinimumCode,
} from '@tatva/contracts';
import { Button } from '@tatva/ui-web/ui/Button';
import { Banner } from '@tatva/ui-web/ui/Status';
import { Skeleton } from '@tatva/ui-web/ui/Skeleton';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { DirectoryCard } from '@/components/public/DirectoryCard';
import { signInHref } from '@/components/sharing/return-path';
import { CHECKLIST_PATH, checklistItemPath } from '@/lib/checklist-path';
import { memberFetch } from '@/lib/member-api';
import { PRO_REGISTER_PATH } from '@/lib/pro-registration';
import { PictureForm, TextForm } from './ChecklistForms';
import { FinishRegistration } from '@/components/member/FinishRegistration';
import styles from './pro-checklist.module.css';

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

export type Fix =
  | { kind: 'link'; href: string; label: string }
  | { kind: 'form'; form: 'headline' | 'bio' | 'cover' };

/**
 * Where each fix lives on the web. Areas and preferences open the web registration steps; the
 * headline, the about text and the picture are filled in here; the project opens the import of a
 * finished job while that is on. A hand-made project is added in the Tatva app (null: said in words).
 */
export function fixFor(jumpTo: string, importOn = false): Fix | null {
  switch (jumpTo) {
    case 'registration.areas':
      return { kind: 'link', href: `${PRO_REGISTER_PATH}?step=areas`, label: 'Add' };
    case 'registration.preferences':
      return { kind: 'link', href: `${PRO_REGISTER_PATH}?step=work`, label: 'Add' };
    case 'profile.headline':
      return { kind: 'form', form: 'headline' };
    case 'profile.bio':
      return { kind: 'form', form: 'bio' };
    case 'profile.cover':
      return { kind: 'form', form: 'cover' };
    case 'portfolio':
      return importOn
        ? { kind: 'link', href: '/account/portfolio-import', label: 'Import a finished job' }
        : null;
    default:
      return null;
  }
}

type Load =
  | { kind: 'loading' }
  | { kind: 'signed_out' }
  | { kind: 'failed'; offline: boolean }
  | {
      kind: 'ready';
      c: ProfileCompleteness;
      p: ProfessionalPreview | null;
      /** A picture was sent and Tatva has not finished checking it. */
      pictureWaiting: boolean;
    };

/**
 * HZ-02 SCR-61 and SCR-51 on the web: the status in words ("Hidden from clients, 2 things
 * missing", "Waiting for Tatva verification", "Visible to clients"), the seven items each ticked or
 * with its reason and fix, the published rule, and the preview: the profile exactly as the public
 * route builds it under "Only you can see this preview". Never shows the phone number or documents.
 */
export function ProChecklist({
  importOn = false,
  startAt = null,
}: {
  importOn?: boolean;
  /** The missing item a link named (`?item=`): its row takes the focus and its form is open. */
  startAt?: ProfileMinimumCode | null;
}) {
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [preview, setPreview] = useState(false);
  const [open, setOpen] = useState<ProfileMinimumCode | null>(startAt);
  const startRow = useRef<HTMLLIElement>(null);
  const ready = load.kind === 'ready';

  const read = useCallback(async () => {
    const [c, p, photos] = await Promise.all([
      memberFetch('/professionals/me/completeness', ProfileCompleteness),
      memberFetch('/professionals/me/preview', ProfessionalPreview),
      memberFetch('/professionals/me/photo-checks', ProfessionalPhotoChecks),
    ]);
    if (!c.ok) {
      setLoad(
        c.status === 401 ? { kind: 'signed_out' } : { kind: 'failed', offline: c.status === 0 },
      );
      return;
    }
    setLoad({
      kind: 'ready',
      c: c.data,
      p: p.ok ? p.data : null,
      pictureWaiting: photos.ok && (photos.data.profile_photo ?? photos.data.logo) !== null,
    });
  }, []);

  useEffect(() => {
    // One read on arrival; Retry reads again.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void read();
  }, [read]);

  // Once, when the list is first there: later reads leave the reader where they are.
  useEffect(() => {
    if (ready) startRow.current?.focus();
  }, [ready]);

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
          <Link href={signInHref(startAt ? checklistItemPath(startAt) : CHECKLIST_PATH)}>
            Sign in
          </Link>{' '}
          to see what clients need before your profile is listed.
        </p>
      </section>
    );
  if (load.kind === 'failed')
    return (
      <section className={styles.page}>
        <h1 className="t-title-1">Your profile checklist</h1>
        <FinishRegistration headingLevel={2}>
          <Banner
            tone="danger"
            title={load.offline ? 'You are offline.' : "Couldn't load your checklist."}
          />
          <Button variant="secondary" onClick={() => void read()}>
            Try again
          </Button>
        </FinishRegistration>
      </section>
    );

  const { c, p, pictureWaiting } = load;
  const saved = async () => {
    await read();
    setOpen(null);
  };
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
          const fix = fixFor(item.jump_to, importOn);
          const waiting = code === 'cover' && pictureWaiting;
          const formId = `fix-${code}`;
          return (
            <li
              key={code}
              className={`${styles.row} ${styles.wrap}`}
              {...(code === startAt ? { ref: startRow, tabIndex: -1 } : {})}
            >
              <span className={styles.flex}>
                <span>{item.label}</span>
                <span className={styles.muted}>
                  {waiting
                    ? 'Tatva is checking your picture. It counts once it is approved.'
                    : item.reason}
                </span>
              </span>
              {fix?.kind === 'link' ? (
                <Link href={fix.href} className={styles.fix}>
                  {fix.label}
                </Link>
              ) : fix ? (
                <Button
                  variant="secondary"
                  size="sm"
                  aria-expanded={open === code}
                  aria-controls={open === code ? formId : undefined}
                  aria-label={`${waiting ? 'Change' : 'Add'}: ${item.label}`}
                  onClick={() => setOpen((v) => (v === code ? null : code))}
                >
                  {open === code ? 'Close' : waiting ? 'Change' : 'Add'}
                </Button>
              ) : (
                <span className={styles.muted}>Add it in the Tatva app</span>
              )}
              {fix?.kind === 'form' && open === code ? (
                <div id={formId} className={styles.form}>
                  {fix.form === 'cover' ? (
                    <PictureForm onSaved={saved} />
                  ) : (
                    <TextForm
                      field={fix.form}
                      initial={p?.profile[fix.form] ?? ''}
                      onSaved={saved}
                    />
                  )}
                </div>
              ) : null}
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

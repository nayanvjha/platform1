'use client';

import { DeletionPreview, DeletionRequest, type Me } from '@tatva/contracts';
import { IdempotencyKeys } from '@tatva/core';
import { buttonClass, Dialog } from '@tatva/ui-web';
import { Button } from '@tatva/ui-web/ui/Button';
import { ErrorPanel } from '@tatva/ui-web/states/ErrorPanel';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ContinueWithGoogle } from '@/components/plan-studio/account/ContinueWithGoogle';
import { readMember } from '@/components/plan-studio/account/member-client';
import { clearAllOutboxes } from '@/components/plan-studio/account/outbox';
import { memberFetch } from '@/lib/member-api';
import { signInFor } from '@/lib/member-shell';
import { clearDrafts } from '@/lib/reply-draft';
import { DELETE_COPY as C } from './delete-account-copy';
import { RowSkeleton } from './NotificationsList';
import styles from './account.module.css';

export { DELETE_COPY } from './delete-account-copy';

const HERE = '/account/delete';
const BACK_FROM_GOOGLE = `${HERE}?confirmed=1`;
/** Who left for Google from this page, so a return as somebody else deletes nothing. */
const LEFT_AS = 'tatva-delete-account';
const keys = new IdempotencyKeys();
const ACTION = 'web-deletion-request';

const day = (iso: string) =>
  new Date(iso).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  });

function leftAs(): string | null {
  try {
    return window.sessionStorage.getItem(LEFT_AS);
  } catch {
    return null;
  }
}

function noteLeaving(id: string) {
  try {
    window.sessionStorage.setItem(LEFT_AS, id);
  } catch {
    // Storage is blocked: the return cannot be matched, so the page asks again and deletes nothing.
  }
}

type View =
  | { kind: 'loading' }
  | { kind: 'failed' }
  | { kind: 'in_app' }
  | { kind: 'scheduled'; on: string | null; now: boolean }
  | {
      kind: 'open';
      me: Me;
      preview: DeletionPreview;
      proof: 'none' | 'fresh' | 'stale' | 'other';
    };

/**
 * A-20 on the website, for a member who signs in with Google and so has no phone for the code. They
 * read what happens, prove it is them by going to Google and back, then confirm once more. The
 * server checks the proof; what this page remembers only picks the words.
 */
export function DeleteAccount() {
  const [view, setView] = useState<View>({ kind: 'loading' });
  const [tick, setTick] = useState(0);
  const [ticked, setTicked] = useState(false);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    void (async () => {
      const m = await readMember();
      if (!live) return;
      if (m.kind === 'signed_out') return window.location.assign(signInFor(HERE));
      if (m.kind !== 'signed_in') return setView({ kind: 'failed' });
      const { me } = m;
      if (me.status === 'deletion_pending')
        return setView({ kind: 'scheduled', on: me.deletion?.execute_after ?? null, now: false });
      if (me.phone_last2) return setView({ kind: 'in_app' });
      const preview = await memberFetch('/me/deletion-preview', DeletionPreview);
      if (!live) return;
      if (!preview.ok) return setView({ kind: 'failed' });
      const returned = new URLSearchParams(window.location.search).has('confirmed');
      const before = leftAs();
      setView({
        kind: 'open',
        me,
        preview: preview.data,
        proof: !returned || !before ? 'none' : before === me.id ? 'fresh' : 'other',
      });
    })();
    return () => {
      live = false;
    };
  }, [tick]);

  const remove = async (v: Extract<View, { kind: 'open' }>) => {
    setBusy(true);
    setError(null);
    const r = await memberFetch('/me/deletion-request', DeletionRequest, {
      method: 'POST',
      body: { confirmed_with: 'google' },
      headers: { 'Idempotency-Key': keys.keyFor(ACTION) },
    });
    setBusy(false);
    if (!r.ok && r.code === 'STEP_UP_REQUIRED') {
      keys.release(ACTION);
      setAsking(false);
      return setView({ ...v, proof: 'stale' });
    }
    // A lost answer may have signed this browser out already; signing in shows how it stands.
    if (!r.ok && r.status === 401) return window.location.assign(signInFor(HERE));
    // The key is kept after a lost answer, so pressing again cannot ask twice.
    if (!r.ok && r.code !== 'DELETION_ALREADY_PENDING') return setError(C.failed);
    keys.release(ACTION);
    setAsking(false);
    clearDrafts();
    clearAllOutboxes();
    const on = r.ok ? r.data.execute_after : r.details.execute_after;
    setView({ kind: 'scheduled', on: typeof on === 'string' ? on : null, now: r.ok });
  };

  if (view.kind === 'failed')
    return (
      <ErrorPanel
        onRetry={() => {
          setView({ kind: 'loading' });
          setTick((t) => t + 1);
        }}
      />
    );
  if (view.kind === 'loading') return <RowSkeleton label={C.loading} />;

  const back = (
    <p>
      <Link href="/account">{C.back}</Link>
    </p>
  );
  if (view.kind === 'scheduled')
    return (
      <div className={styles.page} data-testid="delete-scheduled" role="status">
        <h1 className="t-title-1">{C.scheduledTitle}</h1>
        <p>{C.scheduled(view.on ? day(view.on) : null)}</p>
        {view.now ? <p>{C.signedOut}</p> : null}
        <p>
          <Link href="/help">{C.support}</Link>
        </p>
        {/* A full load: the menu still shows the member who has just been signed out. */}
        {view.now ? (
          <p>
            <a href="/" className={buttonClass('secondary')}>
              {C.home}
            </a>
          </p>
        ) : null}
      </div>
    );
  if (view.kind === 'in_app')
    return (
      <div className={styles.page}>
        <h1 className="t-title-1">{C.title}</h1>
        <p>{C.inApp}</p>
        {back}
      </div>
    );

  const { me, preview, proof } = view;
  return (
    <div className={styles.page} data-testid="delete-account">
      <h1 className="t-title-1">{C.title}</h1>
      <h2 className="t-title-2">{C.what}</h2>
      <ul>
        <li>{C.erased(day(preview.execute_after_if_requested_now))}</li>
        <li>{C.messages(preview.open_conversations)}</li>
        {preview.is_professional ? <li>{C.professional}</li> : null}
        <li>{C.stop(preview.grace_days)}</li>
      </ul>
      {proof === 'other' ? (
        <p role="alert">{C.other}</p>
      ) : proof === 'fresh' ? (
        <>
          <p role="status">{C.proven}</p>
          <label className={styles.choice}>
            <span>{C.understand}</span>
            <input type="checkbox" checked={ticked} onChange={(e) => setTicked(e.target.checked)} />
          </label>
          <Button variant="destructive" disabled={!ticked} onClick={() => setAsking(true)}>
            {C.delete}
          </Button>
          <Dialog
            open={asking}
            submitting={busy}
            error={error}
            onClose={() => setAsking(false)}
            onConfirm={() => void remove(view)}
            destructive
            title={C.confirmTitle}
            body={C.confirmBody(preview.grace_days)}
            confirmLabel={C.confirm}
            confirmLoadingLabel={C.deleting}
          />
        </>
      ) : (
        <>
          {proof === 'stale' ? <p role="alert">{C.stale}</p> : null}
          <p>{C.prove}</p>
          <ContinueWithGoogle next={BACK_FROM_GOOGLE} onLeave={() => noteLeaving(me.id)} />
        </>
      )}
      {back}
    </div>
  );
}

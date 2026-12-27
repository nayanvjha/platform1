'use client';

import { REFERENCE_COPY, type CanvasShare, type CanvasShareRole } from '@tatva/contracts';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { designerMoodboardPath } from '@/components/ai-workspace/paths';
import { webEvent } from '@/lib/web-events';
import { createShare, listShares, revokeShare } from './canvas-client';
import styles from './canvas.module.css';

/** Runs an async handler from a JSX event attribute without returning its promise. */
const fire =
  <A extends unknown[]>(fn: (...a: A) => Promise<unknown>) =>
  (...a: A): void => {
    void fn(...a);
  };

/**
 * G-15 (09_CANVAS section 13): the share dialog (owner). People who edit are invited through the
 * project (the project's People page, G-10), never by a link. A link is view-only or lets people
 * comment; it expires, can be revoked, and is shown in full only once, when it is made.
 */
export const ROLE_WORDS: Record<CanvasShareRole, string> = {
  viewer: 'Can view',
  commenter: 'Can view and comment',
};

/** SMC-15 (D-G-06): a shared link never moves by itself, with live editing or without it. */
export const SHARE_WORDS =
  'People you invite can view or comment. Changes appear when they reopen the moodboard.';

const DAYS = [7, 30, 90] as const;

export function ShareDialog({
  docId,
  projectId,
  polish = false,
  share = false,
  redesign = false,
  ownPhotos = 0,
  onClose,
}: {
  docId: string;
  projectId: string | null;
  /** SMC-15: say when other people see a change. */
  polish?: boolean;
  /** MB-09 (`mvx_moodboard_share`): how long a link works, and own photos left out unless asked. */
  share?: boolean;
  /** AI-07: the way from this moodboard to a new design (its pictures are offered there). */
  redesign?: boolean;
  ownPhotos?: number;
  onClose: () => void;
}) {
  const [links, setLinks] = useState<CanvasShare[] | null>(null);
  const [made, setMade] = useState<string | null>(null);
  const [role, setRole] = useState<CanvasShareRole>('viewer');
  const [note, setNote] = useState('');
  const [days, setDays] = useState<(typeof DAYS)[number]>(30);
  const [photos, setPhotos] = useState(false);

  // Reload by bumping `tick`; the read lands in a .then (no state set during the effect itself).
  const [tick, setTick] = useState(0);
  const load = useCallback(() => setTick((n) => n + 1), []);
  useEffect(() => {
    let live = true;
    void listShares(docId).then((r) => {
      if (live) setLinks(r.ok ? r.data.data : []);
    });
    return () => {
      live = false;
    };
  }, [docId, tick]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="share-title"
      className={styles.dialog}
      data-testid="share-dialog"
      onKeyDown={(e) => e.key === 'Escape' && onClose()}
    >
      <h2 id="share-title">{share ? 'Share moodboard' : 'Share this moodboard'}</h2>
      {projectId ? (
        <p>
          People who edit join through the project.{' '}
          <Link href={`/projects/${projectId}`}>Invite people to the project</Link>
        </p>
      ) : (
        <p className={styles.muted}>
          This canvas is not in a project, so only you can edit it. Links let others view or
          comment.
        </p>
      )}
      {polish ? <p data-testid="share-words">{SHARE_WORDS}</p> : null}
      <fieldset className={styles.fields}>
        <legend>New link</legend>
        {(['viewer', 'commenter'] as const).map((r) => (
          <label key={r}>
            <input type="radio" name="role" checked={role === r} onChange={() => setRole(r)} />{' '}
            {ROLE_WORDS[r]}
          </label>
        ))}
        {share ? (
          <div data-testid="share-options" className={styles.fields}>
            <span id="share-days">Link works for</span>
            <div role="radiogroup" aria-labelledby="share-days">
              {DAYS.map((d) => (
                <label key={d}>
                  <input
                    type="radio"
                    name="days"
                    checked={days === d}
                    onChange={() => setDays(d)}
                  />{' '}
                  {d} days
                </label>
              ))}
            </div>
            {ownPhotos ? (
              <label>
                <input
                  type="checkbox"
                  checked={photos}
                  onChange={(e) => setPhotos(e.target.checked)}
                />{' '}
                Include my room photos
              </label>
            ) : null}
            <p className={styles.muted}>
              Your notes are never shown.{' '}
              {ownPhotos && !photos
                ? `${ownPhotos === 1 ? 'Your 1 photo is' : `Your ${ownPhotos} photos are`} left out of the link.`
                : null}
            </p>
          </div>
        ) : null}
        <button
          type="button"
          className={styles.primary}
          onClick={fire(async () => {
            const r = await createShare(
              docId,
              role,
              share ? { expires_in_days: days, include_photos: photos } : {},
            );
            if (!r.ok) return setNote('The link could not be made. Try again.');
            webEvent('canvas_shared', { role });
            setMade(`${window.location.origin}/shared/canvas/${r.data.token}`);
            load();
          })}
        >
          Make a link
        </button>
      </fieldset>
      {made ? (
        <div className={styles.exportState}>
          <label className={styles.muted} htmlFor="share-url">
            Copy it now; it is shown only once.
          </label>
          <input
            id="share-url"
            className={styles.commentInput}
            readOnly
            value={made}
            onFocus={(e) => e.target.select()}
          />
          <button
            type="button"
            className={styles.textButton}
            onClick={fire(async () => {
              await navigator.clipboard?.writeText(made).catch(() => undefined);
              setNote('Link copied.');
            })}
          >
            Copy link
          </button>
        </div>
      ) : null}
      <h3 className={styles.panelTitle}>Links</h3>
      {links?.length === 0 ? <p className={styles.muted}>No links yet.</p> : null}
      <ul className={styles.threadList}>
        {(links ?? []).map((l) => (
          <li key={l.id} className={styles.thread}>
            {ROLE_WORDS[l.role]} ·{' '}
            {l.revoked
              ? 'revoked'
              : `until ${new Date(l.expires_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}`}
            {!l.revoked ? (
              <button
                type="button"
                className={styles.textButton}
                onClick={fire(async () => {
                  const r = await revokeShare(l.id);
                  setNote(
                    r.ok
                      ? 'Link revoked. It no longer opens.'
                      : 'The link could not be revoked. Try again.',
                  );
                  load();
                })}
              >
                {share ? 'Stop sharing' : 'Revoke'}
              </button>
            ) : null}
          </li>
        ))}
      </ul>
      <p className={styles.muted} role="status">
        {note}
      </p>
      {redesign ? (
        <p>
          <Link href={designerMoodboardPath(docId)}>{REFERENCE_COPY.useMoodboard}</Link>
        </p>
      ) : null}
      <div className={styles.dialogActions}>
        <button type="button" className={styles.primary} onClick={onClose} autoFocus>
          Done
        </button>
      </div>
    </div>
  );
}

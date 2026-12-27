'use client';

import { type MoodboardNotesSummary, ShortlistList } from '@tatva/contracts';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { enquireHref } from '@/lib/enquiry-look';
import { memberFetch } from '@/lib/member-api';
import { readNotesSummary } from './canvas-client';
import styles from './canvas.module.css';

/**
 * MB-07 (TODO(UX-03): the shared sheet kit replaces this dialog): "Notes for the professional", the
 * sticky notes and open comments of the moodboard as one line each, in reading order, to copy.
 * Shown only while `mvx_moodboard_notes` is on.
 */
export function NotesDialog({
  docId,
  askFor = null,
  onClose,
}: {
  docId: string;
  /** The home project whose saved professionals can be asked with these notes (FR-6). */
  askFor?: string | null;
  onClose: () => void;
}) {
  const [data, setData] = useState<MoodboardNotesSummary | 'error' | null>(null);
  const [copied, setCopied] = useState<boolean | 'failed'>(false);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    void readNotesSummary(docId).then((r) => setData(r.ok ? r.data : 'error'));
  }, [docId, tick]);
  const copy = async () => {
    if (!data || data === 'error') return;
    try {
      await navigator.clipboard.writeText(data.lines.map((l) => l.line).join('\n'));
      setCopied(true);
    } catch {
      setCopied('failed');
    }
  };
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="mb-notes-title"
      className={styles.dialog}
      data-testid="moodboard-notes-dialog"
      onKeyDown={(e) => e.key === 'Escape' && onClose()}
    >
      <h2 id="mb-notes-title">Notes for the professional</h2>
      {data === null ? <p className={styles.muted}>Loading notes.</p> : null}
      {data === 'error' ? (
        <p className={styles.muted} role="status">
          Notes could not load.{' '}
          <button
            type="button"
            className={styles.textButton}
            onClick={() => {
              setData(null);
              setTick((n) => n + 1);
            }}
          >
            Try again
          </button>
        </p>
      ) : null}
      {data && data !== 'error' ? (
        data.lines.length ? (
          <>
            <ul data-testid="moodboard-notes">
              {data.lines.map((l, i) => (
                <li key={`${l.thread_id ?? l.element_id ?? ''}-${i}`}>{l.line}</li>
              ))}
            </ul>
            <button type="button" className={styles.textButton} onClick={() => void copy()}>
              {copied === true ? 'Copied' : 'Copy the notes'}
            </button>
            {copied === 'failed' ? (
              <p role="alert">The browser did not allow copying. Select the notes and copy them.</p>
            ) : null}
            {askFor ? <AskWithNotes docId={docId} projectId={askFor} /> : null}
          </>
        ) : (
          <p className={styles.muted}>No open notes or comments.</p>
        )
      ) : null}
      <div className={styles.dialogActions}>
        <button type="button" className={styles.textButton} onClick={onClose}>
          Close
        </button>
      </div>
    </div>
  );
}

/** MB-07 FR-6: the notes become the message of a consultation request (HZ-09), theirs to change. */
function AskWithNotes({ docId, projectId }: { docId: string; projectId: string }) {
  const [pros, setPros] = useState<{ slug: string; name: string }[] | 'error' | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    void memberFetch(
      `/home-projects/${encodeURIComponent(projectId)}/shortlist`,
      ShortlistList,
    ).then((r) => {
      if (!live) return;
      setPros(
        r.ok
          ? r.data.entries.flatMap((e) =>
              e.available && e.slug
                ? [{ slug: e.slug, name: e.business_name ?? e.display_name ?? 'Professional' }]
                : [],
            )
          : 'error',
      );
    });
    return () => {
      live = false;
    };
  }, [projectId, tick]);
  return (
    <section aria-labelledby="mb-notes-ask" data-testid="notes-ask">
      <h3 id="mb-notes-ask">Start an enquiry with these notes</h3>
      {pros === null ? <p className={styles.muted}>Loading your professionals.</p> : null}
      {pros === 'error' ? (
        <p className={styles.muted} role="status">
          Your professionals could not load.{' '}
          <button
            type="button"
            className={styles.textButton}
            onClick={() => {
              setPros(null);
              setTick((n) => n + 1);
            }}
          >
            Try again
          </button>
        </p>
      ) : null}
      {Array.isArray(pros) && pros.length ? (
        <>
          <p className={styles.muted}>
            They become your message, and you can change it before you send. Nothing else from this
            moodboard is shared.
          </p>
          <ul className={styles.threadList}>
            {pros.map((p) => (
              <li key={p.slug}>
                <Link href={enquireHref(p.slug, null, projectId, null, docId)}>{p.name}</Link>
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {Array.isArray(pros) && !pros.length ? (
        <p className={styles.muted}>
          Save a professional to this home first, and you can start here.{' '}
          <Link href={`/professionals${projectId ? `?project=${projectId}` : ''}`}>
            Find professionals
          </Link>
        </p>
      ) : null}
    </section>
  );
}

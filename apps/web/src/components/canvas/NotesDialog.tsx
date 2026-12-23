'use client';

import type { MoodboardNotesSummary } from '@tatva/contracts';
import { useEffect, useState } from 'react';
import { readNotesSummary } from './canvas-client';
import styles from './canvas.module.css';

/**
 * MB-07 (TODO(UX-03): the shared sheet kit replaces this dialog): "Notes for the professional", the
 * sticky notes and open comments of the moodboard as one line each, in reading order, to copy.
 * Shown only while `mvx_moodboard_notes` is on.
 */
export function NotesDialog({ docId, onClose }: { docId: string; onClose: () => void }) {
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

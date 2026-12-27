'use client';

/*
 * AI-06 FR-2 on the web: a moodboard's own colours for a wall, a ceiling or cabinet fronts. The
 * moodboard the design already takes pictures from opens by itself; any other is one choice away.
 * Only its colour swatches are read, and nothing on the moodboard changes.
 */

import {
  SURFACE_COPY as C,
  moodboardColours,
  type CanvasDocument,
  type CanvasDocumentFull,
} from '@tatva/contracts';
import { useEffect, useId, useState, type ReactNode } from 'react';
import { listDocuments, readDocument } from '@/components/canvas/canvas-client';
import styles from './workspace.module.css';

/** `gone`: the server has no such moodboard for this member any more. */
type Load<T> = { of: string; data: T | null; gone?: boolean };

export function MoodboardColours({
  boardId,
  online,
  children,
}: {
  /** The moodboard this design already uses, or null. */
  boardId: string | null;
  online: boolean;
  /** Draws the colours the way the other rows of the picker are drawn. */
  children: (title: string, colours: string[]) => ReactNode;
}) {
  const field = useId();
  const [picked, setPicked] = useState<string | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [boards, setBoards] = useState<Load<CanvasDocument[]> | null>(null);
  const [board, setBoard] = useState<Load<CanvasDocumentFull> | null>(null);
  // The design's own moodboard may have been deleted since: then it is not offered, and no error is
  // shown for something that cannot come back.
  const lost = picked === null && board?.gone === true && board.of.startsWith(`${boardId}|`);
  const id = picked ?? (lost ? null : boardId);

  useEffect(() => {
    if (!choosing || !online) return;
    let live = true;
    void listDocuments().then((r) => {
      if (live) setBoards({ of: String(attempt), data: r.ok ? r.data.data : null });
    });
    return () => {
      live = false;
    };
  }, [choosing, online, attempt]);
  useEffect(() => {
    if (!id || !online) return;
    let live = true;
    void readDocument(id).then((r) => {
      if (live)
        setBoard({
          of: `${id}|${attempt}`,
          data: r.ok ? r.data : null,
          gone: !r.ok && r.status === 404,
        });
    });
    return () => {
      live = false;
    };
  }, [id, online, attempt]);

  const retry = (words: string) => (
    <p className={styles.error} role="alert">
      {words}{' '}
      <button type="button" className={styles.linkButton} onClick={() => setAttempt((n) => n + 1)}>
        {C.tryAgain}
      </button>
    </p>
  );
  const list = boards?.of === String(attempt) ? boards : null;
  const read = id && board?.of === `${id}|${attempt}` ? board : null;
  // What was read stays usable when the connection goes.
  const shown = read?.data ?? (id && board?.data?.document.id === id ? board.data : null);
  const colours = shown ? moodboardColours(shown.elements) : [];
  const status =
    shown && colours.length === 0
      ? C.moodboardNoColours
      : id && !shown && !read && online
        ? C.moodboardColoursLoading
        : choosing && online && !list
          ? C.moodboardLoading
          : choosing && online && list?.data?.length === 0
            ? C.moodboardsNone
            : choosing && !online
              ? C.moodboardOffline
              : '';
  return (
    <div className={styles.section} data-surface-moodboard="">
      {shown && colours.length > 0
        ? children(C.fromMoodboard(shown.document.title), colours)
        : null}
      <p className={styles.help} role="status">
        {status}
      </p>
      {read && !read.data && !shown && online ? retry(C.moodboardColoursFailed) : null}
      <p>
        <button
          type="button"
          className={styles.linkButton}
          aria-expanded={choosing}
          data-surface-action="moodboard"
          onClick={() => setChoosing((v) => !v)}
        >
          {id ? C.otherMoodboard : C.moodboard}
        </button>
      </p>
      {choosing && online && list && !list.data ? retry(C.moodboardFailed) : null}
      {choosing && online && list?.data && list.data.length > 0 ? (
        <>
          <label className={styles.label} htmlFor={field}>
            {C.chooseMoodboard}
          </label>
          <select
            id={field}
            className={styles.input}
            value={id ?? ''}
            onChange={(e) => {
              setPicked(e.target.value);
              setChoosing(false);
            }}
          >
            {list.data.some((d) => d.id === id) ? null : (
              <option value={id ?? ''}>{C.chooseMoodboard}</option>
            )}
            {list.data.map((d) => (
              <option key={d.id} value={d.id}>
                {d.title}
              </option>
            ))}
          </select>
        </>
      ) : null}
    </div>
  );
}

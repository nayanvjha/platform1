'use client';

import { CanvasThread } from '@tatva/contracts';
import { useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { ReportBlock } from '@/components/community/ReportBlock';
import { memberFetch } from '@/lib/member-api';
import type { CommentSpot } from './comment-spots';
import { COMMENT_MAX, LettersLeft } from './LettersLeft';
import canvasStyles from './canvas.module.css';
import styles from '@/components/sharing/design-share.module.css';

type About =
  { kind: 'board' } | { kind: 'item'; spot: CommentSpot } | { kind: 'point'; x: number; y: number };
const BOARD: About = { kind: 'board' };

/**
 * G-15: the threads on a comment link, under the drawing (`children`). MB-07 FR-2: a press on an item
 * makes the next comment about that item, a press beside one about that spot, and with neither it is
 * about the whole moodboard. A signed-in member may comment; a visitor who is not signed in reads only
 * (the API answers 401 and the page says to sign in).
 */
export function SharedCanvasComments({
  token,
  threads: first,
  spots = [],
  rect,
  children,
}: {
  token: string;
  threads: CanvasThread[];
  /** What a comment can be about, back to front. */
  spots?: readonly CommentSpot[];
  /** The part of the moodboard the drawing shows. */
  rect?: { x: number; y: number; w: number; h: number };
  children?: ReactNode;
}) {
  const [threads, setThreads] = useState(first);
  const [about, setAbout] = useState<About>(BOARD);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const box = useRef<HTMLTextAreaElement>(null);
  const base = `/shared/canvas/${encodeURIComponent(token)}`;
  const nameOf = (id: string) => spots.find((s) => s.id === id)?.name;
  const pick = (a: About) => {
    setAbout(a);
    setNote('');
    box.current?.focus();
  };
  const spotAt = (e: MouseEvent<HTMLButtonElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    if (!rect || !r.width || !r.height) return;
    pick({
      kind: 'point',
      x: Math.round(rect.x + ((e.clientX - r.left) / r.width) * rect.w),
      y: Math.round(rect.y + ((e.clientY - r.top) / r.height) * rect.h),
    });
  };
  const done = (r: { ok: boolean; status: number; data?: CanvasThread }) => {
    if (r.ok && r.data) {
      const t = r.data;
      setThreads((all) => [t, ...all.filter((x) => x.id !== t.id)]);
      setDraft('');
      setAbout(BOARD);
      setNote('Comment added.');
    } else
      setNote(
        r.status === 401
          ? 'Sign in to Tatva to comment.'
          : r.status === 429
            ? 'You have written a lot in the last hour. Try again later.'
            : 'That did not go through. Your words are still here. Try again.',
      );
  };
  const send = async () => {
    if (!draft.trim() || busy) return;
    setBusy(true);
    done(
      await memberFetch(`${base}/threads`, CanvasThread, {
        method: 'POST',
        body: {
          anchor:
            about.kind === 'item'
              ? { kind: 'element', element_id: about.spot.id }
              : about.kind === 'point'
                ? { kind: 'point', x: about.x, y: about.y }
                : { kind: 'point', x: 0, y: 0 },
          body: draft.trim(),
        },
      }),
    );
    setBusy(false);
  };
  const leave = (id: string) =>
    setThreads((all) =>
      all.flatMap((t) => {
        const comments = t.comments.filter((c) => c.id !== id);
        return comments.length ? [{ ...t, comments }] : [];
      }),
    );
  const aboutWords =
    about.kind === 'item'
      ? `On ${about.spot.name}`
      : about.kind === 'point'
        ? 'On this spot'
        : null;
  return (
    <>
      {children ? (
        <div className={canvasStyles.commentable}>
          {children}
          {rect ? (
            <button
              type="button"
              // With the keyboard, "Add a comment" below says the same without a place.
              tabIndex={-1}
              aria-hidden="true"
              className={canvasStyles.spotPage}
              onClick={spotAt}
              data-testid="comment-page"
            />
          ) : null}
          {spots.map((s) => (
            <button
              key={s.id}
              type="button"
              className={canvasStyles.spot}
              style={{
                left: `${s.left}%`,
                top: `${s.top}%`,
                width: `${s.width}%`,
                height: `${s.height}%`,
                transform: s.rotation ? `rotate(${s.rotation}deg)` : undefined,
              }}
              aria-label={`Comment on ${s.name}`}
              aria-pressed={about.kind === 'item' && about.spot.id === s.id}
              onClick={() => pick({ kind: 'item', spot: s })}
            />
          ))}
        </div>
      ) : null}
      <section aria-labelledby="canvas-comments">
        <h2 id="canvas-comments" className="t-title-3">
          Comments
        </h2>
        {spots.length ? (
          <p className={styles.meta}>Press an item on the moodboard to comment on it.</p>
        ) : null}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          {aboutWords ? (
            <p className={styles.meta} data-testid="comment-about">
              {aboutWords}{' '}
              <button
                type="button"
                className={canvasStyles.textButton}
                onClick={() => {
                  setAbout(BOARD);
                  box.current?.focus();
                }}
              >
                Comment on the whole moodboard
              </button>
            </p>
          ) : null}
          <label htmlFor="shared-comment" className={styles.meta}>
            {about.kind === 'item' ? `Comment on ${about.spot.name}` : 'Add a comment'}
          </label>
          <textarea
            id="shared-comment"
            ref={box}
            value={draft}
            maxLength={COMMENT_MAX}
            onChange={(e) => setDraft(e.target.value)}
          />
          <LettersLeft text={draft} />
          <button type="submit" disabled={!draft.trim() || busy}>
            {busy ? 'Posting' : 'Post'}
          </button>
        </form>
        <p role="status" className={styles.meta}>
          {note}
        </p>
        {threads.length === 0 ? <p className={styles.meta}>No comments yet.</p> : null}
        <ol>
          {threads.map((t) => {
            const on = t.element_id
              ? t.orphaned
                ? 'On an item that was removed'
                : `On ${nameOf(t.element_id) ?? 'an item'}`
              : null;
            return (
              <li key={t.id}>
                {on ? <p className={styles.meta}>{on}</p> : null}
                {t.resolved_at ? <p className={styles.meta}>Resolved</p> : null}
                <ul>
                  {t.comments.map((c) => (
                    <li key={c.id}>
                      <strong>{c.author_name ?? 'Former member'}</strong>{' '}
                      {c.body ?? <em>Comment removed</em>}
                      {c.body && !c.mine && c.author_name ? (
                        <ReportBlock
                          target={{ type: 'canvas_comment', id: c.id, share_token: token }}
                          onReportedClose={() => leave(c.id)}
                        />
                      ) : null}
                    </li>
                  ))}
                </ul>
              </li>
            );
          })}
        </ol>
      </section>
    </>
  );
}

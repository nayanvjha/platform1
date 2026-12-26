'use client';

import {
  BOARD_COMMENT_MAX,
  BoardComment,
  BoardComments as BoardCommentsList,
  type BoardItem,
} from '@tatva/contracts';
import { buttonClass } from '@tatva/ui-web';
import { useEffect, useRef, useState } from 'react';
import { memberFetch } from '@/lib/member-api';
import { ReportBlock } from '../community/ReportBlock';
import extra from './board-collab.module.css';
import styles from './spine.module.css';

/** What an item is called here: its title, its picture's words, the note itself, or the colour. */
export function boardItemName(item: BoardItem): string {
  const words =
    item.snapshot.title ?? item.idea?.image.alt ?? item.note_text ?? item.swatch?.name ?? '';
  return words.length > 60 ? `${words.slice(0, 60).trimEnd()}…` : words || 'an item';
}

const FAILED = "We couldn't load the comments.";
const why = (status: number, code: string): string =>
  code === 'BLOCKED_TEXT'
    ? 'Some of these words are not allowed. Change them and try again.'
    : status === 429
      ? 'You have added a lot of comments. Wait a little, then try again.'
      : status === 403
        ? 'You can no longer comment on this board.'
        : status === 0
          ? 'You are offline. Your words are still here; connect and try again.'
          : "Couldn't add your comment. Try again.";
const day = (iso: string) =>
  new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

/**
 * PT-05 "Can comment" (`mvx_board_collab`), as on the phone: what the people on a board say about it or
 * one item. The server says whether there is a box: a viewer, and anyone who joined by a link, only
 * reads. The person who wrote a comment, or the owner, deletes it after a second press.
 */
export function BoardComments({
  boardId,
  items,
  about,
  onAbout,
  onSaid,
  onGone,
}: {
  boardId: string;
  items: readonly BoardItem[];
  about: string | null;
  onAbout: (itemId: string | null) => void;
  onSaid: (said: string) => void;
  onGone: () => void;
}) {
  const [data, setData] = useState<BoardCommentsList | 'failed' | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [asking, setAsking] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const box = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    let active = true;
    void memberFetch(`/boards/${boardId}/comments`, BoardCommentsList).then((r) => {
      if (!active) return;
      if (r.ok) setData(r.data);
      else if (r.status === 404) onGone();
      else setData('failed');
    });
    return () => {
      active = false;
    };
    // `onGone` is the page's own setter, asked for once per read.
  }, [boardId, tick]);

  const ready = data !== null && data !== 'failed';
  // Coming from an item's "Comment", the box is where the person goes next.
  useEffect(() => {
    if (ready && about) box.current?.focus();
  }, [ready, about]);

  if (data === null) return <p className={styles.muted}>Loading the comments.</p>;
  if (data === 'failed')
    return (
      <div className={extra.banner} role="alert">
        <p>{FAILED}</p>
        <button
          type="button"
          className={buttonClass('secondary')}
          onClick={() => {
            setData(null);
            setTick((t) => t + 1);
          }}
        >
          Try again
        </button>
      </div>
    );

  const nameOf = (id: string) => {
    const item = items.find((i) => i.id === id);
    return item ? boardItemName(item) : 'an item';
  };
  const patch = (next: Partial<BoardCommentsList>) =>
    setData((d) => (d && d !== 'failed' ? { ...d, ...next } : d));

  async function send() {
    const body = text.trim();
    if (!body || busy || !ready) return;
    setBusy(true);
    setError('');
    const r = await memberFetch(`/boards/${boardId}/comments`, BoardComment, {
      method: 'POST',
      body: { body, ...(about ? { item_id: about } : {}) },
    });
    setBusy(false);
    if (!r.ok) return setError(why(r.status, r.code));
    setData((d) => (d && d !== 'failed' ? { ...d, data: [r.data, ...d.data] } : d));
    setText('');
    onAbout(null);
    onSaid('Comment added.');
  }
  async function remove(id: string) {
    setAsking(null);
    const r = await memberFetch(`/boards/${boardId}/comments/${id}`, null, { method: 'DELETE' });
    if (r.ok)
      setData((d) => (d && d !== 'failed' ? { ...d, data: d.data.filter((c) => c.id !== id) } : d));
    onSaid(r.ok ? 'Comment deleted.' : "Couldn't delete the comment. Try again.");
  }
  async function older(list: BoardCommentsList) {
    const r = await memberFetch(
      `/boards/${boardId}/comments?before=${list.next_before!}`,
      BoardCommentsList,
    );
    if (!r.ok) return onSaid(FAILED);
    const seen = new Set(list.data.map((c) => c.id));
    patch({
      data: [...list.data, ...r.data.data.filter((c) => !seen.has(c.id))],
      next_before: r.data.next_before,
    });
  }

  return (
    <div className={styles.section}>
      {data.can_comment ? (
        <form
          className={extra.form}
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          <label className={extra.field}>
            {about ? `Your comment on ${nameOf(about)}` : 'Say something about this board'}
            <textarea
              ref={box}
              value={text}
              maxLength={BOARD_COMMENT_MAX}
              rows={3}
              onChange={(e) => {
                setText(e.target.value);
                setError('');
              }}
              readOnly={busy}
            />
          </label>
          {error ? <p role="alert">{error}</p> : null}
          <div className={extra.row}>
            <button
              type="submit"
              className={buttonClass('secondary')}
              disabled={busy || !text.trim()}
            >
              Add comment
            </button>
            {about ? (
              <button
                type="button"
                className={buttonClass('tertiary')}
                onClick={() => onAbout(null)}
              >
                Comment on the whole board instead
              </button>
            ) : null}
          </div>
        </form>
      ) : (
        <p className={styles.muted}>You can read the comments on this board.</p>
      )}
      {data.data.length === 0 ? (
        <p className={styles.muted}>
          {data.can_comment ? 'No comments yet. Yours can be the first.' : 'No comments yet.'}
        </p>
      ) : (
        <ul className={extra.comments} aria-label="Comments">
          {data.data.map((c) => {
            const who = c.mine ? 'You' : (c.author_name ?? 'Former member');
            const on = c.item_id
              ? `On ${nameOf(c.item_id)}`
              : c.on_item
                ? 'On an item that is no longer here'
                : null;
            return (
              <li key={c.id} className={extra.comment}>
                <strong>{who}</strong>
                {on ? <span className={`t-small ${styles.muted}`}>{on}</span> : null}
                <p className={extra.commentBody}>{c.body}</p>
                <time className={`t-small ${styles.muted}`} dateTime={c.created_at}>
                  {day(c.created_at)}
                </time>
                {!c.mine && c.author_name ? (
                  <ReportBlock
                    target={{ type: 'board_comment', id: c.id }}
                    block={{ board_comment_id: c.id }}
                    name={c.author_name}
                    onBlocked={() => setTick((t) => t + 1)}
                    onReportedClose={() => setTick((t) => t + 1)}
                  />
                ) : null}
                {!c.can_delete ? null : asking === c.id ? (
                  <div className={extra.row} role="group" aria-label="Delete this comment?">
                    <span>Delete this comment?</span>
                    <button
                      type="button"
                      className={buttonClass('secondary')}
                      autoFocus
                      onClick={() => void remove(c.id)}
                    >
                      Delete
                    </button>
                    <button
                      type="button"
                      className={buttonClass('tertiary')}
                      onClick={() => setAsking(null)}
                    >
                      Keep it
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className={buttonClass('tertiary')}
                    aria-label={c.mine ? 'Delete your comment' : `Delete the comment by ${who}`}
                    onClick={() => setAsking(c.id)}
                  >
                    Delete comment
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {data.next_before ? (
        <div>
          <button
            type="button"
            className={buttonClass('tertiary')}
            onClick={() => void older(data)}
          >
            Show older comments
          </button>
        </div>
      ) : null}
    </div>
  );
}

'use client';

import {
  AddBoardItemResult,
  BOARD_LIKE_CHIPS,
  BoardDetail,
  BoardItem,
  BoardList,
  FiledItem,
  SaveSuggestion,
  SectionSuggestion,
  type BoardCard,
  type BoardLikedAspect,
  type RoomType,
} from '@tatva/contracts';
import { ROOM_LABEL } from '@tatva/core';
import { buttonClass } from '@tatva/ui-web';
import { ActionToast } from '@tatva/ui-web/kit/ActionToast';
import { Sheet } from '@tatva/ui-web/kit/Sheet';
import Link from 'next/link';
import { useId, useRef, useState } from 'react';
import { memberFetch } from '@/lib/member-api';
import { signInFor } from '@/lib/member-shell';
import styles from './save-idea.module.css';

/** PT-04 FR-8: the web save sheet's words, the phone sheet's (C-04) where they are the same. */
export const SAVE_IDEA_COPY = {
  save: 'Save to a board',
  sheetTitle: 'Save this idea',
  saveTo: 'Save to',
  firstBoard: 'My first board',
  firstBoardHint: 'You have no boards yet. Saving makes "My first board" for you.',
  inSection: 'In section',
  createSection: (name: string) => `Create section ${name} and save`,
  sectionHint: 'Untick to keep it unsorted.',
  likeTitle: 'What do you like about it?',
  like: {
    colour: 'Colours',
    layout: 'Layout',
    material: 'Material',
    furniture: 'Furniture',
    mood: 'Mood',
    lighting: 'Lighting',
    storage: 'Storage',
    whole_look: 'Whole look',
  } satisfies Record<BoardLikedAspect, string>,
  note: 'Note',
  noteCount: (n: number, max: number) => `${n} of ${max}`,
  submit: 'Save',
  saving: 'Saving',
  offline: 'You need to be online to save. Your place is kept.',
  failed: "Couldn't save. Try again.",
  loadFailed: "Couldn't load your boards. Try again.",
  noteBlocked: 'Notes cannot hold phone numbers or links.',
  limit: 'This board is full. Remove some items or choose another board.',
  savedTo: (where: string) => `Saved to ${where}.`,
  already: (board: string) => `Already saved here, on ${board}.`,
  extrasFailed: "Saved, but couldn't keep what you liked or your note. Try again from the board.",
  undo: 'Undo',
  undone: 'Removed. Nothing is saved.',
  undoFailed: "Couldn't undo. Remove it from the board.",
  openBoard: 'Open board',
} as const;
const C = SAVE_IDEA_COPY;
const NOTE_MAX = 280;

type Open = {
  boards: BoardCard[];
  boardId: string | null;
  section: { name: string; isNew: boolean } | null;
};
type Saved = { boardId: string; itemId: string; key: number; message: string };

const key = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random()}`;

/**
 * PT-04 FR-8 (`mvx_save_v2`, web sign-in): "Save to a board" on the web idea page. The sheet has
 * the phone's fields: the board (the suggested one first), the room section, what was liked and a
 * note. Signed out, it goes to sign-in and comes back to this idea. Offline it refuses (FR-7).
 * After the save: "Saved to Kitchen." with Undo (DELETE within the toast's time) and Open board.
 */
export function SaveIdea({
  ideaId,
  title,
  roomType,
  sections,
  boardsPage,
}: {
  ideaId: string;
  title: string;
  roomType: RoomType | null;
  /** `smc_board_sections` with `mvx_save_v2`: propose and file into the room's section. */
  sections: boolean;
  /** `/boards` exists on the web (PT-05), so "Open board" can link there. */
  boardsPage: boolean;
}) {
  const [open, setOpen] = useState<Open | null>(null);
  const [liked, setLiked] = useState<BoardLikedAspect[]>([]);
  const [note, setNote] = useState('');
  const [inSection, setInSection] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [said, setSaid] = useState('');
  const [saved, setSaved] = useState<Saved | null>(null);
  const saveKey = useRef<string>(key());
  const noteId = useId();
  const boardFieldId = useId();
  const here = `/ideas/${ideaId}`;

  const offline = () => typeof navigator !== 'undefined' && navigator.onLine === false;

  async function proposeSection(boardId: string | null) {
    if (!sections || !roomType || !boardId) return null;
    const s = await memberFetch(
      `/boards/${boardId}/sections/suggest?room_type=${encodeURIComponent(roomType)}`,
      SectionSuggestion,
    );
    if (!s.ok) return null;
    if (s.data.section) return { name: s.data.section.name, isNew: false };
    return s.data.create_name ? { name: s.data.create_name, isNew: true } : null;
  }

  async function start() {
    setSaid('');
    setError('');
    if (offline()) return setSaid(C.offline);
    const q = roomType ? `?room_type=${encodeURIComponent(roomType)}` : '';
    const [list, hint] = await Promise.all([
      memberFetch('/boards?limit=50', BoardList),
      memberFetch(`/boards/suggestion${q}`, SaveSuggestion),
    ]);
    if (list.status === 401 || hint.status === 401) {
      return window.location.assign(signInFor(here));
    }
    if (!list.ok) return setSaid(list.status === 0 ? C.offline : C.loadFailed);
    const boards = list.data.data;
    const suggested = hint.ok ? hint.data.board_id : null;
    const boardId = boards.find((b) => b.id === suggested)?.id ?? boards[0]?.id ?? null;
    setLiked([]);
    setNote('');
    setInSection(true);
    saveKey.current = key();
    setOpen({ boards, boardId, section: await proposeSection(boardId) });
  }

  async function chooseBoard(boardId: string) {
    if (!open) return;
    setOpen({ ...open, boardId, section: null });
    const section = await proposeSection(boardId);
    setOpen((cur) => (cur && cur.boardId === boardId ? { ...cur, section } : cur));
  }

  async function submit() {
    if (!open) return;
    setError('');
    if (offline()) return setError(C.offline);
    setBusy(true);
    try {
      let boardId = open.boardId;
      let boardName = open.boards.find((b) => b.id === boardId)?.name ?? '';
      if (!boardId) {
        // FR-5: no board yet, so the first one is made in the same tap.
        const made = await memberFetch('/boards', BoardDetail, {
          method: 'POST',
          body: { name: C.firstBoard, ...(roomType ? { room_type: roomType } : {}) },
          headers: { 'Idempotency-Key': `${saveKey.current}:board` },
        });
        if (made.status === 401) return window.location.assign(signInFor(here));
        if (!made.ok) return setError(made.status === 0 ? C.offline : C.failed);
        boardId = made.data.id;
        boardName = made.data.name;
      }
      const r = await memberFetch(`/boards/${boardId}/items`, AddBoardItemResult, {
        method: 'POST',
        body: { kind: 'idea', portfolio_image_id: ideaId },
        headers: { 'Idempotency-Key': saveKey.current },
      });
      if (r.status === 401) return window.location.assign(signInFor(here));
      if (!r.ok) {
        const full = r.status === 409 && /LIMIT/i.test(r.code);
        return setError(full ? C.limit : r.status === 0 ? C.offline : C.failed);
      }
      if (r.data.already_present) {
        // FR-6: a second save of the same idea to the same board changes nothing.
        return setError(C.already(boardName));
      }
      const itemId = r.data.item.id;
      let where = boardName;
      const trimmed = note.trim();
      if (liked.length > 0 || trimmed) {
        const p = await memberFetch(`/boards/${boardId}/items/${itemId}`, BoardItem, {
          method: 'PATCH',
          body: {
            ...(liked.length > 0 ? { liked_aspects: liked } : {}),
            ...(trimmed ? { item_note: trimmed } : {}),
          },
        });
        if (!p.ok) setSaid(p.status === 422 ? C.noteBlocked : C.extrasFailed);
      }
      if (open.section && inSection && roomType) {
        const f = await memberFetch(`/boards/${boardId}/sections/file-item`, FiledItem, {
          method: 'POST',
          body: { item_id: itemId, room_type: roomType },
        });
        if (f.ok) where = open.section.name;
      }
      setOpen(null);
      setSaved({ boardId, itemId, key: Date.now(), message: C.savedTo(where) });
    } finally {
      setBusy(false);
    }
  }

  async function undo() {
    if (!saved) return;
    const s = saved;
    setSaved(null);
    const r = await memberFetch(`/boards/${s.boardId}/items/${s.itemId}`, null, {
      method: 'DELETE',
    });
    setSaid(r.ok || r.status === 404 ? C.undone : C.undoFailed);
  }

  const toggle = (a: BoardLikedAspect) =>
    setLiked((cur) => (cur.includes(a) ? cur.filter((x) => x !== a) : [...cur, a]));
  const room = roomType ? ROOM_LABEL[roomType] : null;

  return (
    <div className={styles.save}>
      <button type="button" className={buttonClass('primary')} onClick={() => void start()}>
        {C.save}
      </button>
      <ActionToast
        message={saved?.message ?? null}
        messageKey={saved?.key ?? null}
        actionLabel={C.undo}
        onAction={() => void undo()}
        onDone={() => setSaved(null)}
        testId="save-idea-toast"
      />
      {saved && boardsPage ? (
        <Link href={`/boards/${saved.boardId}`} className={styles.open}>
          {C.openBoard}
        </Link>
      ) : null}
      <p role="status" className={`t-small ${styles.said}`}>
        {said}
      </p>
      <Sheet open={open !== null} title={C.sheetTitle} onClose={() => setOpen(null)}>
        {open ? (
          <form
            className={styles.form}
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            <p className="t-label">{title}</p>
            {open.boards.length > 0 ? (
              <div className={styles.field}>
                <label htmlFor={boardFieldId} className="t-label">
                  {C.saveTo}
                </label>
                <select
                  id={boardFieldId}
                  value={open.boardId ?? ''}
                  onChange={(e) => void chooseBoard(e.target.value)}
                >
                  {open.boards.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <p className="t-small">{C.firstBoardHint}</p>
            )}
            {open.section ? (
              <label className={styles.check}>
                <input
                  type="checkbox"
                  checked={inSection}
                  onChange={(e) => setInSection(e.target.checked)}
                />
                <span>
                  {open.section.isNew
                    ? C.createSection(open.section.name)
                    : `${C.inSection}: ${open.section.name}`}
                  <span className={`t-small ${styles.hint}`}>{C.sectionHint}</span>
                </span>
              </label>
            ) : room && sections && open.boards.length === 0 ? (
              <p className="t-small">{C.createSection(room)}</p>
            ) : null}
            <fieldset className={styles.field}>
              <legend className="t-label">{C.likeTitle}</legend>
              <div className={styles.chips}>
                {BOARD_LIKE_CHIPS.map((a) => (
                  <button
                    key={a}
                    type="button"
                    aria-pressed={liked.includes(a)}
                    className={styles.chip}
                    onClick={() => toggle(a)}
                  >
                    {C.like[a]}
                  </button>
                ))}
              </div>
            </fieldset>
            <div className={styles.field}>
              <label htmlFor={noteId} className="t-label">
                {C.note}
              </label>
              <textarea
                id={noteId}
                value={note}
                maxLength={NOTE_MAX}
                rows={3}
                onChange={(e) => setNote(e.target.value)}
              />
              <span className={`t-small ${styles.hint}`}>{C.noteCount(note.length, NOTE_MAX)}</span>
            </div>
            {error ? (
              <p role="alert" className="t-small">
                {error}
              </p>
            ) : null}
            <button type="submit" className={buttonClass('primary')} disabled={busy}>
              {busy ? C.saving : C.submit}
            </button>
          </form>
        ) : null}
      </Sheet>
    </div>
  );
}

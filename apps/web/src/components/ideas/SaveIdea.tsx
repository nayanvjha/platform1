'use client';

import {
  AddBoardItemResult,
  BOARD_LIKE_CHIPS,
  BoardDetail,
  BoardItem,
  BoardList,
  BoardSections,
  FiledItem,
  SaveSuggestion,
  SectionSuggestion,
  SharedWithMe,
  UUID_PATTERN,
  type BoardCard,
  type BoardLikedAspect,
  type RoomType,
} from '@tatva/contracts';
import { ROOM_LABEL, uuidV4 } from '@tatva/core';
import { buttonClass } from '@tatva/ui-web';
import { ActionToast } from '@tatva/ui-web/kit/ActionToast';
import { Sheet } from '@tatva/ui-web/kit/Sheet';
import Link from 'next/link';
import { useEffect, useId, useRef, useState } from 'react';
import { conceptProject, conceptShown } from '@/lib/concept-hint';
import { memberFetch } from '@/lib/member-api';
import { signInFor } from '@/lib/member-shell';
import { keepPendingSave, takePendingSave, type SaveDraft } from '@/lib/pending-save';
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
  /** FR-5: the first board and its room section, made in the same tap. */
  inFirstBoard: (section: string) => `My first board, in ${section}`,
  already: (board: string) => `Already saved here, on ${board}.`,
  /** FR-6: a repeat save offers to move the one that is there. */
  moveIt: 'Move it to another board',
  moveWhich: 'Move to which board?',
  move: 'Move',
  moving: 'Moving',
  movedTo: (board: string) => `Moved to ${board}.`,
  movedBack: (board: string) => `Moved back to ${board}.`,
  moveFailed: "Couldn't move it. Try again.",
  moveUndoFailed: "Couldn't undo that. You can change it on the board.",
  /** PT-05 FR-1: other people's boards this member may add to. */
  yourBoards: 'Your boards',
  shared: 'Boards shared with you',
  sharedBoard: (name: string, owner: string) => `${name}, ${owner}'s board`,
  sharedLine: 'Everyone on this board will see it, with your name.',
  sharedGone: 'You can no longer add to this board.',
  /** FR-9: once per board, after its fifth thing. */
  concept: 'Ready to turn these into a concept?',
  extrasFailed: "Saved, but couldn't keep what you liked or your note. Try again from the board.",
  undo: 'Undo',
  undone: 'Removed. Nothing is saved.',
  undoFailed: "Couldn't undo. Remove it from the board.",
  openBoard: 'Open board',
} as const;
const C = SAVE_IDEA_COPY;
const NOTE_MAX = 280;

type Section = { name: string; isNew: boolean };
type SharedBoard = SharedWithMe['data'][number];
type Open = {
  boards: BoardCard[];
  shared: SharedBoard[];
  /** Null: the member has no board, so saving makes the first one. */
  boardId: string | null;
  section: Section | null;
};
type Saved = {
  boardId: string;
  itemId: string;
  key: number;
  message: string;
  /** Someone else's board: what this member added is taken off by its own route. */
  shared: boolean;
  /** Set after a move: Undo puts it back here, in the place it had in its section. */
  from?: { id: string; name: string; place: Place | null };
};
type Place = { section_id: string; before_item_id?: string };
type Already = { boardId: string; boardName: string; itemId: string };
type Wanted = { liked: BoardLikedAspect[]; note: string; inSection: boolean };
type Result =
  | { kind: 'signed_out' }
  | { kind: 'error'; message: string }
  | { kind: 'already'; already: Already | null; message: string }
  | { kind: 'saved'; saved: Saved; count: number; warning: string };

const patchBoard = (boardId: string, itemId: string, to: string) =>
  memberFetch(`/boards/${boardId}/items/${itemId}`, BoardItem, {
    method: 'PATCH',
    body: { move_to_board_id: to },
  });
/** Where an item sits on its board, read before a move so that Undo can put it back there. */
async function readPlace(boardId: string, itemId: string): Promise<Place | null> {
  const r = await memberFetch(`/boards/${boardId}/sections`, BoardSections);
  const s = r.ok ? r.data.sections.find((x) => x.item_ids.includes(itemId)) : undefined;
  if (!s) return null;
  const next = s.item_ids[s.item_ids.indexOf(itemId) + 1];
  return { section_id: s.id, ...(next ? { before_item_id: next } : {}) };
}
/** Puts a returned item where `readPlace` found it, at the section's end if its neighbour has gone. */
async function putBack(boardId: string, itemId: string, place: Place): Promise<void> {
  const to = (body: Place) =>
    memberFetch(`/boards/${boardId}/items/move`, BoardSections, {
      method: 'POST',
      body: { item_ids: [itemId], ...body },
    });
  const r = await to(place);
  if (!r.ok && place.before_item_id) await to({ section_id: place.section_id });
}
/**
 * FR-1: the project the page was opened for (`?project=`), whose board is proposed first. Read when
 * it is needed: this page is drawn on the server, and the address is the browser's.
 */
const pageProject = (): string | null => {
  const asked = new URLSearchParams(window.location.search).get('project');
  return asked && UUID_PATTERN.test(asked) ? asked : null;
};
/** The item a 409 BOARD_ITEM_EXISTS names, so it can be moved. */
const existingItem = (details: Record<string, unknown>): string | null => {
  const item = details.item as { id?: unknown } | null | undefined;
  return typeof item?.id === 'string' ? item.id : null;
};
/**
 * PT-04 FR-8 (`mvx_save_v2`, web sign-in): "Save to a board" on the web idea page. The sheet has
 * the phone's fields: the board (the suggested one first), the room section, what was liked and a
 * note. Signed out, it goes to sign-in and comes back to this idea, where the save is done without
 * another tap (UX-06 FR-8). Offline it refuses (FR-7). After the save: "Saved to Kitchen." with
 * Undo (DELETE within the toast's time) and Open board. A repeat save offers to move the one there.
 */
export function SaveIdea({
  ideaId,
  libraryDesign = false,
  title,
  roomType,
  sections,
  boardsPage,
  sharedBoards = false,
  concept = false,
}: {
  ideaId: string;
  /** PT-07: `ideaId` is a library design (its Studio design id), saved as one. Signed in only. */
  libraryDesign?: boolean;
  title: string;
  roomType: RoomType | null;
  /** `smc_board_sections` with `mvx_save_v2`: propose and file into the room's section. */
  sections: boolean;
  /** `/boards` exists on the web (PT-05), so "Open board" can link there. */
  boardsPage: boolean;
  /** PT-05 (`mvx_board_collab`): boards shared with this member as an editor are offered too. */
  sharedBoards?: boolean;
  /** PT-04 FR-9 (`smc_journey` and the project record): the line after a board's fifth thing. */
  concept?: boolean;
}) {
  const [open, setOpen] = useState<Open | null>(null);
  const [liked, setLiked] = useState<BoardLikedAspect[]>([]);
  const [note, setNote] = useState('');
  const [inSection, setInSection] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [said, setSaid] = useState('');
  const [saved, setSaved] = useState<Saved | null>(null);
  const [already, setAlready] = useState<Already | null>(null);
  const [moveTo, setMoveTo] = useState<string | null>(null);
  const [conceptIn, setConceptIn] = useState<string | null>(null);
  const [finishing, setFinishing] = useState(false);
  const saveKey = useRef<string>(uuidV4());
  const alreadyLine = useRef<HTMLParagraphElement>(null);
  const moveField = useRef<HTMLSelectElement>(null);
  const noteId = useId();
  const boardFieldId = useId();
  const moveFieldId = useId();

  const offline = () => typeof navigator !== 'undefined' && navigator.onLine === false;

  /** FR-8: the save waits in this tab while the visitor signs in, then is done on this page. */
  function toSignIn(draft?: SaveDraft) {
    // A library design has no idea page to return to, and its search is not kept: back to search.
    if (libraryDesign) return window.location.assign(signInFor('/search'));
    keepPendingSave(ideaId, draft);
    const project = pageProject();
    window.location.assign(
      signInFor(`/ideas/${ideaId}${project ? `?project=${encodeURIComponent(project)}` : ''}`),
    );
  }

  async function proposeSection(boardId: string | null): Promise<Section | null> {
    if (!sections || !roomType || !boardId) return null;
    const s = await memberFetch(
      `/boards/${boardId}/sections/suggest?room_type=${encodeURIComponent(roomType)}`,
      SectionSuggestion,
    );
    if (!s.ok) return null;
    if (s.data.section) return { name: s.data.section.name, isNew: false };
    return s.data.create_name ? { name: s.data.create_name, isNew: true } : null;
  }

  /** The member's boards with the one to propose, or why there are none to show. */
  async function readBoards(): Promise<Open | 'signed_out' | { problem: string }> {
    const project = pageProject();
    const asked = new URLSearchParams({
      ...(roomType ? { room_type: roomType } : {}),
      ...(project ? { project_id: project } : {}),
    }).toString();
    const q = asked ? `?${asked}` : '';
    const [list, hint, others] = await Promise.all([
      memberFetch('/boards?limit=50', BoardList),
      memberFetch(`/boards/suggestion${q}`, SaveSuggestion),
      sharedBoards ? memberFetch('/boards/shared-with-me', SharedWithMe) : null,
    ]);
    if (list.status === 401 || hint.status === 401) return 'signed_out';
    if (!list.ok) return { problem: list.status === 0 ? C.offline : C.loadFailed };
    const boards = list.data.data;
    const suggested = hint.ok ? hint.data.board_id : null;
    const boardId = boards.find((b) => b.id === suggested)?.id ?? boards[0]?.id ?? null;
    return {
      boards,
      // The member's own boards are the sheet: shared ones that cannot be read are left out.
      shared: others?.ok ? others.data.data.filter((b) => b.role === 'editor') : [],
      boardId,
      section: await proposeSection(boardId),
    };
  }

  async function start(draft?: SaveDraft) {
    setSaid('');
    setError('');
    setAlready(null);
    if (offline()) return setSaid(C.offline);
    const read = await readBoards();
    if (read === 'signed_out') return draft ? undefined : toSignIn();
    if ('problem' in read) return setSaid(read.problem);
    // The board picked before the sign-in, while this member may still save to it.
    const picked = draft?.boardId ?? null;
    const kept =
      picked !== null &&
      picked !== read.boardId &&
      (read.boards.some((b) => b.id === picked) || read.shared.some((b) => b.board_id === picked));
    const shown = kept ? { ...read, boardId: picked, section: await proposeSection(picked) } : read;
    setLiked(draft?.liked ?? []);
    setNote(draft?.note ?? '');
    setInSection(draft?.inSection ?? true);
    saveKey.current = uuidV4();
    setOpen(shown);
  }

  async function chooseBoard(boardId: string) {
    if (!open) return;
    setError('');
    setAlready(null);
    // The key belongs to one request: another board is a new one.
    saveKey.current = uuidV4();
    setOpen({ ...open, boardId: boardId || null, section: null });
    const section = await proposeSection(boardId || null);
    setOpen((cur) => (cur && cur.boardId === (boardId || null) ? { ...cur, section } : cur));
  }

  /** The save itself, from the sheet or straight after the sign-in. */
  async function save(from: Open, wanted: Wanted): Promise<Result> {
    const shared = from.shared.find((b) => b.board_id === from.boardId);
    const own = from.boards.find((b) => b.id === from.boardId);
    let boardId = from.boardId;
    let boardName = shared?.name ?? own?.name ?? '';
    const made = !boardId;
    if (!boardId) {
      // FR-5: no board yet, so the first one is made in the same tap.
      const board = await memberFetch('/boards', BoardDetail, {
        method: 'POST',
        body: { name: C.firstBoard, ...(roomType ? { room_type: roomType } : {}) },
        // The server takes a UUID and keeps it per route, so both writes carry the same one.
        headers: { 'Idempotency-Key': saveKey.current },
      });
      if (board.status === 401) return { kind: 'signed_out' };
      if (!board.ok) return { kind: 'error', message: board.status === 0 ? C.offline : C.failed };
      boardId = board.data.id;
      boardName = board.data.name;
    }
    const r = await memberFetch(
      `/boards/${boardId}/${shared ? 'member-items' : 'items'}`,
      AddBoardItemResult,
      {
        method: 'POST',
        body: libraryDesign
          ? { kind: 'library_design', design_id: ideaId }
          : { kind: 'idea', portfolio_image_id: ideaId },
        headers: { 'Idempotency-Key': saveKey.current },
      },
    );
    if (r.status === 401) return { kind: 'signed_out' };
    const there = r.ok
      ? r.data.already_present
        ? r.data.item.id
        : undefined
      : r.code === 'BOARD_ITEM_EXISTS'
        ? existingItem(r.details)
        : undefined;
    if (there !== undefined) {
      // FR-6: a second save of the same idea to the same board changes nothing.
      return {
        kind: 'already',
        already: there && !shared ? { boardId, boardName, itemId: there } : null,
        message: C.already(boardName),
      };
    }
    if (!r.ok) {
      const message =
        r.code === 'BOARD_ITEM_LIMIT_REACHED'
          ? C.limit
          : r.status === 0
            ? C.offline
            : shared && (r.status === 403 || r.code === 'BOARD_NOT_FOUND')
              ? C.sharedGone
              : C.failed;
      return { kind: 'error', message };
    }
    const itemId = r.data.item.id;
    let warning = '';
    const trimmed = wanted.note.trim();
    // What was liked and the note are the owner's to write, so a shared board has neither.
    if (!shared && (wanted.liked.length > 0 || trimmed)) {
      const p = await memberFetch(`/boards/${boardId}/items/${itemId}`, BoardItem, {
        method: 'PATCH',
        body: {
          ...(wanted.liked.length > 0 ? { liked_aspects: wanted.liked } : {}),
          ...(trimmed ? { item_note: trimmed } : {}),
        },
      });
      if (!p.ok) warning = p.status === 422 ? C.noteBlocked : C.extrasFailed;
    }
    let where = boardName;
    // FR-5: a board just made gets the room's section in the same tap, as the sheet says.
    if (roomType && sections && (made || (from.section && wanted.inSection))) {
      const f = await memberFetch(`/boards/${boardId}/sections/file-item`, FiledItem, {
        method: 'POST',
        body: { item_id: itemId, room_type: roomType },
      });
      if (f.ok) where = made ? C.inFirstBoard(f.data.section.name) : f.data.section.name;
    }
    return {
      kind: 'saved',
      saved: {
        boardId,
        itemId,
        key: Date.now(),
        message: C.savedTo(where),
        shared: shared !== undefined,
      },
      count: (own?.item_count ?? 0) + 1,
      warning,
    };
  }

  function showSaved(r: Extract<Result, { kind: 'saved' }>) {
    setSaid(r.warning);
    setConceptIn(null);
    setSaved(r.saved);
    if (!concept || r.saved.shared) return;
    void conceptProject(r.saved.boardId, r.count).then((projectId) => {
      if (!projectId) return;
      conceptShown(r.saved.boardId);
      setConceptIn(projectId);
    });
  }

  async function submit() {
    if (!open) return;
    setError('');
    if (offline()) return setError(C.offline);
    setBusy(true);
    try {
      const r = await save(open, { liked, note, inSection });
      // Always with the sheet's choices: a save done unseen could go to another board.
      if (r.kind === 'signed_out')
        return toSignIn({ liked, note, boardId: open.boardId, inSection });
      if (r.kind === 'error') return setError(r.message);
      if (r.kind === 'already') {
        setMoveTo(null);
        if (r.already) return setAlready(r.already);
        return setError(r.message);
      }
      setOpen(null);
      showSaved(r);
    } finally {
      setBusy(false);
    }
  }

  // FR-8: back from the sign-in, the save the visitor pressed is done here, once, as the one-tap
  // save: the suggested board and the room's section. Still signed out, it is dropped.
  const finish = useRef<() => Promise<void>>(async () => {});
  useEffect(() => {
    finish.current = async () => {
      const pending = takePendingSave(ideaId);
      if (!pending) return;
      if (pending.draft) return start(pending.draft);
      if (offline()) return setSaid(C.offline);
      setFinishing(true);
      try {
        saveKey.current = uuidV4();
        const read = await readBoards();
        if (read === 'signed_out') return;
        if ('problem' in read) return setSaid(read.problem);
        const r = await save(read, { liked: [], note: '', inSection: true });
        if (r.kind === 'saved') showSaved(r);
        else if (r.kind !== 'signed_out') setSaid(r.message);
      } finally {
        setFinishing(false);
      }
    };
  });
  useEffect(() => {
    void finish.current();
  }, [ideaId]);

  useEffect(() => {
    if (already) alreadyLine.current?.focus();
  }, [already]);
  const choosing = moveTo !== null;
  useEffect(() => {
    if (choosing) moveField.current?.focus();
  }, [choosing]);

  /** FR-6: the item already saved goes to another of the member's own boards. */
  async function moveItem() {
    if (!open || !already || !moveTo) return;
    const to = open.boards.find((b) => b.id === moveTo);
    if (!to) return;
    setError('');
    if (offline()) return setError(C.offline);
    setBusy(true);
    const place = sections ? await readPlace(already.boardId, already.itemId) : null;
    const r = await patchBoard(already.boardId, already.itemId, to.id);
    setBusy(false);
    if (r.status === 401) return toSignIn({ liked, note, boardId: already.boardId, inSection });
    if (!r.ok) {
      return setError(
        r.code === 'BOARD_ITEM_EXISTS'
          ? C.already(to.name)
          : r.code === 'BOARD_ITEM_LIMIT_REACHED'
            ? C.limit
            : r.status === 0
              ? C.offline
              : C.moveFailed,
      );
    }
    setOpen(null);
    setSaid('');
    setConceptIn(null);
    setSaved({
      boardId: to.id,
      itemId: already.itemId,
      key: Date.now(),
      message: C.movedTo(to.name),
      shared: false,
      from: { id: already.boardId, name: already.boardName, place },
    });
  }

  async function undo() {
    if (!saved) return;
    const s = saved;
    setSaved(null);
    setConceptIn(null);
    if (s.from) {
      const back = await patchBoard(s.boardId, s.itemId, s.from.id);
      if (back.ok && s.from.place) await putBack(s.from.id, s.itemId, s.from.place);
      return setSaid(back.ok ? C.movedBack(s.from.name) : C.moveUndoFailed);
    }
    const r = await memberFetch(
      `/boards/${s.boardId}/${s.shared ? 'member-items' : 'items'}/${s.itemId}`,
      null,
      { method: 'DELETE' },
    );
    setSaid(r.ok || r.status === 404 ? C.undone : C.undoFailed);
  }

  const toggle = (a: BoardLikedAspect) =>
    setLiked((cur) => (cur.includes(a) ? cur.filter((x) => x !== a) : [...cur, a]));
  const room = roomType ? ROOM_LABEL[roomType] : null;
  const sharedChoice = open?.shared.find((b) => b.board_id === open.boardId);
  const elsewhere = open && already ? open.boards.filter((b) => b.id !== already.boardId) : [];
  const ownOptions = open ? (
    open.boards.length > 0 ? (
      open.boards.map((b) => (
        <option key={b.id} value={b.id}>
          {b.name}
        </option>
      ))
    ) : (
      <option value="">{C.firstBoard}</option>
    )
  ) : null;

  return (
    <div className={styles.save}>
      <button
        type="button"
        className={buttonClass('primary')}
        disabled={finishing}
        onClick={() => void start()}
      >
        {finishing ? C.saving : C.save}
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
      {conceptIn ? (
        <Link href={`/projects/${conceptIn}`} className={styles.open}>
          {C.concept}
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
            {open.boards.length > 0 || open.shared.length > 0 ? (
              <div className={styles.field}>
                <label htmlFor={boardFieldId} className="t-label">
                  {C.saveTo}
                </label>
                <select
                  id={boardFieldId}
                  value={open.boardId ?? ''}
                  onChange={(e) => void chooseBoard(e.target.value)}
                >
                  {open.shared.length > 0 ? (
                    <>
                      <optgroup label={C.yourBoards}>{ownOptions}</optgroup>
                      <optgroup label={C.shared}>
                        {open.shared.map((b) => (
                          <option key={b.board_id} value={b.board_id}>
                            {C.sharedBoard(b.name, b.owner_name)}
                          </option>
                        ))}
                      </optgroup>
                    </>
                  ) : (
                    ownOptions
                  )}
                </select>
                {sharedChoice ? (
                  <span className={`t-small ${styles.hint}`}>{C.sharedLine}</span>
                ) : null}
              </div>
            ) : null}
            {open.boardId ? null : <p className="t-small">{C.firstBoardHint}</p>}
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
            ) : room && sections && !open.boardId ? (
              <p className="t-small">{C.createSection(room)}</p>
            ) : null}
            {sharedChoice ? null : (
              <>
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
                  <span className={`t-small ${styles.hint}`}>
                    {C.noteCount(note.length, NOTE_MAX)}
                  </span>
                </div>
              </>
            )}
            {error ? (
              <p role="alert" className="t-small">
                {error}
              </p>
            ) : null}
            {already ? (
              <div className={styles.field}>
                <p ref={alreadyLine} tabIndex={-1} role="alert" className="t-small">
                  {C.already(already.boardName)}
                </p>
                {elsewhere.length === 0 ? null : moveTo === null ? (
                  <button
                    type="button"
                    className={buttonClass('secondary')}
                    onClick={() => setMoveTo(elsewhere[0]!.id)}
                  >
                    {C.moveIt}
                  </button>
                ) : (
                  <>
                    <label htmlFor={moveFieldId} className="t-label">
                      {C.moveWhich}
                    </label>
                    <select
                      ref={moveField}
                      id={moveFieldId}
                      value={moveTo}
                      onChange={(e) => {
                        setError('');
                        setMoveTo(e.target.value);
                      }}
                    >
                      {elsewhere.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className={buttonClass('primary')}
                      disabled={busy}
                      onClick={() => void moveItem()}
                    >
                      {busy ? C.moving : C.move}
                    </button>
                  </>
                )}
              </div>
            ) : (
              <button type="submit" className={buttonClass('primary')} disabled={busy}>
                {busy ? C.saving : C.submit}
              </button>
            )}
          </form>
        ) : null}
      </Sheet>
    </div>
  );
}

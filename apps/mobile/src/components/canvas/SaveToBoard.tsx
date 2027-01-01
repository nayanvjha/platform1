import { RoomType, type BoardCard as BoardCardData, type BoardLikedAspect } from '@tatva/contracts';
import { IdempotencyKeys, ROOM_LABEL, uuidV4 } from '@tatva/core';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { conceptHintDue, conceptHintShown } from '@/lib/concept-hint';
import { featureOn, useFeatureSnapshot } from '@/lib/features';
import { currentProjectId } from '@/lib/latest-project';
import { pendingSave } from '@/lib/pending-save';
import { spineApi, spineOn } from '@/lib/project-spine';
import { useSavedIdeas } from '@/lib/saved-ideas';
import {
  boardProblemOf,
  boardsApi,
  coverOf,
  findIdeaItem,
  findLibraryItem,
  findProductItem,
  forgetBoard,
  fetchBoardLimits,
  knownBoardLimits,
  learnBoardLimit,
  loadBoardList,
} from '@/lib/boards';
import { SharedBoardRows } from '../boards/SharedBoardRows';
import { signInFlow } from '@/lib/sign-in-flow';
import { useToast } from '../Overlays';
import { useOffline } from '../States';
import { COPY, fmt } from './copy';
import {
  SaveSheet,
  type BoardOption,
  type SaveSheetProject,
  type SaveSheetResult,
  type SuggestionReason,
} from './SaveSheet';
import { track } from '@/lib/analytics';

/**
 * What is being saved: a photo by its portfolio image id, or (TC-15, D-EV-02) a library design by
 * its design id; and the room for the suggestion.
 */
export interface SaveTarget {
  portfolioImageId?: string;
  libraryDesignId?: string;
  /** EC-019 (D-EC-1902): a catalogue product by its id. */
  productId?: string;
  /** AI-09 (FR-4): the product was found with "Shop the look". */
  source?: 'shop_the_look';
  roomType: RoomType | null;
  /** The photo's URL, for the sheet's head thumbnail; a save fills it in when absent. */
  imageUrl?: string | null;
  title?: string | null;
}

/** Options for the hook; all optional so every caller of `useSaveToBoard(returnTo)` still fits. */
export interface SaveToBoardOptions {
  /**
   * The action on the toast after the sheet closes: "Change" reopens the sheet (from a tile
   * bookmark, the default), "See board" opens the board (from C-02 Save). PROPOSED on the sheet.
   */
  toastAction?: 'change' | 'see_board';
  /** The screen shows many ideas: read which ones are already on the member's boards. */
  knowsSaved?: boolean;
}

export const ROOM_OPTIONS = RoomType.options.map((value) => ({ value, label: ROOM_LABEL[value] }));

/** The id the sheet tracks a target by: the design id for a library design, else the photo id. */
const keyOf = (t: SaveTarget): string =>
  t.productId ?? t.libraryDesignId ?? t.portfolioImageId ?? '';

/** The `POST /boards/{id}/items` body for a target. */
export const itemBody = (t: SaveTarget) =>
  t.productId
    ? {
        kind: 'product' as const,
        product_id: t.productId,
        ...(t.source ? { source: t.source } : {}),
      }
    : t.libraryDesignId
      ? { kind: 'library_design' as const, design_id: t.libraryDesignId }
      : { kind: 'idea' as const, portfolio_image_id: keyOf(t) };

const without = (s: ReadonlySet<string>, id: string) => {
  const next = new Set(s);
  next.delete(id);
  return next;
};

/**
 * C-04 wired for the feed, C-02 and H-34 (MB-3 T14, OD-18, tatva-canvas C-04): one tap saves the
 * photo to the suggested board (same room, else the last used) unless it is already on a board,
 * and the sheet says where. Each board is a checkbox row: checking adds the photo there too,
 * unchecking removes it (`DELETE /boards/{id}/items/{item}`; an item saved before this visit is
 * found by reading that board). With no boards the sheet opens on the create form, prefilled from
 * the project's room. On close a Toast says where it went ("Saved to Our bedroom" with "Change",
 * 4,000 ms), or "Removed from Our bedroom" with "Undo" when the last board was unchecked. Offline
 * the sheet does not open: a Toast says "You need to be online to save. Your place is kept." and nothing is queued. A
 * guest is sent to sign-in and comes back to `returnTo`, where the save they asked for is done
 * (UX-06 FR-8). The screen calls `open(target)`; the
 * sheet is `sheet`; `saved` holds the photos saved somewhere, for the filled bookmark.
 *
 * PT-04 (`mvx_save_v2`): a board of the project the member is working on is suggested first (FR-1);
 * with no boards, "My first board" is made in the same tap (FR-5); the toast offers Undo and "See
 * board" (FR-6); a photo that was already there can be moved to another board (FR-6); and a full
 * board says so and opens to remove items (FR-10).
 */
export function useSaveToBoard(
  returnTo: string,
  options: SaveToBoardOptions = {},
): {
  /**
   * SMC-26 "Use in project": with `forProject` nothing is saved by opening the sheet. The project
   * (when there is one to choose) is already picked, and the member taps the board.
   */
  open: (target: SaveTarget, forProject?: { id: string | null }) => void;
  sheet: ReactNode;
  saved: ReadonlySet<string>;
} {
  const { state } = useAuth();
  const guest = state.kind !== 'signed_in';
  // Design parity P1.3: the project row only while the project spine is on (MVP-T15's rows). The
  // features as the app last read them (the tabs read them at launch); the sheet never asks again.
  const snapshot = useFeatureSnapshot();
  const spine = spineOn(snapshot) && !guest;
  // PT-04: the room section row, only with both switches on (the section routes 404 otherwise).
  const v2 = !guest && featureOn(snapshot, 'mvx_save_v2');
  const saveV2 = v2 && featureOn(snapshot, 'smc_board_sections');
  const offline = useOffline();
  const toast = useToast();
  const keys = useRef(new IdempotencyKeys());
  const [visible, setVisible] = useState(false);
  const [target, setTarget] = useState<SaveTarget | null>(null);
  const [boards, setBoards] = useState<BoardCardData[]>([]);
  const [loading, setLoading] = useState(false);
  const [savedIn, setSavedInState] = useState<Set<string>>(new Set());
  // Mirror of `savedIn` for writes that finish out of order (two quick unsaves): each one reads
  // the latest set, not the one its render captured.
  const savedInRef = useRef<Set<string>>(new Set());
  const setSavedIn = (next: Set<string>) => {
    savedInRef.current = next;
    setSavedInState(next);
  };
  // Item ids of this photo per board, learnt from saves or looked up for an unsave.
  const itemIds = useRef(new Map<string, string>());
  const [pending, setPending] = useState<Set<string>>(new Set());
  const [suggested, setSuggested] = useState<string | null>(null);
  const [reason, setReason] = useState<SuggestionReason>(null);
  const [result, setResult] = useState<SaveSheetResult>(null);
  const [lastBoard, setLastBoard] = useState<string | null>(null);
  const [removedFrom, setRemovedFrom] = useState<string | null>(null);
  const [created, setCreated] = useState<{ id: string; name: string } | null>(null);
  const [changed, setChanged] = useState(false);
  const [saveKey, setSaveKey] = useState(0);
  const [creating, setCreating] = useState(false);
  const [limit, setLimit] = useState<number | undefined>(undefined);
  const [lastAction, setLastAction] = useState<(() => void) | null>(null);
  const { saved, mark } = useSavedIdeas(!!options.knowsSaved && !guest);
  // Boards that refused this photo with BOARD_ITEM_LIMIT_REACHED, with the limit they stated.
  const [fullAt, setFullAt] = useState<ReadonlyMap<string, number>>(new Map());
  // Design parity P1.3: the projects the member can edit, the chosen one and its board ids.
  const [projects, setProjects] = useState<SaveSheetProject[]>([]);
  const [projectId, setProjectId] = useState<string | null>(null);
  const [projectBoards, setProjectBoards] = useState<ReadonlySet<string> | null>(null);
  const [projectFailed, setProjectFailed] = useState(false);
  const projectRead = useRef(0);
  // Design parity P1.3: what the member likes about it and the note, written on close.
  const [liked, setLiked] = useState<BoardLikedAspect[]>([]);
  const [note, setNote] = useState('');
  const [likesDirty, setLikesDirty] = useState(false);
  // PT-04: the room section proposed for the board just saved to, and whether to file it there.
  const [section, setSection] = useState<{ boardId: string; name: string; isNew: boolean } | null>(
    null,
  );
  const [sectionOn, setSectionOn] = useState(true);
  const sectionRead = useRef(0);
  // PT-04 FR-9: the board just saved to whose "Ready to turn these into a concept?" is due.
  const conceptFor = useRef<string | null>(null);

  // PT-04 FR-6: the boards this visit added it to, and a move made instead; Undo takes these back.
  const [addedNow, setAddedNow] = useState<ReadonlySet<string>>(new Set());
  const [moved, setMoved] = useState<{ from: string; to: string } | null>(null);
  // PT-04 FR-5: "My first board" was made by this save.
  const [madeFirst, setMadeFirst] = useState(false);
  // PT-04 FR-10: the board that could not take it.
  const [fullBoard, setFullBoard] = useState<string | null>(null);

  const bump = (boardId: string, by: 1 | -1) =>
    setBoards((bs) =>
      bs.map((b) => (b.id === boardId ? { ...b, item_count: Math.max(0, b.item_count + by) } : b)),
    );

  function fail(err: unknown, retry: () => void, boardId?: string) {
    const p = boardProblemOf(err);
    if (p.kind === 'source_unavailable' || p.kind === 'not_found') setResult('gone');
    else if (p.kind === 'duplicate') setResult('duplicate');
    else if (p.kind === 'board_limit') {
      learnBoardLimit('boards', p.limit);
      setLimit(p.limit || knownBoardLimits().boards || boards.length);
    } else if (p.kind === 'item_limit' && boardId) {
      // C-04 "Board full": the row turns into "Full ({n} items)", disabled; not a failed save.
      learnBoardLimit('items', p.limit);
      const n =
        p.limit ||
        knownBoardLimits().items ||
        boards.find((b) => b.id === boardId)?.item_count ||
        0;
      setFullAt((m) => new Map(m).set(boardId, n));
      setFullBoard(boardId);
    } else {
      setLastAction(() => retry);
      setResult('error');
    }
  }

  const busy = (boardId: string, on: boolean) =>
    setPending((s) => (on ? new Set(s).add(boardId) : without(s, boardId)));

  /** `held`: the board's count before this save, when the caller's list is newer than this render's. */
  async function saveTo(t: SaveTarget, boardId: string, held?: number) {
    const action = `save:${keyOf(t)}:${boardId}`;
    busy(boardId, true);
    try {
      const r = await boardsApi.addItem(
        boardId,
        itemBody(t),
        keys.current.keyFor(action),
        t.productId ? 'EC-P-04' : 'H-34',
      );
      keys.current.release(action);
      itemIds.current.set(boardId, r.item.id);
      const url = r.item.idea?.image.url;
      if (url && !t.imageUrl) setTarget((cur) => (cur ? { ...cur, imageUrl: url } : cur));
      setResult(r.already_present ? 'duplicate' : 'saved');
      // C-04 "Created inline": the row's count follows the save ("Bedroom, 1 item").
      if (!r.already_present && !savedInRef.current.has(boardId)) bump(boardId, 1);
      if (!r.already_present && !t.libraryDesignId && !t.productId) {
        // MB-7 (21/12 M-03): the photo id and whether the suggested board took it; no names. A
        // library design is counted by the server's `board_item_added` (TC-15).
        track(
          'idea_saved',
          { idea_id: keyOf(t), board_was_suggested: boardId === suggested },
          'C-04',
        );
      }
      if (!r.already_present) setAddedNow((s) => new Set(s).add(boardId));
      setFullBoard(null);
      if (!r.already_present && saveV2) {
        const count = (held ?? boards.find((b) => b.id === boardId)?.item_count ?? 0) + 1;
        void conceptHintDue(snapshot, boardId, count).then((due) => {
          if (due) conceptFor.current = boardId;
        });
      }
      if (!r.already_present && saveV2 && t.roomType && !t.productId) {
        void proposeSection(boardId, t.roomType);
      }
      setLastBoard(boardId);
      setChanged(true);
      setSavedIn(new Set(savedInRef.current).add(boardId));
      mark(keyOf(t), true);
      forgetBoard(boardId);
      setSaveKey((k) => k + 1);
    } catch (err) {
      fail(err, () => void saveTo(t, boardId), boardId);
    } finally {
      busy(boardId, false);
    }
  }

  /** PT-04 (FR-1, FR-4): the room's section on that board, or the one the save will make. */
  async function proposeSection(boardId: string, roomType: RoomType) {
    const read = ++sectionRead.current;
    try {
      const s = await boardsApi.sectionSuggestion(boardId, roomType);
      if (read !== sectionRead.current) return;
      setSection(
        s.section
          ? { boardId, name: s.section.name, isNew: false }
          : s.create_name
            ? { boardId, name: s.create_name, isNew: true }
            : null,
      );
    } catch {
      // Not shown: the item stays unsorted, as before PT-04.
      if (read === sectionRead.current) setSection(null);
    }
  }

  /** PT-04: files the saved item in the room's section when the sheet closes. */
  async function fileSection(t: SaveTarget, boardId: string, roomType: RoomType) {
    try {
      const itemId = await itemIdOn(t, boardId);
      if (itemId) await boardsApi.fileInRoom(boardId, itemId, roomType);
    } catch {
      toast(COPY['C04.sectionFailed']);
    }
  }

  /** This target's item on one board: learnt from a save, else read from the board. */
  async function itemIdOn(t: SaveTarget, boardId: string): Promise<string | undefined> {
    const known = itemIds.current.get(boardId);
    if (known) return known;
    const found = t.productId
      ? (await findProductItem(boardId, t.productId))?.id
      : t.libraryDesignId
        ? (await findLibraryItem(boardId, t.libraryDesignId))?.id
        : (await findIdeaItem(boardId, keyOf(t)))?.id;
    if (found) itemIds.current.set(boardId, found);
    return found;
  }

  /** Design parity P1.3: an item saved before this visit shows its likes and note again. */
  async function prefillLikes(t: SaveTarget, boardId: string) {
    try {
      const itemId = await itemIdOn(t, boardId);
      if (!itemId) return;
      const [l, extras] = await Promise.all([boardsApi.likes(boardId), boardsApi.extras(boardId)]);
      setLiked([...(l.likes.find((x) => x.item_id === itemId)?.aspects ?? [])]);
      setNote(extras.notes.find((n) => n.item_id === itemId)?.note ?? '');
    } catch {
      // Not shown: the chips start empty, as for a new save.
    }
  }

  /**
   * Design parity P1.3: the likes and note go on every board item of this target (an idea may
   * sit on several boards; each is the same idea saved for the same reasons). Written once on
   * close; a refused note or a failed write says so in a toast.
   */
  async function writeLikes(t: SaveTarget, boardIds: readonly string[]) {
    try {
      for (const boardId of boardIds) {
        const itemId = await itemIdOn(t, boardId);
        if (!itemId) continue;
        await boardsApi.updateItem(boardId, itemId, {
          liked_aspects: liked,
          item_note: note.trim() || null,
        });
      }
    } catch (err) {
      toast(
        err instanceof ApiError && err.code === 'BLOCKED_TEXT'
          ? COPY['C04.noteBlocked']
          : COPY['C04.likesFailed'],
      );
    }
  }

  /** Design parity P1.3: a project chosen (its board ids read) or none ("Keep it loose"). */
  function selectProject(id: string | null) {
    const read = ++projectRead.current;
    setProjectId(id);
    setProjectFailed(false);
    setProjectBoards(null);
    if (!id) return;
    spineApi.assets(id, 'kind=board&limit=60').then(
      (list) => {
        if (read !== projectRead.current) return;
        setProjectBoards(
          new Set(list.data.map((a) => a.ref_id).filter((v): v is string => v !== null)),
        );
      },
      () => {
        if (read === projectRead.current) setProjectFailed(true);
      },
    );
  }

  async function unsaveFrom(t: SaveTarget, boardId: string) {
    busy(boardId, true);
    try {
      const itemId = await itemIdOn(t, boardId);
      // Already gone from that board (another device): only the row needs to follow.
      if (itemId) {
        try {
          await boardsApi.removeItem(boardId, itemId);
        } catch (err) {
          // A 404 means it was already removed (another device): the unsave stands.
          if (!(err instanceof ApiError && err.status === 404)) throw err;
        }
      }
      itemIds.current.delete(boardId);
      setAddedNow((s) => without(s, boardId));
      setSection((s) => (s?.boardId === boardId ? null : s));
      if (itemId && savedInRef.current.has(boardId)) bump(boardId, -1);
      forgetBoard(boardId);
      setChanged(true);
      setRemovedFrom(boardId);
      const next = without(savedInRef.current, boardId);
      setSavedIn(next);
      setResult(next.size === 0 ? 'removed' : 'saved');
      if (next.size === 0) mark(keyOf(t), false);
    } catch (err) {
      fail(err, () => void unsaveFrom(t, boardId));
    } finally {
      busy(boardId, false);
    }
  }

  /** PT-04 FR-6: a repeat goes to another board instead, with its note and likes. */
  async function moveTo(t: SaveTarget, from: string, to: string) {
    busy(to, true);
    try {
      const itemId = await itemIdOn(t, from);
      if (!itemId) {
        // Gone from that board since (another device): it is simply saved to the other one.
        setSavedIn(without(savedInRef.current, from));
        await saveTo(t, to);
        return;
      }
      await boardsApi.updateItem(from, itemId, { move_to_board_id: to });
      itemIds.current.delete(from);
      itemIds.current.set(to, itemId);
      bump(from, -1);
      bump(to, 1);
      forgetBoard(from);
      forgetBoard(to);
      setSavedIn(new Set(without(savedInRef.current, from)).add(to));
      setMoved({ from, to });
      setLastBoard(to);
      setResult('saved');
      setChanged(true);
      setSaveKey((k) => k + 1);
      if (saveV2 && t.roomType && !t.productId) void proposeSection(to, t.roomType);
    } catch (err) {
      fail(err, () => void moveTo(t, from, to), to);
    } finally {
      busy(to, false);
    }
  }

  /**
   * PT-04 FR-6: takes back what this visit did, from the toast. It waits for what closing the sheet
   * still had to write, so a section or a note is never written to an item that has just gone.
   */
  async function undo(
    t: SaveTarget,
    did: { boards: readonly string[]; move: { from: string; to: string } | null },
    ids: ReadonlyMap<string, string>,
    left: boolean,
    writes: Promise<unknown>,
  ) {
    await writes;
    try {
      if (did.move) {
        const itemId = ids.get(did.move.to);
        if (itemId) {
          await boardsApi.updateItem(did.move.to, itemId, { move_to_board_id: did.move.from });
        }
        forgetBoard(did.move.to);
        forgetBoard(did.move.from);
      }
      for (const boardId of did.boards) {
        const itemId = ids.get(boardId);
        if (!itemId) continue;
        await boardsApi.removeItem(boardId, itemId).catch((err: unknown) => {
          // Already removed (another device): there is nothing left to undo.
          if (!(err instanceof ApiError && err.status === 404)) throw err;
        });
        forgetBoard(boardId);
      }
      if (!left) mark(keyOf(t), false);
      if (did.move) toast(fmt.movedBack(nameOf(did.move.from)));
      else toast(fmt.removedFrom(fmt.boardNames(did.boards.map(nameOf).filter(Boolean))));
    } catch {
      toast(COPY['C04.undoFailed']);
    }
  }

  /** PT-04 FR-5: no boards yet, so one is made for this save. */
  async function makeFirstBoard(t: SaveTarget): Promise<BoardCardData> {
    const action = `create:first:${t.roomType ?? ''}`;
    const board = await boardsApi.create(
      { name: COPY['C04.firstBoard'], ...(t.roomType ? { room_type: t.roomType } : {}) },
      keys.current.keyFor(action),
      'C-04',
    );
    keys.current.release(action);
    setBoards([board]);
    setCreated({ id: board.id, name: board.name });
    setMadeFirst(true);
    return board;
  }

  function open(t: SaveTarget, forProject?: { id: string | null }) {
    if (!guest && offline) {
      // C-04 "Offline, tap on bookmark": the sheet does not open and nothing is queued.
      toast(COPY['C04.connectToSave']);
      return;
    }
    conceptFor.current = null;
    setTarget(t);
    setResult(null);
    setLastBoard(null);
    setRemovedFrom(null);
    setCreated(null);
    setChanged(false);
    setLimit(undefined);
    setFullAt(new Map());
    setFullBoard(null);
    setAddedNow(new Set());
    setMoved(null);
    setMadeFirst(false);
    setPending(new Set());
    setSavedIn(new Set());
    itemIds.current = new Map();
    setLiked([]);
    setNote('');
    setLikesDirty(false);
    sectionRead.current += 1;
    setSection(null);
    setSectionOn(true);
    projectRead.current += 1;
    setProjectId(null);
    setProjectBoards(null);
    setProjectFailed(false);
    setVisible(true);
    if (guest) return;
    if (spine && forProject?.id) selectProject(forProject.id);
    const read = projectRead.current;
    const myProjects = spine ? spineApi.projects() : null;
    if (myProjects) {
      // Owner or editor, invitation answered: the projects a board can join (MVP-T15's rule).
      myProjects.then(
        (r) =>
          setProjects(
            r.data
              .filter((p) => !p.invite_id && (p.role === 'owner' || p.role === 'editor'))
              .map((p) => ({ id: p.id, name: p.name })),
          ),
        () => setProjects([]),
      );
    }
    const current: Promise<string | null> =
      !v2 || !myProjects
        ? Promise.resolve(null)
        : forProject
          ? Promise.resolve(forProject.id)
          : currentProjectId(snapshot, myProjects);
    setLoading(true);
    void (async () => {
      try {
        // A3 (closes D-A2-20): `GET /boards/limits` is read at open, so "Full ({n} items)" and
        // the board limit show before the first refusal; it never fails the open (null), and the
        // numbers a refusal taught this session stay the fallback.
        const [list, where, suggestion, limits] = await Promise.all([
          loadBoardList(),
          t.productId
            ? boardsApi.savedInProduct(t.productId)
            : t.libraryDesignId
              ? boardsApi.savedInLibrary(t.libraryDesignId)
              : boardsApi.savedIn(keyOf(t)),
          // PT-04 FR-1: a board of the project they are working on comes first.
          current.then((project) => boardsApi.suggestion(t.roomType, project)),
          fetchBoardLimits(),
        ]);
        setBoards(list.value.data);
        const nowhere = where.board_ids.length === 0;
        // Only a list read now says there are none: a kept copy may be older than a board.
        const first =
          v2 && !forProject && nowhere && !list.fromCache && list.value.data.length === 0
            ? await makeFirstBoard(t)
            : null;
        // C-04 "Board limit": at the limit the sheet opens with the banner and "New board" off.
        const known = knownBoardLimits();
        if (limits) {
          if (limits.boards.used >= limits.boards.limit) setLimit(limits.boards.limit);
        } else if (known.boards && list.value.data.length >= known.boards) {
          setLimit(known.boards);
        }
        setSavedIn(new Set(where.board_ids));
        if (where.board_ids.length > 0) {
          mark(keyOf(t), true);
          void prefillLikes(t, where.board_ids[0]!);
        }
        setSuggested(suggestion.board_id);
        setReason(suggestion.reason);
        if (suggestion.reason === 'project' && read === projectRead.current) {
          const project = await current;
          if (project && !forProject) selectProject(project);
        }
        setLoading(false);
        if (first) {
          await saveTo(t, first.id, 0);
          return;
        }
        // One tap saves only a photo that is on no board yet; otherwise the sheet shows where.
        const pick = list.value.data.find((b) => b.id === suggestion.board_id);
        const pickFull = !!known.items && !!pick && pick.item_count >= known.items;
        if (v2 && pickFull && nowhere) setFullBoard(suggestion.board_id);
        if (!forProject && suggestion.board_id && where.board_ids.length === 0 && !pickFull) {
          await saveTo(t, suggestion.board_id, pick?.item_count);
        }
      } catch (err) {
        setLoading(false);
        fail(err, () => open(t, forProject));
      }
    })();
  }

  // UX-06 FR-8: back from sign-in on the same screen, the save the visitor asked for is done.
  const openNow = useRef(open);
  useEffect(() => {
    openNow.current = open;
  });
  useFocusEffect(
    useCallback(() => {
      if (guest) {
        pendingSave.drop();
        return;
      }
      const asked = pendingSave.take(returnTo);
      if (asked) openNow.current(asked);
    }, [guest, returnTo]),
  );

  async function create(name: string, roomType: string | null) {
    if (!target) return;
    const action = `create:${keyOf(target)}:${name}`;
    setCreating(true);
    try {
      const board = await boardsApi.create(
        { name, ...(roomType ? { room_type: roomType as RoomType } : {}) },
        keys.current.keyFor(action),
        'C-04',
      );
      keys.current.release(action);
      setBoards((bs) => [board, ...bs]);
      setCreated({ id: board.id, name: board.name });
      // Design parity P1.3: a board made with a project chosen joins that project (MVP-T15 route).
      const project = projectId;
      if (project) {
        try {
          await spineApi.attachBoard(project, board.id, uuidV4());
          if (project === projectId) setProjectBoards((s) => new Set(s ?? []).add(board.id));
        } catch {
          toast(COPY['C04.attachFailed']);
        }
      }
      await saveTo(target, board.id);
    } catch (err) {
      fail(err, () => void create(name, roomType));
    } finally {
      setCreating(false);
    }
  }

  const nameOf = (id: string | null | undefined) => boards.find((b) => b.id === id)?.name ?? '';

  function close() {
    setVisible(false);
    const t = target;
    const writes: Promise<void>[] = [];
    if (t && likesDirty && !guest && savedInRef.current.size > 0) {
      writes.push(writeLikes(t, [...savedInRef.current]));
    }
    if (t?.roomType && section && sectionOn && savedInRef.current.has(section.boardId)) {
      writes.push(fileSection(t, section.boardId, t.roomType));
    }
    if (!t || !changed || guest) return;
    if (savedIn.size > 0) {
      // As the sheet's rows read: the suggested board first, then list order.
      const ordered = boards
        .map((b) => b.id)
        .filter((id) => savedIn.has(id))
        .sort((a, b) => Number(b === suggested) - Number(a === suggested));
      if (ordered.length === 0) return;
      const names = fmt.boardNames(ordered.map(nameOf).filter(Boolean));
      if (v2 && (moved || addedNow.size > 0)) {
        const to = moved?.to ?? (lastBoard && savedIn.has(lastBoard) ? lastBoard : ordered[0]!);
        const due = conceptFor.current;
        const ready = due && savedIn.has(due) ? due : null;
        if (ready) void conceptHintShown(ready);
        const words = moved
          ? fmt.movedTo(nameOf(moved.to))
          : created && savedIn.has(created.id)
            ? fmt.createdAndSaved(created.name)
            : fmt.savedTo(names);
        const did = { boards: [...addedNow], move: moved };
        const ids = new Map(itemIds.current);
        const left = [...savedIn].some((id) => !addedNow.has(id));
        const written = Promise.all(writes);
        toast(ready ? fmt.readyForConcept(words) : words, [
          { label: COPY['C04.undo'], onPress: () => void undo(t, did, ids, left, written) },
          { label: COPY['C04.seeBoard'], onPress: () => router.push(`/boards/${ready ?? to}`) },
        ]);
        return;
      }
      // C-04 "Created inline": the new board is named even when another board holds it too.
      if (created && savedIn.has(created.id)) {
        toast(fmt.createdAndSaved(created.name));
        return;
      }
      const first = ordered[0]!;
      toast(
        fmt.savedTo(names),
        options.toastAction === 'see_board'
          ? { label: COPY['C04.seeBoard'], onPress: () => router.push(`/boards/${first}`) }
          : { label: COPY['C04.change'], onPress: () => open(t) },
      );
    } else if (removedFrom) {
      const board = removedFrom;
      toast(fmt.removedFrom(nameOf(board)), {
        label: COPY['C04.undo'],
        onPress: () => void saveTo(t, board),
      });
    }
  }

  const itemLimit = knownBoardLimits().items;
  const boardOptions = useMemo(
    () =>
      boards.map((b): BoardOption => {
        const hasItem = savedIn.has(b.id);
        // A board holding this photo stays a checkbox so it can be unchecked.
        const full = hasItem
          ? undefined
          : (fullAt.get(b.id) ??
            (itemLimit !== undefined && b.item_count >= itemLimit ? itemLimit : undefined));
        return {
          id: b.id,
          name: b.name,
          itemCount: b.item_count,
          roomLabel: b.room_type ? ROOM_LABEL[b.room_type] : null,
          cover: coverOf(b),
          thumbs: b.thumbs.map((th) => th.url),
          swatches: b.cover_swatches.map((c) => c.hex),
          full,
          hasItem,
          pending: pending.has(b.id),
        };
      }),
    [boards, savedIn, pending, fullAt, itemLimit],
  );
  const byId = (id: string | null | undefined) => boardOptions.find((o) => o.id === id) ?? null;
  // PT-04 FR-6: on one board before this visit, and nothing added since: it can be moved instead.
  const repeatOn =
    v2 && !loading && !moved && addedNow.size === 0 && savedIn.size === 1 ? [...savedIn][0]! : null;
  const fullOption = byId(fullBoard);
  const room = target?.roomType
    ? { value: target.roomType, label: ROOM_LABEL[target.roomType] }
    : undefined;

  const sheet = (
    <SaveSheet
      visible={visible}
      onClose={close}
      guest={guest}
      offline={offline}
      loading={loading}
      item={{ imageUrl: target?.imageUrl, title: target?.title }}
      suggestedBoard={byId(suggested)}
      suggestionReason={reason}
      savedBoard={byId(lastBoard)}
      boards={boardOptions}
      result={result}
      roomOptions={ROOM_OPTIONS}
      defaultRoom={room}
      creating={creating}
      boardLimitReached={limit}
      saveKey={saveKey}
      projectScope={
        spine
          ? {
              projects,
              selected: projects.find((p) => p.id === projectId) ?? null,
              boardIds: projectBoards,
              failed: projectFailed,
              onSelect: selectProject,
            }
          : undefined
      }
      likes={{
        value: liked,
        onToggle: (a) => {
          setLikesDirty(true);
          setLiked((cur) => (cur.includes(a) ? cur.filter((x) => x !== a) : [...cur, a]));
        },
        note,
        onNoteChange: (text) => {
          setLikesDirty(true);
          setNote(text);
        },
      }}
      section={
        section && saveV2
          ? {
              name: section.name,
              isNew: section.isNew,
              checked: sectionOn,
              onToggle: () => setSectionOn((v) => !v),
            }
          : null
      }
      shared={
        target && !guest && featureOn(snapshot, 'mvx_board_collab') ? (
          <SharedBoardRows
            key={keyOf(target)}
            item={itemBody(target)}
            offline={offline}
            room={saveV2 && !target.productId ? target.roomType : null}
          />
        ) : undefined
      }
      firstBoardLine={madeFirst}
      onMoveTo={target && repeatOn ? (to: string) => void moveTo(target, repeatOn, to) : undefined}
      fullBoard={
        v2 && fullOption?.full !== undefined
          ? { id: fullOption.id, name: fullOption.name, limit: fullOption.full }
          : null
      }
      onOpenBoard={
        v2
          ? (id: string) => {
              // As Done: what was saved, liked or noted before leaving is kept.
              close();
              router.push(`/boards/${id}`);
            }
          : undefined
      }
      onSave={(id) => target && void saveTo(target, id)}
      onUnsave={(id) => target && void unsaveFrom(target, id)}
      onCreateBoard={(name, r) => void create(name, r)}
      onRetry={() => lastAction?.()}
      onSignIn={() => {
        setVisible(false);
        signInFlow.startGated(COPY['C04.guest'], returnTo);
        if (target) pendingSave.keep(returnTo, target);
        router.push('/sign-in');
      }}
      onOpenBoards={() => {
        setVisible(false);
        router.push('/boards');
      }}
    />
  );
  return { open, sheet, saved };
}

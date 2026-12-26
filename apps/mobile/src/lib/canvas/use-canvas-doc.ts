import {
  CanvasElement,
  type CanvasDocument,
  type CanvasDocumentFull,
  type CanvasOp,
  type CanvasOpResult,
  type DeclaredAi,
} from '@tatva/contracts';
import { scene } from '@tatva/core';
import { startTransition, useCallback, useEffect, useRef, useState } from 'react';
import { z } from 'zod';
import { ApiError, NetworkError } from '../api';
import { dropCache, readCache, writeCache } from '../offline-cache';
import { canvasDocsApi } from './api';
import {
  beginSave,
  change,
  conflicted,
  dropLocked,
  dropRefused,
  fromServer,
  keepMine,
  redo,
  retryDelay,
  SAVE_DEBOUNCE_MS,
  saved,
  saveFailed,
  serverAdded,
  serverFilled,
  undo,
  type PhoneDoc,
} from './doc';
import { readKeptDoc, writeKeptDoc } from './store';

/**
 * G-17: one canvas on the phone. Loads the server copy (or, offline, the copy kept on the phone,
 * with its unsaved changes laid back on top), saves pending ops about 1 s after the last change with
 * the A4 retry ladder, keeps the phone's copy after every change, and holds a conflict for the
 * dialog ("Keep mine" resends on the server's version; "Use theirs" reloads).
 */
/**
 * The canvas's name for opening it offline. Beside the kept copy, never in it: `KeptDocSchema` is
 * strict, so an older build would refuse a copy with a key it does not know, and unsaved work with it.
 */
const nameKey = (id: string) => `canvas-name:${id}`;

/** How often each canvas was opened while the app runs, so a visit that has ended writes nothing over a new one. */
const visits = new Map<string, number>();

/** Hears of an undo or redo: the document before it, and the one after. */
export type PageListener = (was: PhoneDoc, now: PhoneDoc) => void;

export type LoadState = 'loading' | 'ready' | 'missing' | 'failed';

const goneIn = (r: Pick<CanvasDocumentFull, 'notices'>): ReadonlySet<string> =>
  new Set((r.notices ?? []).flatMap((n) => (n.reason === 'source_removed' ? [n.element_id] : [])));

export function useCanvasDoc(id: string, askToRestore = false, saveOnLeave = false) {
  const [doc, setDoc] = useState<PhoneDoc | null>(null);
  const [meta, setMeta] = useState<CanvasDocument | null>(null);
  /** SMC-07 C: what each picture's own file said about AI, by file, from the last server read. */
  const [declared, setDeclared] = useState<ReadonlyMap<string, DeclaredAi>>(new Map());
  /** MB-03: items whose saved idea or project picture has been deleted since; the items stay. */
  const [sourceGone, setSourceGone] = useState<ReadonlySet<string>>(new Set());
  const [load, setLoad] = useState<LoadState>('loading');
  /** An undo asked for a picture its owner has removed since; said until the next change. */
  const [pictureGone, setPictureGone] = useState(false);
  /** MB-04: the item someone locked before a change to it arrived; said until the next change. */
  const [lockedAway, setLockedAway] = useState<CanvasElement | null>(null);
  const [keptName, setKeptName] = useState<string | null>(null);
  /** The step the last board fill added here, while nothing has changed since. */
  const [filledAt, setFilledAt] = useState<PhoneDoc['history'] | null>(null);
  const ref = useRef<PhoneDoc | null>(null);
  /**
   * SMC-06: unsaved changes from an earlier visit, held until the person chooses. They stay in the
   * phone's copy while held, so closing the app at the question loses nothing.
   */
  const [held, setHeld] = useState<CanvasOp[]>([]);
  const opened = useRef(false);
  /** The save on its way, for whoever has to wait for it. */
  const onWay = useRef<Promise<void>>(Promise.resolve());
  const heldRef = useRef(held);
  useEffect(() => {
    heldRef.current = held;
  }, [held]);
  const update = useCallback((fn: (s: PhoneDoc) => PhoneDoc) => {
    if (!ref.current) return;
    ref.current = fn(ref.current);
    setDoc(ref.current);
  }, []);
  /** MB-04 AC-2: whoever draws the page, told of an undo before the rest of the editor is drawn. */
  const page = useRef<PageListener | null>(null);
  const onPage = useCallback((draw: PageListener) => {
    page.current = draw;
    return () => {
      if (page.current === draw) page.current = null;
    };
  }, []);
  /** Undo or redo: the page at once, and the bars, tools and panels round it straight after. */
  const step = useCallback((fn: (s: PhoneDoc) => PhoneDoc) => {
    const was = ref.current;
    if (!was) return;
    const now = fn(was);
    if (now === was) return;
    ref.current = now;
    page.current?.(was, now);
    startTransition(() => setDoc(now));
    // The transition lets the page be drawn on its own, but it also lets touches in while it renders:
    // one on Delete or a second finger would still see the items from before the undo. As soon as the
    // page is drawn this finishes the editor in one go.
    setTimeout(() => setDoc(ref.current), 0);
  }, []);
  /** The scene as it is now, for a finger that starts to move things before the editor caught up. */
  const settle = useCallback(() => {
    setDoc(ref.current);
    return ref.current?.scene ?? null;
  }, []);

  // Reads the server copy; the first load starts in 'loading' already, so the effect below calls
  // this without a synchronous state change (react-hooks/set-state-in-effect).
  const fetchDoc = useCallback(async () => {
    const kept = await readKeptDoc(id);
    try {
      const r = await canvasDocsApi.read(id);
      // Unsaved changes on the phone go back on top of the server copy. Once open with the question,
      // only what is on the page now: the phone's copy also holds what still waits for an answer.
      const now = askToRestore && opened.current ? ref.current : null;
      const pending = now ? [...now.sending, ...now.pending] : (kept?.pending ?? []);
      // Only on opening: a reload in the same visit (after a photo, say) is not "from earlier".
      const ask = askToRestore && !opened.current && pending.length > 0;
      opened.current = true;
      const next = fromServer(r.document.version, r.elements, ask ? [] : pending);
      if (ask) setHeld(pending);
      ref.current = next;
      setDoc(next);
      setMeta(r.document);
      setDeclared(new Map((r.declared_ai ?? []).map((d) => [d.file_id, d.value])));
      setSourceGone(goneIn(r));
      setLoad('ready');
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) {
        dropCache(nameKey(id));
        return setLoad('missing');
      }
      // The page stays as it is, with the question if it is still open.
      if (askToRestore && opened.current && ref.current) return setLoad('ready');
      if (kept) {
        // Shown on top while offline, so they are no longer a question when the server answers.
        opened.current = true;
        setKeptName((await readCache(nameKey(id), z.string()))?.value ?? null);
        const next = {
          ...fromServer(kept.version, kept.elements, kept.pending),
          status: 'offline' as const,
        };
        ref.current = next;
        setDoc(next);
        setLoad('ready');
        return;
      }
      setLoad(e instanceof NetworkError ? 'failed' : 'failed');
    }
  }, [id, askToRestore]);
  const reload = useCallback(async () => {
    setLoad('loading');
    await fetchDoc();
  }, [fetchDoc]);

  useEffect(() => {
    // fetchDoc changes state only after its first await, never synchronously.

    void fetchDoc();
  }, [fetchDoc]);

  useEffect(() => {
    if (meta) writeCache(nameKey(id), meta.title);
  }, [id, meta]);

  // The phone's copy: the scene as elements, the version and what is still unsent.
  useEffect(() => {
    if (!doc) return;
    writeKeptDoc(id, {
      version: doc.version,
      elements: [...doc.scene.values()].map((e) => ({
        ...e,
        file_id: doc.files.get(e.id) ?? null,
      })),
      pending: [...held, ...doc.sending, ...doc.pending],
    });
  }, [doc, id, held]);

  // The save loop.
  useEffect(() => {
    if (
      !doc ||
      !doc.pending.length ||
      doc.sending.length ||
      doc.status === 'conflict' ||
      doc.status === 'offline'
    )
      return;
    const t = setTimeout(
      () => {
        const cur = ref.current;
        if (!cur) return;
        const { state, batch } = beginSave(cur);
        if (!batch) return;
        ref.current = state;
        setDoc(state);
        onWay.current = canvasDocsApi
          .ops(id, batch.base_version, batch.ops)
          .then((r) => update((s) => saved(s, r.version)))
          .catch((e: unknown) => {
            const theirs = lockedBy(e);
            if (theirs) {
              setLockedAway(theirs);
              return update((s) => dropLocked(s, theirs));
            }
            if (e instanceof ApiError && e.status === 409) return update(conflicted);
            const { element_id, reason } = e instanceof ApiError ? e.details : {};
            if (reason === 'picture_removed' && typeof element_id === 'string') {
              setPictureGone(true);
              return update((s) => dropRefused(s, element_id));
            }
            update(saveFailed);
          });
      },
      retryDelay(doc) ?? SAVE_DEBOUNCE_MS,
    );
    return () => clearTimeout(t);
  }, [doc, id, update]);

  // MB-04: leaving sends what is still waiting at once, so a change made just before is not found
  // again as "unsaved from earlier". Whatever does not arrive stays in the phone's copy, as before.
  useEffect(() => {
    if (!saveOnLeave) return;
    const visit = (visits.get(id) ?? 0) + 1;
    visits.set(id, visit);
    return () => {
      void onWay.current.then(async () => {
        const cur = ref.current;
        if (!cur || cur.status === 'offline' || cur.status === 'conflict') return;
        const { batch } = beginSave(cur);
        try {
          const r = batch && (await canvasDocsApi.ops(id, batch.base_version, batch.ops));
          const kept = await readKeptDoc(id);
          // Opened again meanwhile: that visit has its own copy to keep.
          if (!kept || visits.get(id) !== visit) return;
          writeKeptDoc(id, {
            ...kept,
            version: r ? r.version : cur.version,
            pending: heldRef.current,
          });
        } catch {
          // Still in the phone's copy; the next visit asks about it.
        }
      });
    };
  }, [id, saveOnLeave]);

  const apply = useCallback(
    (ops: scene.SceneOp[]) => {
      setPictureGone(false);
      setLockedAway(null);
      update((s) => change(s, ops));
    },
    [update],
  );
  const keepMineNow = useCallback(async () => {
    try {
      const r = await canvasDocsApi.read(id);
      update((s) => keepMine(s, r.document.version));
    } catch {
      // Still offline: the dialog stays.
    }
  }, [id, update]);

  /**
   * "Use theirs": the server's copy with nothing of mine laid on top. `reload` would lay the kept
   * changes back (as it should after a photo or a restart), so this reads without them. When the
   * server cannot be reached nothing is let go and the dialog stays.
   */
  const useTheirs = useCallback(async () => {
    try {
      const r = await canvasDocsApi.read(id);
      update(() => fromServer(r.document.version, r.elements));
      setMeta(r.document);
    } catch {
      // Still offline: the dialog stays.
    }
  }, [id, update]);

  const restore = useCallback(() => {
    // Anything that can no longer apply (its item was deleted elsewhere) is left out, never thrown.
    update((s) => change(s, scene.playable(s.scene, held)));
    setHeld([]);
  }, [held, update]);

  const filled = useCallback(
    (places: readonly string[], result: Parameters<typeof serverFilled>[2]) => {
      const was = ref.current?.history;
      update((s) => serverFilled(s, places, result));
      // A fill that changed nothing here has no step of its own: Undo would take back an older one.
      const now = ref.current?.history ?? null;
      setFilledAt(now === was ? null : now);
    },
    [update],
  );

  /** One undo step for what the server placed; answers that step, or null when nothing was new. */
  const added = useCallback(
    (result: Pick<CanvasOpResult, 'version' | 'elements'>) => {
      const was = ref.current?.history;
      update((s) => serverAdded(s, result));
      const now = ref.current?.history;
      // What the new pictures' own files say about AI comes with a read; the page stays as it is.
      void canvasDocsApi
        .read(id)
        .then((r) => {
          setDeclared(new Map((r.declared_ai ?? []).map((d) => [d.file_id, d.value])));
          setSourceGone(goneIn(r));
        })
        .catch(() => undefined);
      return now && now !== was ? (now.past.at(-1) ?? null) : null;
    },
    [id, update],
  );
  /** Takes back `step` only while it is the last thing done: an Undo pressed late never undoes more. */
  const undoStep = useCallback(
    (step: PhoneDoc['history']['past'][number]) => {
      if (ref.current?.history.past.at(-1) !== step) return false;
      update(undo);
      return true;
    },
    [update],
  );
  /** The change just made, to offer its Undo. */
  const lastStep = useCallback(() => ref.current?.history.past.at(-1) ?? null, []);

  return {
    doc,
    meta,
    added,
    undoStep,
    lastStep,
    lockedAway,
    /** The name the server gave last, also when this visit could not reach it. */
    title: meta?.title ?? keptName,
    held: held.length,
    restore,
    discard: () => setHeld([]),
    filled,
    /** Whether Undo would take back the board fill, and not a later change or an older one. */
    fillUndoable: filledAt !== null && doc?.history === filledAt,
    declared,
    sourceGone,
    load,
    pictureGone,
    reload,
    apply,
    undo: () => step(undo),
    redo: () => step(redo),
    onPage,
    settle,
    retry: () => update((s) => ({ ...s, retries: 0, status: 'unsaved' })),
    keepMine: keepMineNow,
    useTheirs,
    /** The title the server now holds, after a rename. */
    renamed: setMeta,
    canEdit: meta?.role === 'owner' || meta?.role === 'editor',
    canComment: meta?.role === 'owner' || meta?.role === 'editor' || meta?.role === 'commenter',
  };
}

/** The item as the server has it, when a save was refused because the item is locked there. */
function lockedBy(e: unknown): CanvasElement | null {
  if (!(e instanceof ApiError) || e.status !== 409 || e.details.reason !== 'locked') return null;
  const rows = e.details.elements;
  return CanvasElement.safeParse(Array.isArray(rows) ? rows[0] : null).data ?? null;
}

export type { CanvasOp };

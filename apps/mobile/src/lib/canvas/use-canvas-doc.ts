import type { CanvasDocument, CanvasOp, DeclaredAi } from '@tatva/contracts';
import { scene } from '@tatva/core';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, NetworkError } from '../api';
import { canvasDocsApi } from './api';
import {
  beginSave,
  change,
  conflicted,
  dropRefused,
  fromServer,
  keepMine,
  redo,
  retryDelay,
  SAVE_DEBOUNCE_MS,
  saved,
  saveFailed,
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
export type LoadState = 'loading' | 'ready' | 'missing' | 'failed';

export function useCanvasDoc(id: string, askToRestore = false) {
  const [doc, setDoc] = useState<PhoneDoc | null>(null);
  const [meta, setMeta] = useState<CanvasDocument | null>(null);
  /** SMC-07 C: what each picture's own file said about AI, by file, from the last server read. */
  const [declared, setDeclared] = useState<ReadonlyMap<string, DeclaredAi>>(new Map());
  const [load, setLoad] = useState<LoadState>('loading');
  /** An undo asked for a picture its owner has removed since; said until the next change. */
  const [pictureGone, setPictureGone] = useState(false);
  const ref = useRef<PhoneDoc | null>(null);
  /**
   * SMC-06: unsaved changes from an earlier visit, held until the person chooses. They stay in the
   * phone's copy while held, so closing the app at the question loses nothing.
   */
  const [held, setHeld] = useState<CanvasOp[]>([]);
  const opened = useRef(false);
  const update = useCallback((fn: (s: PhoneDoc) => PhoneDoc) => {
    if (!ref.current) return;
    ref.current = fn(ref.current);
    setDoc(ref.current);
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
      setLoad('ready');
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) return setLoad('missing');
      // The page stays as it is, with the question if it is still open.
      if (askToRestore && opened.current && ref.current) return setLoad('ready');
      if (kept) {
        // Shown on top while offline, so they are no longer a question when the server answers.
        opened.current = true;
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
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void fetchDoc();
  }, [fetchDoc]);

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
        void canvasDocsApi
          .ops(id, batch.base_version, batch.ops)
          .then((r) => update((s) => saved(s, r.version)))
          .catch((e: unknown) => {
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

  const apply = useCallback(
    (ops: scene.SceneOp[]) => {
      setPictureGone(false);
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

  return {
    doc,
    meta,
    held: held.length,
    restore,
    discard: () => setHeld([]),
    filled: (places: readonly string[], result: Parameters<typeof serverFilled>[2]) =>
      update((s) => serverFilled(s, places, result)),
    declared,
    load,
    pictureGone,
    reload,
    apply,
    undo: () => update(undo),
    redo: () => update(redo),
    retry: () => update((s) => ({ ...s, retries: 0, status: 'unsaved' })),
    keepMine: keepMineNow,
    useTheirs,
    /** The title the server now holds, after a rename. */
    renamed: setMeta,
    canEdit: meta?.role === 'owner' || meta?.role === 'editor',
    canComment: meta?.role === 'owner' || meta?.role === 'editor' || meta?.role === 'commenter',
  };
}

export type { CanvasOp };

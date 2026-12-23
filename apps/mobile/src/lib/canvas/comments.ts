import { CanvasThread, CanvasThreadList, MoodboardNotesSummary } from '@tatva/contracts';
import { scene } from '@tatva/core';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { z } from 'zod';
import { api, ApiError } from '../api';
import { readCache, writeCache } from '../offline-cache';

/** MB-07 (`mvx_moodboard_notes`): the comments of one moodboard on the phone. */
const enc = encodeURIComponent;
const S = 'B-04' as const;

export type CommentAnchor =
  { kind: 'point'; x: number; y: number } | { kind: 'element'; element_id: string };

export const commentsApi = {
  list: (docId: string) =>
    api.request(`/canvas/documents/${enc(docId)}/threads`, {
      schema: CanvasThreadList,
      screenId: S,
    }),
  start: (docId: string, anchor: CommentAnchor, body: string) =>
    api.request(`/canvas/documents/${enc(docId)}/threads`, {
      method: 'POST',
      body: { anchor, body },
      schema: CanvasThread,
      screenId: S,
    }),
  reply: (threadId: string, body: string) =>
    api.request(`/canvas/threads/${enc(threadId)}/comments`, {
      method: 'POST',
      body: { body },
      schema: CanvasThread,
      screenId: S,
    }),
  resolve: (threadId: string, resolved: boolean) =>
    api.request(`/canvas/threads/${enc(threadId)}/resolve`, {
      method: 'POST',
      body: { resolved },
      schema: CanvasThread,
      screenId: S,
    }),
  read: (docId: string) =>
    api.request(`/canvas/documents/${enc(docId)}/threads/read`, {
      method: 'POST',
      schema: z.undefined(),
      screenId: S,
    }),
  notes: (docId: string) =>
    api.request(`/canvas/documents/${enc(docId)}/notes-summary`, {
      schema: MoodboardNotesSummary,
      screenId: S,
    }),
};

/** How often new comments are asked for: with the panel open, and with only the pins on the page. */
const OPEN_MS = 4000;
const PAGE_MS = 15_000;

export interface Comments {
  /** null while the first answer is on its way. */
  threads: CanvasThread[] | null;
  /** The list did not come and there is no copy of it on the phone. */
  failed: boolean;
  unread: boolean;
  reload: () => Promise<void>;
  /** One thread as the server answered it after a reply, a new comment or Resolve. */
  put: (t: CanvasThread) => void;
  /** Everything here has been seen: no dot, on this phone and on the server. */
  seen: () => void;
}

/**
 * Loads the comments, keeps a copy for when there is no connection and asks again now and then while
 * the app is in front. `onGone`: the server no longer lets this person see the moodboard.
 */
export function useComments(
  docId: string,
  on: boolean,
  open: boolean,
  offline: boolean,
  onGone: () => void,
): Comments {
  const [threads, setThreads] = useState<CanvasThread[] | null>(null);
  const [failed, setFailed] = useState(false);
  const gone = useRef(onGone);
  useEffect(() => {
    gone.current = onGone;
  });
  /** Counts what this phone changed, so an older answer never takes a new reply off the screen. */
  const turn = useRef(0);
  const reload = useCallback(async () => {
    if (!on) return;
    const key = `canvas-threads:${docId}`;
    const mine = turn.current;
    try {
      const r = await commentsApi.list(docId);
      if (mine !== turn.current) return;
      writeCache(key, r);
      setThreads(r.data);
      setFailed(false);
    } catch (e) {
      if (e instanceof ApiError && e.status === 404 && e.code === 'NOT_FOUND') {
        gone.current();
        return;
      }
      const copy = await readCache(key, CanvasThreadList);
      setThreads((was) => was ?? copy?.value.data ?? null);
      setFailed(!copy);
    }
  }, [docId, on]);
  useEffect(() => {
    if (!on) return;
    void Promise.resolve().then(reload);
    if (offline) return;
    const t = setInterval(
      () => {
        if (AppState.currentState !== 'background') void reload();
      },
      open ? OPEN_MS : PAGE_MS,
    );
    return () => clearInterval(t);
  }, [on, open, offline, reload]);
  const put = useCallback((t: CanvasThread) => {
    turn.current += 1;
    setFailed(false);
    setThreads((was) => [t, ...(was ?? []).filter((x) => x.id !== t.id)]);
  }, []);
  const seen = useCallback(() => {
    turn.current += 1;
    setThreads((was) => was && was.map((t) => (t.unread ? { ...t, unread: false } : t)));
    void commentsApi.read(docId).catch(() => undefined);
  }, [docId]);
  return {
    threads,
    failed: failed && threads === null,
    unread: (threads ?? []).some((t) => t.unread && !t.resolved_at),
    reload,
    put,
    seen,
  };
}

export interface Pin {
  key: string;
  /** Where it stands on the moodboard. */
  x: number;
  y: number;
  threads: CanvasThread[];
  /** Replies in all of them. */
  replies: number;
  unread: boolean;
  resolved: boolean;
}

/**
 * One pin for each item or spot that has comments. A comment on an item goes where the item goes; on
 * an item that is gone, it stays where it was. Resolved ones only when asked for.
 */
export function pinsOf(
  sc: scene.Scene,
  threads: readonly CanvasThread[],
  withResolved: boolean,
): Pin[] {
  const pins = new Map<string, Pin>();
  for (const t of threads) {
    if (t.resolved_at && !withResolved) continue;
    const box = t.element_id && !t.orphaned ? scene.absoluteRect(sc, t.element_id) : null;
    const key = box ? `item:${t.element_id}` : `thread:${t.id}`;
    const replies = Math.max(0, t.comments.length - 1);
    const pin = pins.get(key);
    if (pin) {
      pin.threads.push(t);
      pin.replies += replies;
      pin.unread ||= t.unread;
      pin.resolved &&= !!t.resolved_at;
    } else
      pins.set(key, {
        key,
        x: box ? box.x + box.w : t.x,
        y: box ? box.y : t.y,
        threads: [t],
        replies,
        unread: t.unread,
        resolved: !!t.resolved_at,
      });
  }
  return [...pins.values()];
}

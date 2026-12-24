import { ProjectContext } from '@tatva/contracts';
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { api, ApiError, NetworkError } from './api';
import { featureState, type Features } from './features';
import { cacheScope, dropCache, readCache, writeCache } from './offline-cache';

/**
 * INT-01: what the project a tool was opened for already knows, read once and shared by every tool.
 * A read is good for 60 seconds, then a screen that comes back into view asks again. Offline it is
 * the copy this phone kept, with when it was kept. Behind `mvx_project_context`.
 */
export const projectContextOn = (f: Features): boolean =>
  featureState(f, 'mvx_project_context') === 'on';

export const CONTEXT_FRESH_MS = 60_000;

export const projectContextApi = {
  read: (projectId: string) =>
    api.request(`/home-projects/${encodeURIComponent(projectId)}/context`, {
      schema: ProjectContext,
      screenId: 'HP-02',
    }),
};

export type ProjectContextLoad =
  /** No project was named. */
  | { status: 'none' }
  | { status: 'loading' }
  /** Removed, not the member's, or unreadable: the tool still works without it. */
  | { status: 'unavailable' }
  | { status: 'ready'; context: ProjectContext; savedAt: string | null };

const fileKey = (id: string) => `project-context-${id}`;
/** Per account, so one member's project never shows for the next person on the phone. */
const memoryKey = (id: string) => `${cacheScope() ?? 'anon'}:${id}`;
const memory = new Map<string, { at: number; context: ProjectContext }>();
/** A read on its way: the chip and the screen under it ask once between them. */
const reading = new Map<string, Promise<ProjectContext>>();

function readOnce(id: string, key: string): Promise<ProjectContext> {
  let asked = reading.get(key);
  if (!asked) {
    const next = projectContextApi.read(id);
    asked = next;
    reading.set(key, next);
    const done = () => {
      if (reading.get(key) === next) reading.delete(key);
    };
    next.then(done, done);
  }
  return asked;
}

/** Call after changing a project (a new link, a decision), so the next tool reads it again. */
export function forgetProjectContext(projectId: string): void {
  memory.delete(memoryKey(projectId));
  reading.delete(memoryKey(projectId));
}

const freshCopy = (id: string) => {
  const hit = memory.get(memoryKey(id));
  return hit && Date.now() - hit.at < CONTEXT_FRESH_MS ? hit.context : null;
};

export function useProjectContext(id: string | null): ProjectContextLoad {
  // The answer is kept with the project it is for, so a changed project never shows the last one.
  const [got, setGot] = useState<{ id: string; load: ProjectContextLoad } | null>(null);
  useFocusEffect(
    useCallback(() => {
      if (!id) return;
      const kept = freshCopy(id);
      if (kept) {
        setGot({ id, load: { status: 'ready', context: kept, savedAt: null } });
        return;
      }
      let live = true;
      const say = (load: ProjectContextLoad) => {
        if (live) setGot({ id, load });
      };
      const key = memoryKey(id);
      readOnce(id, key).then(
        (context) => {
          memory.set(key, { at: Date.now(), context });
          writeCache(fileKey(id), context);
          say({ status: 'ready', context, savedAt: null });
        },
        async (e: unknown) => {
          if (e instanceof ApiError && e.status === 404) {
            memory.delete(key);
            dropCache(fileKey(id));
            return say({ status: 'unavailable' });
          }
          const saved =
            e instanceof NetworkError ? await readCache(fileKey(id), ProjectContext) : null;
          say(
            saved
              ? { status: 'ready', context: saved.value, savedAt: saved.savedAt }
              : { status: 'unavailable' },
          );
        },
      );
      return () => {
        live = false;
      };
    }, [id]),
  );
  if (!id) return { status: 'none' };
  return got?.id === id ? got.load : { status: 'loading' };
}

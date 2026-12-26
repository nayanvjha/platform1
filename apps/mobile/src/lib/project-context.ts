import { ProjectContext, type SpineProject } from '@tatva/contracts';
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { api, ApiError, NetworkError } from './api';
import { featureState, type Features } from './features';
import { cacheScope, dropCache, readCache, writeCache } from './offline-cache';
import { spineApi } from './project-spine';

/**
 * INT-01: what the project a tool was opened for already knows, read once and shared by every tool.
 * A read is good for 60 seconds, then a screen that comes back into view asks again. Offline it is
 * the copy this phone kept, with when it was kept. Behind `mvx_project_context`.
 */
export const projectContextOn = (f: Features): boolean =>
  featureState(f, 'mvx_project_context') === 'on';

export const CONTEXT_FRESH_MS = 60_000;
/** How long a copy may fill the first frame while a newer one is read: longer than a profile takes to read. */
export const CONTEXT_FIRST_FRAME_MS = 10 * 60_000;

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

const freshCopy = (id: string, within = CONTEXT_FRESH_MS) => {
  const hit = memory.get(memoryKey(id));
  return hit && Date.now() - hit.at < within ? hit.context : null;
};

/**
 * The member's own project an enquiry is linked to: the one asked for, else the most recently active
 * one they can edit. Kept in memory for a few minutes, so a form opened from a profile starts filled in;
 * the form still reads it again.
 */
const mine = new Map<string, { at: number; list: SpineProject[] }>();
const mineKey = () => cacheScope() ?? 'anon';

export const ownProject = (list: readonly SpineProject[], projectId?: string) =>
  list.find(
    (x) =>
      x.invite_id === null &&
      (x.role === 'owner' || x.role === 'editor') &&
      (!projectId || x.id === projectId),
  ) ?? null;

export async function readOwnProject(projectId?: string): Promise<SpineProject | null> {
  const key = mineKey();
  const { data } = await spineApi.projects();
  mine.set(key, { at: Date.now(), list: data });
  return ownProject(data, projectId);
}

/** The copy read in the last few minutes: a project, or null when there is none to show yet. */
export function keptOwnProject(projectId?: string): SpineProject | null {
  const hit = mine.get(mineKey());
  return hit && Date.now() - hit.at < CONTEXT_FIRST_FRAME_MS
    ? ownProject(hit.list, projectId)
    : null;
}

export const forgetOwnProjects = () => mine.clear();

/** Read ahead of a form that will ask for the member's project. A failure is the form's to show. */
export async function warmOwnProject(): Promise<void> {
  try {
    const own = keptOwnProject() ?? (await readOwnProject());
    if (!own || freshCopy(own.id)) return;
    const key = memoryKey(own.id);
    const context = await readOnce(own.id, key);
    memory.set(key, { at: Date.now(), context });
  } catch {
    // The form reads for itself.
  }
}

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
  if (got?.id === id) return got.load;
  // Read a few minutes ago by another screen: shown from the first frame, and read again if older.
  const kept = freshCopy(id, CONTEXT_FIRST_FRAME_MS);
  return kept ? { status: 'ready', context: kept, savedAt: null } : { status: 'loading' };
}

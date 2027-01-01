import { LastOpened, type SetLastOpened, type SpineProject } from '@tatva/contracts';
import { useCallback, useEffect, useState } from 'react';
import { z } from 'zod';
import { api } from './api';
import { featureOn, useFeatures, type Features } from './features';
import { readCache, writeCache } from './offline-cache';
import { spineApi } from './project-spine';
import { useReloadOnReturn } from './reload-on-return';

/** `jobId`: the Job on that project the member had open last, so "Continue" goes to it. */
export type LatestProject = { id: string; name: string; jobId?: string | null };

/** INT-08 FR-3: where this member left off, on any device. Read and written only while it is on. */
const LAST = 'mvx_journey_notices';
export const lastOpenedApi = {
  read: () => api.request('/me/last-project', { schema: LastOpened }),
  write: (body: SetLastOpened) =>
    api.request('/me/last-project', { method: 'PUT', body, schema: z.undefined() }),
};

/**
 * Remembers an opened Project or Job once `ready` says it is really the member's. A failed write is
 * dropped: Home then offers the one before it.
 */
export function useRememberOpened(kind: SetLastOpened['kind'], id: string, ready: boolean): void {
  const on = featureOn(useFeatures(), LAST) && ready;
  useEffect(() => {
    if (on) lastOpenedApi.write({ kind, id }).catch(() => undefined);
  }, [kind, id, on]);
}

/** The most recently active project the member belongs to (an unanswered invitation is not one). */
export function latestOf(list: readonly SpineProject[]): { id: string; name: string } | null {
  const mine = list.filter((p) => p.invite_id === null);
  if (mine.length === 0) return null;
  const top = mine.reduce((a, b) => (b.last_activity_at > a.last_activity_at ? b : a));
  return { id: top.id, name: top.name };
}

/**
 * PT-04 FR-1: the project a save is most likely for: the one opened last (INT-08) when
 * they may edit it, else the one that changed last among those they may. A project they only look at
 * cannot hold their board. A failed read is no project, never an error.
 */
export async function currentProjectId(
  features: Features,
  projects: Promise<{ data: readonly SpineProject[] }>,
): Promise<string | null> {
  const [opened, list] = await Promise.all([
    featureOn(features, LAST) ? lastOpenedApi.read().catch(() => null) : null,
    projects.catch(() => null),
  ]);
  const editable = (list?.data ?? []).filter((p) => p.role === 'owner' || p.role === 'editor');
  const last = opened?.last?.project_id;
  if (last && (list === null || editable.some((p) => p.id === last))) return last;
  return latestOf(editable)?.id ?? null;
}

const CACHE_KEY = 'latest-project';
const Saved = z
  .object({ id: z.string(), name: z.string(), jobId: z.string().nullish() })
  .nullable();

/**
 * UX-02 FR-4: the project "Continue my project" opens: the one opened last (INT-08), else the one
 * that changed last. Read each time the Create sheet opens, so
 * it is current; a failed or switched-off read leaves null, and the sheet then offers "Start a
 * project" or nothing, never a dead row.
 */
export function useLatestProject(active: boolean): LatestProject | null {
  return useLatestProjectLoad(active).latest;
}

/** The same read, also saying whether it has answered, so "no project" is told from "not yet". */
export function useLatestProjectLoad(
  active: boolean,
  /** Home's next-step card: the project last seen on this phone stands until the server answers. */
  savedFirst = false,
): {
  latest: LatestProject | null;
  loaded: boolean;
  failed: boolean;
  /** Reads again after a failure (UX-04 FR-3); `loaded` is false until it answers. */
  retry: () => void;
} {
  const remembers = featureOn(useFeatures(), LAST);
  const [state, setState] = useState<{
    latest: LatestProject | null;
    loaded: boolean;
    failed: boolean;
  }>({ latest: null, loaded: false, failed: false });
  const [returns, setReturns] = useState(0);
  // Back on Home from another project: that one is now where they left off. With no project known,
  // the member may have just started their first.
  const none = state.latest === null;
  useReloadOnReturn(() => {
    if (remembers || none) setReturns((n) => n + 1);
  });
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => {
    setState({ latest: null, loaded: false, failed: false });
    setAttempt((n) => n + 1);
  }, []);
  useEffect(() => {
    if (!active) return;
    let live = true;
    if (savedFirst)
      void readCache(CACHE_KEY, Saved).then((saved) => {
        // Only a known project: "no project yet" is said by the server, never by an old copy.
        if (live && saved?.value)
          setState((was) =>
            was.loaded ? was : { latest: saved.value, loaded: true, failed: false },
          );
      });
    Promise.resolve()
      .then(() =>
        Promise.all([
          spineApi.projects(),
          remembers ? lastOpenedApi.read().catch(() => null) : null,
        ]),
      )
      .then(
        ([res, opened]) => {
          const last = opened?.last;
          const latest = last
            ? { id: last.project_id, name: last.name, jobId: last.job_id }
            : latestOf(res.data);
          writeCache(CACHE_KEY, latest);
          if (live) setState({ latest, loaded: true, failed: false });
        },
        // A failed read (offline cold start) still ends the wait: the card then falls back to the
        // project it last saw on this phone, or says it could not load.
        async () => {
          const saved = await readCache(CACHE_KEY, Saved);
          if (live) setState({ latest: saved?.value ?? null, loaded: true, failed: true });
        },
      );
    return () => {
      live = false;
    };
  }, [active, remembers, returns, attempt, savedFirst]);
  return { ...state, retry };
}

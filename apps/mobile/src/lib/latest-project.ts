import type { SpineProject } from '@tatva/contracts';
import { useEffect, useState } from 'react';
import { spineApi } from './project-spine';

/** The most recently active project the member belongs to (an unanswered invitation is not one). */
export function latestOf(list: readonly SpineProject[]): { id: string; name: string } | null {
  const mine = list.filter((p) => p.invite_id === null);
  if (mine.length === 0) return null;
  const top = mine.reduce((a, b) => (b.last_activity_at > a.last_activity_at ? b : a));
  return { id: top.id, name: top.name };
}

/**
 * UX-02 FR-4: the project "Continue my project" opens. Read each time the Create sheet opens, so
 * it is current; a failed or switched-off read leaves null, and the sheet then offers "Start a
 * project" or nothing, never a dead row.
 */
export function useLatestProject(active: boolean): { id: string; name: string } | null {
  return useLatestProjectLoad(active).latest;
}

/** The same read, also saying whether it has answered, so "no project" is told from "not yet". */
export function useLatestProjectLoad(active: boolean): {
  latest: { id: string; name: string } | null;
  loaded: boolean;
} {
  const [state, setState] = useState<{
    latest: { id: string; name: string } | null;
    loaded: boolean;
  }>({ latest: null, loaded: false });
  useEffect(() => {
    if (!active) return;
    let live = true;
    Promise.resolve()
      .then(() => spineApi.projects())
      .then(
        (res) => {
          if (live) setState({ latest: latestOf(res.data), loaded: true });
        },
        () => undefined,
      );
    return () => {
      live = false;
    };
  }, [active]);
  return state;
}

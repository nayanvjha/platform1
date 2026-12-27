'use client';

import { HomeRoomRead, HomeRoomSaved } from '@tatva/contracts';
import type { Project } from '../room-view/types';
import { useCallback, useRef, useState } from 'react';
import { memberFetch } from '@/lib/member-api';

/**
 * Where the room is kept. `here`: in this browser. `account`: in the member's own project; the
 * other states after it say what became of the last save.
 */
export type Kept =
  | { in: 'here' }
  | {
      in: 'account';
      project_id: string;
      state: 'saving' | 'saved' | 'not-saved' | 'signed-out' | 'elsewhere' | 'locked' | 'gone';
    };
type State = Extract<Kept, { in: 'account' }>['state'];

const stateOf = (status: number, code: string): State =>
  status === 401
    ? 'signed-out'
    : status === 404
      ? 'gone'
      : code === 'DESIGN_VERSION_CONFLICT'
        ? 'elsewhere'
        : code === 'PLAN_LOCKED' || code === 'PROJECT_ARCHIVED'
          ? 'locked'
          : 'not-saved';

export interface Opened {
  project: Project;
  plan_edited: boolean;
}

/**
 * Keeps the room in the member's project. Saves run one after the other, and only the
 * newest room is sent, so a quick second change never meets the first one as a conflict.
 */
export function useKeptRoom(fetcher?: typeof fetch) {
  const [kept, setKept] = useState<Kept>({ in: 'here' });
  const at = useRef<{ id: string; project_id: string; revision: number } | null>(null);
  const next = useRef<Project | null>(null);
  const running = useRef<Promise<boolean> | null>(null);

  const send = useCallback(async (): Promise<boolean> => {
    let ok = true;
    while (next.current && ok) {
      const project: Project = next.current;
      const was = at.current;
      if (was) setKept({ in: 'account', project_id: was.project_id, state: 'saving' });
      const r = await memberFetch(
        `/home-rooms/${project.id}`,
        HomeRoomSaved,
        { method: 'PUT', body: { project, revision: was?.revision ?? null } },
        fetcher,
      );
      ok = r.ok;
      if (r.ok) {
        if (next.current === project) next.current = null;
        at.current = { id: project.id, project_id: r.data.project_id, revision: r.data.revision };
        setKept({ in: 'account', project_id: r.data.project_id, state: 'saved' });
      } else if (was) {
        const state = stateOf(r.status, r.code);
        setKept({ in: 'account', project_id: was.project_id, state });
      } else next.current = null;
    }
    running.current = null;
    return ok;
  }, [fetcher]);

  /** Keeps this room; the first time, it makes the project. False when it could not. */
  const keep = useCallback(
    (project: Project): Promise<boolean> => {
      next.current = project;
      running.current ??= send();
      return running.current;
    },
    [send],
  );

  /** A room kept before, or why it cannot be opened. */
  const open = useCallback(
    async (id: string): Promise<Opened | 'signed-out' | 'gone' | 'away'> => {
      const r = await memberFetch(`/home-rooms/${id}`, HomeRoomRead, {}, fetcher);
      if (!r.ok) return r.status === 401 ? 'signed-out' : r.status === 404 ? 'gone' : 'away';
      const { project, project_id, revision, plan_edited } = r.data;
      next.current = null;
      at.current = { id, project_id, revision };
      setKept({ in: 'account', project_id, state: 'saved' });
      return { project: project as unknown as Project, plan_edited };
    },
    [fetcher],
  );

  /** Lets go of the room in the page; it stays in the project. */
  const close = useCallback(() => {
    next.current = null;
    at.current = null;
    setKept({ in: 'here' });
  }, []);

  return { kept, keep, open, close };
}

'use client';

import { ProjectContext } from '@tatva/contracts';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { memberFetch } from './member-api';

/**
 * INT-01 FR-4 on the web (the phone's `lib/project-context.ts`): what the project a tool was opened
 * for already knows, read once and shared by every part of the page. A read is good for 60 seconds;
 * a page that comes back into view after that asks again. Used only where `mvx_project_context` is
 * on, so with the switch off nothing is read.
 */
export const CONTEXT_FRESH_MS = 60_000;

type Answer = { at: number; context: ProjectContext | null };
const memory = new Map<string, Answer>();
/** A read on its way: the chip and the form under it ask once between them. */
const reading = new Map<string, Promise<ProjectContext | null>>();

/**
 * Call after changing a project, so the next tool reads it again; with no id, when the member signs
 * out, so nothing of theirs is left for the next person in this browser.
 */
export function forgetProjectContext(projectId?: string): void {
  if (projectId === undefined) {
    memory.clear();
    reading.clear();
    return;
  }
  memory.delete(projectId);
  reading.delete(projectId);
}

const kept = (id: string): Answer | null => {
  const hit = memory.get(id);
  return hit && Date.now() - hit.at < CONTEXT_FRESH_MS ? hit : null;
};

function readOnce(id: string): Promise<ProjectContext | null> {
  const asked = reading.get(id);
  if (asked) return asked;
  const next = memberFetch(
    `/home-projects/${encodeURIComponent(id)}/context?for=self`,
    ProjectContext,
  ).then((r) => {
    // Forgotten while it was on its way: the answer still fills the screen that asked, no other.
    if (reading.get(id) === next) {
      reading.delete(id);
      // Only a real answer is kept; a failure is asked again by the next tool.
      if (r.ok) memory.set(id, { at: Date.now(), context: r.data });
    }
    return r.ok ? r.data : null;
  });
  reading.set(id, next);
  return next;
}

export type ProjectContextLoad =
  /** No project was named. */
  | { status: 'none'; context: null }
  | { status: 'loading'; context: null }
  /** Removed, not the member's, or unreadable: the tool still works without it. */
  | { status: 'unavailable'; context: null }
  | { status: 'ready'; context: ProjectContext };

/** The context of one project, by id: for a tool whose own picker names the project. */
export function useProjectRead(projectId: string | null): ProjectContextLoad {
  const [read, setRead] = useState<{ id: string; context: ProjectContext | null } | null>(null);
  useEffect(() => {
    if (!projectId) return undefined;
    let live = true;
    const ask = () => {
      const hit = kept(projectId);
      if (hit) return setRead({ id: projectId, context: hit.context });
      void readOnce(projectId).then((context) => {
        if (!live) return;
        // A failed read never takes away what the page already shows.
        setRead((was) => (!context && was?.id === projectId ? was : { id: projectId, context }));
      });
    };
    ask();
    const back = () => {
      if (document.visibilityState === 'visible') ask();
    };
    document.addEventListener('visibilitychange', back);
    return () => {
      live = false;
      document.removeEventListener('visibilitychange', back);
    };
  }, [projectId]);
  if (!projectId) return { status: 'none', context: null };
  // The answer for a project picked before is never shown under the new one.
  if (read?.id !== projectId) return { status: 'loading', context: null };
  return read.context
    ? { status: 'ready', context: read.context }
    : { status: 'unavailable', context: null };
}

export type ProjectContextValue = ProjectContextLoad & {
  /** The project the page is working for: `?project=`. */
  projectId: string | null;
  /** Sets the page's own `?project=` and leaves the member where they are. */
  choose: (projectId: string) => void;
};

const NONE: ProjectContextValue = {
  projectId: null,
  status: 'none',
  context: null,
  choose: () => undefined,
};
const Shared = createContext<ProjectContextValue>(NONE);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Reads `?project=` for the page under it. Mount it only while `mvx_project_context` is on. */
export function ProjectContextProvider({
  children,
  drop = [],
}: {
  children: ReactNode;
  /** Parameters that belonged to the project before, taken out when another is chosen. */
  drop?: readonly string[];
}) {
  const router = useRouter();
  const path = usePathname();
  const params = useSearchParams();
  const asked = params.get('project');
  const projectId = asked && UUID.test(asked) ? asked : null;
  const load = useProjectRead(projectId);
  const address = params.toString();
  const gone = drop.join(',');
  const choose = useCallback(
    (id: string) => {
      const next = new URLSearchParams(address);
      for (const k of gone.split(',')) next.delete(k);
      next.set('project', id);
      router.replace(`${path}?${next.toString()}`, { scroll: false });
    },
    [address, gone, path, router],
  );
  const value = useMemo<ProjectContextValue>(
    () => ({ ...load, projectId, choose }),
    // `load` is a new object each time; its two parts are what can change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [load.status, load.context, projectId, choose],
  );
  return <Shared.Provider value={value}>{children}</Shared.Provider>;
}

/** The project the page is working for; `none` outside a provider. */
export const useProjectContext = (): ProjectContextValue => useContext(Shared);

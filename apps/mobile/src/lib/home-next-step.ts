import { HomeNextStepResponse, type HomeNextStep } from '@tatva/contracts';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError, NetworkError } from './api';
import { dropCache, readCache, writeCache } from './offline-cache';
import { jobHref } from './project-routes';

const enc = encodeURIComponent;

export const nextStepApi = {
  read: (projectId: string) =>
    api.request(`/home-projects/${enc(projectId)}/next-step`, {
      schema: HomeNextStepResponse,
      screenId: 'H-10',
    }),
  dismiss: (projectId: string, stepId: HomeNextStep['id']) =>
    api.request(`/home-projects/${enc(projectId)}/next-step/dismiss`, {
      method: 'POST',
      body: { step_id: stepId },
      schema: HomeNextStepResponse,
      screenId: 'H-10',
    }),
};

/**
 * Where a step opens. The server still writes a job as `/projects/<id>`, an address that opens
 * portfolio work while `mvx_project_words` is off, so the job's own page is opened directly. It
 * also sends "Find professionals" to Community, which knows no project: the search does, and starts
 * in the project's city (INT-01).
 */
export function nextStepHref(step: HomeNextStep): string {
  if (step.id === 'see_progress' || step.id === 'compare_quotes') {
    const job = /^\/projects\/([^/?]+)$/.exec(step.action.route)?.[1];
    if (job) return jobHref(decodeURIComponent(job));
  }
  if (step.id === 'find_professionals') {
    const project = /[?&]project=([^&]+)/.exec(step.action.route)?.[1];
    if (project) return `/discover/results?project=${project}`;
  }
  return step.action.route;
}

export type NextStepLoad =
  | { kind: 'loading' }
  /** The switch is off, or the project is gone: the card draws nothing. */
  | { kind: 'off' }
  | { kind: 'failed' }
  | { kind: 'ready'; step: HomeNextStep | null; offline: boolean; savedAt: string | null };

const LOADING: NextStepLoad = { kind: 'loading' };

const cacheKey = (projectId: string) => `home-next-step-${projectId}`;

/**
 * UX-04 FR-7: the member's next step for one project. A good read is kept on the phone; with no
 * connection the last one is shown with when it was saved. A 404 means the switch is off (or the
 * project is not the member's), so the card is simply absent.
 * A new `stamp` reads it again, keeping the step shown until the answer comes.
 * `savedFirst` (Home's card, UX-04: within 1 s of Home) shows the step last saved on this phone
 * until the server answers. The project page does not ask for it: its questions follow the answer.
 */
export function useHomeNextStep(
  projectId: string | null,
  enabled: boolean,
  stamp = '',
  savedFirst = false,
) {
  // Kept with its project: when the project changes, the last one's step is never shown under the
  // new one's name.
  const [at, setAt] = useState<{ project: string | null; load: NextStepLoad }>({
    project: null,
    load: LOADING,
  });
  const load = at.project === projectId ? at.load : LOADING;
  const setLoad = useCallback(
    (next: NextStepLoad | ((was: NextStepLoad) => NextStepLoad)) =>
      setAt((prev) => ({
        project: projectId,
        load:
          typeof next === 'function'
            ? next(prev.project === projectId ? prev.load : LOADING)
            : next,
      })),
    [projectId],
  );
  const [attempt, setAttempt] = useState(0);
  /** The step on screen is the saved one and the server has not answered yet. */
  const early = useRef(false);
  /** Counts "Not now": an answer asked for before it must not bring the hidden step back. */
  const hidden = useRef(0);
  useEffect(() => {
    if (!enabled || !projectId) return;
    let live = true;
    let answered = false;
    const hiddenBefore = hidden.current;
    if (savedFirst)
      void readCache(cacheKey(projectId), HomeNextStepResponse).then((saved) => {
        if (!live || answered || !saved?.value.step) return;
        const step = saved.value.step;
        setLoad((was) => {
          if (was.kind !== 'loading') return was;
          early.current = true;
          return { kind: 'ready', step, offline: false, savedAt: null };
        });
      });
    // Asked at once: the project page's order of questions depends on it (UX-06).
    nextStepApi.read(projectId).then(
      (res) => {
        answered = true;
        if (!live || hidden.current !== hiddenBefore) return;
        early.current = false;
        writeCache(cacheKey(projectId), res);
        setLoad({ kind: 'ready', step: res.step, offline: false, savedAt: null });
      },
      async (err: unknown) => {
        answered = true;
        if (err instanceof ApiError && err.status === 404) {
          dropCache(cacheKey(projectId));
          if (live) setLoad({ kind: 'off' });
          return;
        }
        const saved =
          err instanceof NetworkError
            ? await readCache(cacheKey(projectId), HomeNextStepResponse)
            : null;
        if (!live) return;
        // A step shown early was never confirmed: say when it was saved, or that it failed.
        const unconfirmed = early.current;
        early.current = false;
        setLoad((was) =>
          was.kind === 'ready' && !unconfirmed
            ? was
            : saved
              ? { kind: 'ready', step: saved.value.step, offline: true, savedAt: saved.savedAt }
              : { kind: 'failed' },
        );
      },
    );
    return () => {
      live = false;
    };
  }, [projectId, enabled, attempt, stamp, savedFirst, setLoad]);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  /** "Not now": hides the step for 24 hours and shows the next lower one. */
  const dismiss = useCallback(
    async (step: HomeNextStep) => {
      if (!projectId) return;
      try {
        const res = await nextStepApi.dismiss(projectId, step.id);
        hidden.current += 1;
        early.current = false;
        writeCache(cacheKey(projectId), res);
        setLoad({ kind: 'ready', step: res.step, offline: false, savedAt: null });
      } catch {
        // The step stays; the member can try again.
      }
    },
    [projectId, setLoad],
  );
  return { load, retry, dismiss };
}

import { HomeNextStepResponse, type HomeNextStep } from '@tatva/contracts';
import { useCallback, useEffect, useState } from 'react';
import { api, ApiError, NetworkError } from './api';
import { dropCache, readCache, writeCache } from './offline-cache';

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

export type NextStepLoad =
  | { kind: 'loading' }
  /** The switch is off, or the project is gone: the card draws nothing. */
  | { kind: 'off' }
  | { kind: 'failed' }
  | { kind: 'ready'; step: HomeNextStep | null; offline: boolean; savedAt: string | null };

const cacheKey = (projectId: string) => `home-next-step-${projectId}`;

/**
 * UX-04 FR-7: the member's next step for one project. A good read is kept on the phone; with no
 * connection the last one is shown with when it was saved. A 404 means the switch is off (or the
 * project is not the member's), so the card is simply absent.
 */
export function useHomeNextStep(projectId: string | null, enabled: boolean) {
  const [load, setLoad] = useState<NextStepLoad>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!enabled || !projectId) return;
    let live = true;
    Promise.resolve()
      .then(() => nextStepApi.read(projectId))
      .then(
        (res) => {
          if (!live) return;
          writeCache(cacheKey(projectId), res);
          setLoad({ kind: 'ready', step: res.step, offline: false, savedAt: null });
        },
        async (err: unknown) => {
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
          setLoad((was) =>
            was.kind === 'ready'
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
  }, [projectId, enabled, attempt]);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  /** "Not now": hides the step for 24 hours and shows the next lower one. */
  const dismiss = useCallback(
    async (step: HomeNextStep) => {
      if (!projectId) return;
      try {
        const res = await nextStepApi.dismiss(projectId, step.id);
        writeCache(cacheKey(projectId), res);
        setLoad({ kind: 'ready', step: res.step, offline: false, savedAt: null });
      } catch {
        // The step stays; the member can try again.
      }
    },
    [projectId],
  );
  return { load, retry, dismiss };
}

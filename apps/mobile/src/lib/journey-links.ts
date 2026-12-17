import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect } from 'react';
import { useAuth } from './auth';
import { featureOn, useFeatures } from './features';
import { signInFlow } from './sign-in-flow';

/**
 * SMC-26 (S-17): the links between ideas, boards, canvases, plans and a home project. Each opens
 * a sheet or a screen that already exists; none of them writes anything by being opened. The same
 * paths work from a notification and from a shared `tatva://` link. With `features.smc_journey`
 * off, a `do` is ignored and the screen opens as it always did.
 */
export const JOURNEY_PATHS = {
  boardToProject: (boardId: string) => `/boards/${boardId}?do=project`,
  compareBoard: (boardId: string) => `/boards/${boardId}?do=compare`,
  boardQuotes: (boardId: string) => `/boards/${boardId}/quotes`,
  canvasToPlan: (canvasId: string) => `/canvases/${canvasId}?do=plan`,
} as const;

export const JOURNEY_SIGN_IN = 'Sign in to carry on with your project.';

/** Whether the links between tools are on, as the app last read its features. */
export const useJourneyOn = () => featureOn(useFeatures(), 'smc_journey');

/** A guest signs in first, then comes back to `path`. Null: this screen asks for nothing. */
export function useSignInFirst(path: string | null): boolean {
  const { state } = useAuth();
  const guest = state.kind === 'signed_out';
  useEffect(() => {
    if (!path || !guest) return;
    signInFlow.startGated(JOURNEY_SIGN_IN, path);
    router.replace('/sign-in');
  }, [guest, path]);
  return state.kind === 'signed_in';
}

/**
 * Reads what a link asked this screen to open. A guest signs in first and comes back to the same
 * link (the sheet opens then; nothing was done for them in between). `done` forgets the request,
 * so coming back to the screen does not open the sheet again.
 */
export function useJourneyLink<T extends string>(
  path: string,
  allowed: readonly T[],
): { action: T | null; done: () => void } {
  const on = useJourneyOn();
  const asked = useLocalSearchParams<{ do?: string }>().do;
  const action = on ? (allowed.find((a) => a === asked) ?? null) : null;
  const signedIn = useSignInFirst(action ? `${path}?do=${action}` : null);
  const done = useCallback(() => router.setParams({ do: undefined }), []);
  return { action: signedIn ? action : null, done };
}

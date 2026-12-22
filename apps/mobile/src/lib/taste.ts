import {
  TASTE_MAX_PICKS,
  TASTE_MIN_PICKS,
  TasteView,
  type PutTaste,
  type TasteRoom,
} from '@tatva/contracts';
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { api } from './api';
import { useIsOffline } from './connection';
import { featureOn, useFeatures } from './features';

/** Bumped after every saved change, so every `useTaste` reads again. */
let version = 0;
const versionListeners = new Set<() => void>();
const bump = <T>(v: T): T => {
  version += 1;
  versionListeners.forEach((l) => l());
  return v;
};
const useTasteVersion = () =>
  useSyncExternalStore(
    (l) => {
      versionListeners.add(l);
      return () => versionListeners.delete(l);
    },
    () => version,
    () => version,
  );

/**
 * PT-01 (TATVA-MVP-EXPERIENCE): the member's taste on the phone. `GET`, `PUT` and `DELETE
 * /studio/preferences/taste`, 404 while `mvx_taste_onboarding` is off (the screens are hidden
 * then). Picks are private: used only to order the member's own Ideas.
 */
export const tasteApi = {
  get: () => api.request('/studio/preferences/taste', { schema: TasteView }),
  put: (body: PutTaste) =>
    api
      .request('/studio/preferences/taste', {
        method: 'PUT',
        body,
        schema: TasteView,
      })
      .then(bump),
  /** The Ideas card's own marks (shown, dismissed): saved without reading the taste again. */
  mark: (body: Pick<PutTaste, 'card_shown' | 'dismiss_card'>) =>
    api.request('/studio/preferences/taste', { method: 'PUT', body, schema: TasteView }),
  reset: () =>
    api
      .request('/studio/preferences/taste', {
        method: 'DELETE',
        schema: TasteView,
      })
      .then(bump),
};

/** FR-1: the count rule, as the server checks it. */
export function pickState(rooms: readonly TasteRoom[], styles: readonly string[]) {
  const n = new Set(rooms).size + new Set(styles).size;
  return { n, enough: n >= TASTE_MIN_PICKS, full: n >= TASTE_MAX_PICKS };
}

// ---------------------------------------------------------------------------------------------
// Offline Finish (section 6): the picks are kept on this phone for the session and sent once the
// connection is back. Nothing is stored on the device beyond the running app.
// ---------------------------------------------------------------------------------------------

let pending: PutTaste | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function pendingTaste(): PutTaste | null {
  return pending;
}

/** Keep a write for later; a newer one replaces it. */
export function holdTaste(body: PutTaste): void {
  pending = { ...(pending ?? {}), ...body };
  emit();
}

/** Send the held write; true when it went (or there was none). Kept when it fails again. */
export async function flushTaste(send: (b: PutTaste) => Promise<unknown> = tasteApi.put) {
  const body = pending;
  if (!body) return true;
  try {
    await send(body);
    if (pending === body) pending = null;
    emit();
    return true;
  } catch {
    return false;
  }
}

export function usePendingTaste(): PutTaste | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    pendingTaste,
    pendingTaste,
  );
}

/** Test hook. */
export function resetTasteSession(): void {
  pending = null;
  firstRunShown = false;
  emit();
}

// ---------------------------------------------------------------------------------------------
// First run (FR-7): the step opens once per account after sign-in, unless finished or skipped.
// TODO(UX-05): UX-05 hosts the homeowner onboarding wrapper and will call the step from there.
// ---------------------------------------------------------------------------------------------

let firstRunShown = false;

/** Whether the switch is on for a signed-in member. */
export function useTasteOn(signedIn: boolean): boolean {
  const features = useFeatures();
  return signedIn && featureOn(features, 'mvx_taste_onboarding');
}

/**
 * The member's taste for the Ideas feed: whether the first-run step should open now (never seen,
 * and not yet opened this session) and whether the weekly card should show.
 */
export function useTaste(signedIn: boolean) {
  const on = useTasteOn(signedIn);
  const [view, setView] = useState<TasteView | null>(null);
  const [attempt, setAttempt] = useState(0);
  const saved = useTasteVersion();
  useEffect(() => {
    if (!on) return;
    let live = true;
    void tasteApi.get().then(
      (v) => {
        if (live) setView(v);
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [on, attempt, saved]);
  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  // Offline Finish: send the held picks once the connection is back, then read again.
  const offline = useIsOffline();
  const held = usePendingTaste();
  useEffect(() => {
    if (!on || offline || !held) return;
    void flushTaste().then((sent) => {
      if (sent) setAttempt((n) => n + 1);
    });
  }, [on, offline, held]);
  const shown = on ? view : null;
  const wantsFirstRun = shown !== null && shown.taste.onboarding === null && !firstRunShown;
  const markFirstRun = useCallback(() => {
    firstRunShown = true;
  }, []);
  return { on, view: shown, reload, wantsFirstRun, markFirstRun };
}

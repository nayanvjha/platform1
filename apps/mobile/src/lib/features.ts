import {
  AppFeatures,
  AppFlags,
  type AppFeature,
  type FeatureFlagId,
  type FeatureState,
} from '@tatva/contracts';
import { useEffect, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { api, NetworkError } from './api';
import { readLaunch, writeLaunch } from './offline-cache';

/**
 * EC-003: the one route the app reads every feature switch from, `GET /app/features` (the central
 * registry). Each feature is `on`, `off` or `not_set_up` (on, but an AI key or a data source is
 * missing, D-EC-02). Any failure keeps the last answer. Before the first answer everything is off,
 * except that a launch without a connection uses the answer this phone kept (24 hours): a switch
 * that was never read never turns a surface on.
 *
 * An API that predates the route is read through the four `GET /app/flags` switches instead, so an
 * app update that reaches a phone before the server keeps today's areas.
 */
export type Features = AppFeatures['flags'];

let features: Features = {};
let loaded = false;
/** The switches came from this phone's copy, not from the server: ask again at the next chance. */
let kept = false;
let inflight: Promise<Features> | null = null;
const listeners = new Set<() => void>();

/** The four switches `GET /app/flags` answers, as registry flags. */
export function featuresFromAppFlags(f: AppFlags): Features {
  const s = (on: boolean): AppFeature => ({ state: on ? 'on' : 'off', missing: [] });
  return {
    inspiration_feed: s(f.canvas),
    collections: s(f.boards),
    canvas_prefs: s(f.canvas_prefs),
    ai: s(f.ai),
    room_upload: s(f.ai),
    sharing: s(f.boards),
  };
}

async function read(): Promise<Features> {
  try {
    const raw = await api.request('/app/features', { schema: AppFeatures });
    if (typeof raw !== 'object' || raw === null || typeof raw.flags !== 'object' || !raw.flags)
      throw new Error('no features');
    return raw.flags;
  } catch (e) {
    // Offline: keep the last answer. Any other failure (an older API without the route) asks the
    // four switches every API has.
    if (e instanceof NetworkError) throw e;
    const old = await api.request('/app/flags', { schema: AppFlags });
    if (typeof old !== 'object' || old === null) throw new Error('no flags');
    return featuresFromAppFlags(old);
  }
}

export function refreshFeatures(): Promise<Features> {
  inflight ??= read()
    .then(
      (next) => {
        features = next;
        loaded = true;
        kept = false;
        writeLaunch('features', { flags: next });
        for (const l of listeners) l();
        return next;
      },
      async (e) => {
        // Opened without a connection: the switches this phone last read, so kept pages open
        // instead of saying they are not available.
        if (!loaded && e instanceof NetworkError) {
          const last = await readLaunch('features', AppFeatures);
          if (last && !loaded) {
            features = last.flags;
            loaded = true;
            kept = true;
            for (const l of listeners) l();
          }
        }
        return features;
      },
    )
    .finally(() => {
      inflight = null;
    });
  return inflight;
}

/**
 * The switches this phone last read, used from the start of a launch until the server answers. The
 * app opens before that answer on a slow connection, and drew the areas of a phone with nothing on
 * until it came. `loaded` stays false: a page that must know waits for the real answer.
 */
export async function openKeptFeatures(): Promise<void> {
  if (loaded) return;
  const last = await readLaunch('features', AppFeatures);
  if (!last || loaded) return;
  features = last.flags;
  for (const l of listeners) l();
}

export function currentFeatures(): Features {
  return features;
}

/** Whether the first answer has arrived. */
export function featuresLoaded(): boolean {
  return loaded;
}

export function featureState(f: Features, id: FeatureFlagId): FeatureState {
  return f[id]?.state ?? 'off';
}

/** On, or on but not set up: the entry point shows and the flow explains what is missing. */
export function featureOn(f: Features, id: FeatureFlagId): boolean {
  return featureState(f, id) !== 'off';
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

/** The features, read once per launch and again on every return to the foreground. */
export function useFeatures(): Features {
  const value = useSyncExternalStore(subscribe, currentFeatures, currentFeatures);
  useEffect(() => {
    if (!loaded || kept) void refreshFeatures();
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void refreshFeatures();
    });
    return () => sub.remove();
  }, []);
  return value;
}

/**
 * EC-012 stage 3: the features as last read, without asking again. For screens behind a
 * `FeatureGate`, which has already read them (the design editor's `editor_2d`).
 */
export function useFeatureSnapshot(): Features {
  return useSyncExternalStore(subscribe, currentFeatures, currentFeatures);
}

/** Whether the first answer has arrived, for gates that must not redirect before it. */
export function useFeaturesLoaded(): boolean {
  useFeatures();
  return useSyncExternalStore(subscribe, featuresLoaded, featuresLoaded);
}

/** Tests only: forget the answer. */
export function resetFeatures(): void {
  features = {};
  loaded = false;
  kept = false;
  inflight = null;
  listeners.clear();
}

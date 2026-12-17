import { PlanPictureList, PlanSummary } from '@tatva/contracts';
import { useEffect, useRef, useState } from 'react';
import { z } from 'zod';
import { api, NetworkError } from './api';
import { featureOn, featureState, useFeatures, useFeaturesLoaded } from './features';
import { readCache, writeCache } from './offline-cache';
import { plansApi } from './plans';

/**
 * AHS-P08.4 (section 15.3): what the Tatva AI home's "Continue" group shows: the person's newest
 * plan (opened in 3D where the phone's 3D switch is on) and, while `plan_picture_from_view` is on,
 * whether the newest picture made from that plan is out of date. The plan row is kept in the
 * phone's existing cache layer (`offline-cache`), so offline it still shows, marked as saved on
 * this phone. Picture projects come from `useWorkspaceProjects`, which has its own offline copy.
 */

const KEY = 'ai-home-continue';
const Stored = z.object({
  plan: PlanSummary.nullable(),
  stale: z.object({ version: z.number().int() }).nullable(),
});

export interface ContinueState {
  plan: PlanSummary | null;
  /** The newest picture was made from this older plan version (or before a piece changed). */
  stale: { version: number } | null;
  savedAt: string | null;
  ready: boolean;
}

const none: ContinueState = { plan: null, stale: null, savedAt: null, ready: false };

export function useContinue(): ContinueState {
  const features = useFeatures();
  const loaded = useFeaturesLoaded();
  const viewer = loaded && featureOn(features, 'plan_app_viewer');
  const pictures = loaded && featureState(features, 'plan_picture_from_view') === 'on';
  const [state, setState] = useState<ContinueState>(none);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  useEffect(() => {
    if (!viewer) return;
    void (async () => {
      try {
        const plan =
          (await plansApi.list()).items
            .slice()
            .sort((a, b) => b.updated_at.localeCompare(a.updated_at))[0] ?? null;
        let stale: ContinueState['stale'] = null;
        if (plan && pictures) {
          const list = await api
            .request(`/plans/${encodeURIComponent(plan.id)}/pictures`, { schema: PlanPictureList })
            .catch((e: unknown) => {
              if (e instanceof NetworkError) throw e;
              return null;
            });
          const newest = list?.items[0];
          if (newest && newest.staleness !== 'current') stale = { version: newest.plan_version };
        }
        writeCache(KEY, { plan, stale });
        if (live.current) setState({ plan, stale, savedAt: null, ready: true });
      } catch (e) {
        if (!(e instanceof NetworkError)) {
          if (live.current) setState({ ...none, ready: true });
          return;
        }
        const saved = await readCache(KEY, Stored);
        if (live.current)
          setState(
            saved
              ? { ...saved.value, savedAt: saved.savedAt, ready: true }
              : { ...none, ready: true },
          );
      }
    })();
  }, [viewer, pictures]);
  return viewer ? state : none;
}

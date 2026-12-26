import type { ProBudgetBand } from '@tatva/contracts';
import { useEffect, useState } from 'react';
import { useAuth } from './auth';
import { discoveryApi } from './discovery';
import { useFeatures } from './features';
import { projectContextApi, projectContextOn } from './project-context';
import { spineApi } from './project-spine';

const slugOf = (name: string) =>
  name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

/** Past this a search shows without waiting for the project any longer. */
const FIT_WAIT_MS = 1500;

/**
 * INT-03: the city and budget of the member's project (INT-01 context). The city is given as one
 * of the cities the search can filter by. The context's city is free text, so anything that matches none of them gives null.
 * The project is the one named, else the newest one the member can edit; `projectId` is the one
 * read, and `on` says whether a project is looked for at all (the switch, and signed in).
 */
export function useProjectFit(
  projectId: string | undefined,
  cities: readonly { slug: string; name: string }[],
): {
  city: string | null;
  budget: ProBudgetBand | null;
  on: boolean;
  projectId: string | null;
  /** The project has answered, or will not: false only while it may still change the search. */
  ready: boolean;
} {
  const signedIn = useAuth().state.kind === 'signed_in';
  const on = projectContextOn(useFeatures()) && signedIn;
  const [named, setNamed] = useState<string | null>(null);
  const [budget, setBudget] = useState<ProBudgetBand | null>(null);
  const [read, setRead] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!on) return;
    let live = true;
    const late = setTimeout(() => setDone(true), FIT_WAIT_MS);
    void (async () => {
      try {
        const id =
          projectId ??
          (await spineApi.projects()).data.find(
            (p) => p.invite_id === null && (p.role === 'owner' || p.role === 'editor'),
          )?.id;
        if (!id) return;
        if (live) setRead(id);
        const context = await projectContextApi.read(id);
        if (!live) return;
        setNamed(context.place?.city ?? null);
        setBudget(context.request_brief?.budget_band ?? null);
      } catch {
        // No readable project: no city is assumed.
      } finally {
        if (live) setDone(true);
      }
    })();
    return () => {
      live = false;
      clearTimeout(late);
    };
  }, [on, projectId]);
  const want = named ? slugOf(named) : null;
  const city = cities.find((c) => c.slug === want || slugOf(c.name) === want)?.slug ?? null;
  return { city, budget, on, projectId: projectId ?? read, ready: !on || done };
}

/** The listed trades, for the trade picker (FR-2). None while they cannot be read. */
export function useListedTrades(): { slug: string; name: string }[] {
  const [trades, setTrades] = useState<{ slug: string; name: string }[]>([]);
  useEffect(() => {
    let live = true;
    discoveryApi
      .trades()
      .then((t) => live && setTrades(t))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);
  return trades;
}

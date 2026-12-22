import { useEffect, useState } from 'react';
import { useAuth } from './auth';
import { useFeatures } from './features';
import { projectContextApi, projectContextOn } from './project-context';
import { spineApi } from './project-spine';

const slugOf = (name: string) =>
  name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

/**
 * INT-03: the city of the member's project (INT-01 context), as one of the cities the search can
 * filter by. The context's city is free text, so anything that matches none of them gives null.
 * The project is the one named, else the newest one the member can edit.
 */
export function useProjectCity(
  projectId: string | undefined,
  cities: readonly { slug: string; name: string }[],
): string | null {
  const signedIn = useAuth().state.kind === 'signed_in';
  const on = projectContextOn(useFeatures()) && signedIn;
  const [named, setNamed] = useState<string | null>(null);
  useEffect(() => {
    if (!on) return;
    let live = true;
    void (async () => {
      try {
        const id =
          projectId ??
          (await spineApi.projects()).data.find(
            (p) => p.invite_id === null && (p.role === 'owner' || p.role === 'editor'),
          )?.id;
        if (!id) return;
        const context = await projectContextApi.read(id);
        if (live) setNamed(context.place?.city ?? null);
      } catch {
        // No readable project: no city is assumed.
      }
    })();
    return () => {
      live = false;
    };
  }, [on, projectId]);
  if (!named) return null;
  const want = slugOf(named);
  return cities.find((c) => c.slug === want || slugOf(c.name) === want)?.slug ?? null;
}

import { useEffect, useState } from 'react';
import { spineApi } from '@/lib/project-spine';

type Own = {
  /** Projects this member may edit that hold no plan yet, the one changed last first. */
  free: readonly { id: string; name: string }[];
  /** The one chosen to begin with: never the loose one; null is a new project. */
  first: string | null;
  /** The names of every project they belong to. */
  names: readonly string[];
};
const NONE: Own = { free: [], first: null, names: [] };
const MOST = 4;
/** The project the server makes for looks saved outside a home: never the first guess for a plan. */
const LOOSE = 'My designs';

/**
 * Where a new plan belongs: a member who told Tatva about their home already has a project for it,
 * and the plan used to make a second one of the same name. A failed read offers nothing.
 */
export function usePlanlessProjects(active: boolean): Own {
  const [own, setOwn] = useState<Own>(NONE);
  useEffect(() => {
    if (!active) return;
    let live = true;
    Promise.all([spineApi.projects(), spineApi.cards()]).then(
      ([list, cards]) => {
        if (!live) return;
        const mine = list.data.filter((p) => p.invite_id === null);
        const free = mine
          .filter((p) => p.role === 'owner' || p.role === 'editor')
          .filter((p) => cards.get(p.id)?.rooms === null)
          .sort(
            (a, b) =>
              Number(a.name === LOOSE) - Number(b.name === LOOSE) ||
              b.last_activity_at.localeCompare(a.last_activity_at),
          )
          .slice(0, MOST)
          .map((p) => ({ id: p.id, name: p.name }));
        const top = free[0];
        setOwn({
          names: mine.map((p) => p.name),
          free,
          first: top && top.name !== LOOSE ? top.id : null,
        });
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [active]);
  return own;
}

/** "My home", or "My home 2" when they already have one of that name. */
export function unusedName(name: string, used: readonly string[]): string {
  const taken = new Set(used.map((n) => n.trim().toLowerCase()));
  let next = name;
  for (let n = 2; taken.has(next.toLowerCase()); n += 1) next = `${name} ${n}`;
  return next;
}

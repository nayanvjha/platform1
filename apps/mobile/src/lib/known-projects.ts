import type { SpineProject } from '@tatva/contracts';
import { cacheScope } from './offline-cache';

/**
 * The member's own projects this phone has already read, by id and per account. A shared
 * `/projects/<id>` link to one of them opens without asking the server what the id is (UX-07 AC-6).
 * In memory only: the project's own page still decides whether it may be opened.
 */
const known = new Map<string, Map<string, SpineProject>>();
const scope = () => cacheScope() ?? 'anon';

/** The whole list, as just read: a project that has left it is no longer known. */
export function noteOwnProjects(list: readonly SpineProject[]): void {
  known.set(scope(), new Map(list.filter((p) => p.invite_id === null).map((p) => [p.id, p])));
}

export const isKnownProject = (id: string): boolean => known.get(scope())?.has(id) ?? false;

/** What the list said of it, so its page can open with its name while the page itself is read. */
export const knownProject = (id: string): SpineProject | null =>
  known.get(scope())?.get(id) ?? null;

export const forgetKnownProjects = () => known.clear();

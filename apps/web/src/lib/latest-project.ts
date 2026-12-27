import { LastOpened, SpineProjectList, type SpineProject } from '@tatva/contracts';
import { memberFetch } from './member-api';

/** The project "Continue" opens, and the page it was left on. */
export interface LatestWebProject {
  id: string;
  name: string;
  href: string;
}

/** The most recently active project the member belongs to (an unanswered invitation is not one). */
export function latestOf(list: readonly SpineProject[]): SpineProject | null {
  return list
    .filter((p) => p.invite_id === null)
    .reduce<SpineProject | null>(
      (top, p) => (top === null || p.last_activity_at > top.last_activity_at ? p : top),
      null,
    );
}

const enc = encodeURIComponent;

/**
 * The phone's `useLatestProject` for the web: the Project or Job opened last (INT-08, on any
 * device), else the project that changed last. Null when the member has none; undefined when it
 * could not be read, so "no project" is never said by mistake.
 */
export async function latestProject(
  /** `mvx_journey_notices`: the server remembers what was opened last. */
  lastOpened: boolean,
): Promise<LatestWebProject | null | undefined> {
  if (lastOpened) {
    const r = await memberFetch('/me/last-project', LastOpened);
    const last = r.ok ? r.data.last : null;
    if (last)
      return {
        id: last.project_id,
        name: last.name,
        href: `/projects/${enc(last.project_id)}${last.job_id ? `/jobs/${enc(last.job_id)}` : ''}`,
      };
  }
  const list = await memberFetch('/me/projects', SpineProjectList);
  if (!list.ok) return undefined;
  const top = latestOf(list.data.data);
  return top ? { id: top.id, name: top.name, href: `/projects/${enc(top.id)}` } : null;
}

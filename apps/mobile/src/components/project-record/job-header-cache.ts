import type { Project } from '@tatva/contracts';

/**
 * 104 V1 and D1: the job's app bar and tab strip stay live while the body loads, which needs the
 * title, the counterpart and the waiting count before the read returns.
 *
 * This holds them in memory for the life of the app process only, and `job-header-cache.test.ts`
 * pins exactly which screens fill it and what a cold open shows. Two corrections to DEV-10 in one
 * day both described this wrongly, because nothing tested it.
 *
 * Who writes it: the milestones, issues and handover screens, on a good read. Who reads it: the
 * milestones and issues screens. **The job overview does not write it**, so arriving at a tab from
 * the overview is still a cold open: the bar shows the plain tab word with no subtitle and no strip.
 *
 * Nothing is written to the phone's storage from here. That is not because storage is forbidden:
 * FC-16 assumed nothing about a job was stored, and that was false (see R-06, the activity read
 * already writes titles, names and dates for 24 hours). It stays in memory until that retention is
 * fixed, so this does not make it worse.
 */
export interface JobHeader {
  title: string;
  counterpart: string;
  homeProject: string | null;
  /**
   * 104 V1: how many things wait on the viewer, or **undefined when that is not yet known**.
   * Undefined is not zero. A partial header written by a screen that holds no count leaves this
   * unset, and `JobTabs` then draws the strip with no badge rather than a badge reading "0", which
   * would state as fact that nothing waits on you.
   */
  waiting?: number;
}

const headers = new Map<string, JobHeader>();

export function rememberJobHeader(project: Project, counterpart: string): void {
  headers.set(project.id, {
    title: project.title,
    counterpart,
    homeProject: project.my_side === 'homeowner' ? (project.home_project_name ?? null) : null,
    waiting: project.waiting_count ?? project.needs_me.length,
  });
}

/**
 * 104 V1: what a screen holding only a job summary can offer, such as the project hub's execution
 * shortcut, which pushes straight into a tab.
 *
 * `waiting` is the server's own `HomeProjectJob.waiting_count` (option 1) when it sent one, which
 * is what lets the hub route draw the badge the reference shows. The server omits it, or sends
 * null, for a member who is party to neither side of the job, and null must stay "not known",
 * never 0: a badge reading "0" states as fact that nothing waits on you.
 *
 * `homeProject` stays null here on purpose. The hub knows its own name, so passing it down looks
 * free, but `toProject` withholds the home project name from the professional side (the DEV-04
 * gate), and a professional can be standing on that hub. Carrying it through on the client would
 * route round a server-side privacy gate from the screen above it, which is what FC-17 refused.
 *
 * It never replaces a header that already carries a count, so arriving from the hub after a real
 * read does not throw away the better header and lose the badge.
 */
export function rememberPartialJobHeader(
  id: string,
  title: string,
  counterpart: string,
  waiting?: number | null,
): void {
  const held = headers.get(id);
  if (held && held.waiting !== undefined) return;
  headers.set(id, {
    title,
    counterpart,
    homeProject: null,
    waiting: waiting ?? undefined,
  });
}

export function jobHeader(id: string): JobHeader | null {
  return headers.get(id) ?? null;
}

/** Cleared on sign-out, so a second account never reads the first one's job titles. */
export function forgetJobHeaders(): void {
  headers.clear();
}

import type { Project } from '@tatva/contracts';

/**
 * 104 V1 and D1: the job's app bar and tab strip stay live while the body loads, which needs the
 * title, the counterpart and the waiting count before the read returns.
 *
 * This holds them in memory for the life of the app process only. Nothing is written to the phone's
 * storage: milestones, money and snags are job records, and keeping them at rest on the device is a
 * privacy decision the founder has not taken (FC-16). So moving between a job's tabs, or going back
 * into a job you opened a moment ago, shows the real header at once, while the first cold open of a
 * job still shows no title rather than a guessed one.
 */
export interface JobHeader {
  title: string;
  counterpart: string;
  homeProject: string | null;
  waiting: number;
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

export function jobHeader(id: string): JobHeader | null {
  return headers.get(id) ?? null;
}

/** Cleared on sign-out, so a second account never reads the first one's job titles. */
export function forgetJobHeaders(): void {
  headers.clear();
}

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

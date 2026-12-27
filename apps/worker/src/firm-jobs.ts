import { AsyncLocalStorage } from 'node:async_hooks';
import type { FirmScope } from '@tatva/db';
import {
  AI_RETENTION_JOB,
  AI_USAGE_RESET_JOB,
  GEOM_CACHE_SWEEP_JOB,
  GEOM_REAPER_JOB,
  PROJECT_EXPORT_SWEEP_JOB,
} from '@tatva/storage';
import type { Job } from 'bullmq';
import type { Sql } from 'postgres';
import { AI_REAPER_JOB } from './ai/reaper';
import { PLAN_SHEETS_SWEEP_JOB } from './jobs/plan-sheets';
import { PURGE_JOB } from './jobs/purge';
import { FILE_PURGE_JOB } from './media/purge-files';

const store = new AsyncLocalStorage<FirmScope>();

/** The firm the running job works for, read by the database client before every query. */
export const jobScope = (): FirmScope | undefined => store.getStore();

/**
 * The sweeps that only age rows out. They are given every firm, because a row they cannot see looks
 * like a row that is gone, and a file still in use would then be deleted. Every other job without a
 * firm sees no firm's rows. A new name here needs the same reason.
 */
export const EVERY_FIRM_JOBS: ReadonlySet<string> = new Set([
  FILE_PURGE_JOB,
  PURGE_JOB,
  GEOM_REAPER_JOB,
  GEOM_CACHE_SWEEP_JOB,
  AI_REAPER_JOB,
  AI_RETENTION_JOB,
  AI_USAGE_RESET_JOB,
  PLAN_SHEETS_SWEEP_JOB,
  PROJECT_EXPORT_SWEEP_JOB,
]);

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/**
 * Runs a job for the firm written on it. The name on the job opens nothing by itself: the
 * record it asks for must belong to that firm too, or the job finds no row. A retry reads the same
 * job data, so it works for the same firm.
 */
export async function runForFirm<T>(
  sql: Sql,
  job: Pick<Job, 'name' | 'data'>,
  work: () => Promise<T>,
): Promise<T> {
  const data = (job.data ?? {}) as { firm_id?: unknown };
  let firmIds: string[] = [];
  if (data.firm_id !== undefined) {
    if (typeof data.firm_id !== 'string' || !UUID.test(data.firm_id))
      throw new Error('job names no valid firm');
    firmIds = [data.firm_id];
  } else if (EVERY_FIRM_JOBS.has(job.name)) {
    const [row] = await sql<{ firms: string[] }[]>`SELECT tatva_all_firms() AS firms`;
    firmIds = row!.firms;
  }
  // Awaited inside, because a query is sent only when it is awaited.
  return firmIds.length === 0 ? work() : store.run({ firmIds }, async () => await work());
}

/** A processor for a BullMQ worker, with each job run for its own firm. */
export const forItsFirm =
  <D, R>(sql: Sql, processor: (job: Job<D>, token?: string) => Promise<R>) =>
  (job: Job<D>, token?: string): Promise<R> =>
    runForFirm(sql, job, () => processor(job, token));

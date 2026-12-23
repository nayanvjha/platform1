import { z } from './zod';

/**
 * INT-08 FR-3: where a member left off, one record per account, so Home continues there on the phone
 * and on the web (`GET` and `PUT /me/last-project`, behind `mvx_journey_notices`; 404 while off).
 */
const id = z.uuid();

/** Sent on opening a Project hub, or a Job (the server finds the Job's Project). */
export const SetLastOpened = z
  .discriminatedUnion('kind', [
    z.object({ kind: z.literal('project'), id }).strict(),
    z.object({ kind: z.literal('job'), id }).strict(),
  ])
  .openapi('SetLastOpened');
export type SetLastOpened = z.infer<typeof SetLastOpened>;

/**
 * `last` is null when nothing was opened yet, or it can no longer be continued: archived, deleted,
 * or no longer the member's. `job_id` is null when the Project itself was open, or the Job has ended.
 */
export const LastOpened = z
  .object({
    last: z.object({ project_id: id, name: z.string(), job_id: id.nullable() }).nullable(),
  })
  .openapi('LastOpened');
export type LastOpened = z.infer<typeof LastOpened>;

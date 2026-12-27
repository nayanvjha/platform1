import { z } from './zod';

/** Why a client's room waits on a person of the firm. In the order it is shown. */
export const FirmTodayKind = z.enum([
  /** The client asked for a change on the proposal's link, and nothing was made since. */
  'change_asked',
  /** The proposal's last day has passed without a yes. */
  'proposal_expired',
  /** The design moved on after its newest proposal. */
  'design_moved_on',
  /** The client's words are in, and nothing is designed yet. */
  'check_brief',
  /** Designed, and never proposed. */
  'make_proposal',
]);
export type FirmTodayKind = z.infer<typeof FirmTodayKind>;

export const FirmTodayItem = z
  .object({
    kind: FirmTodayKind,
    job_id: z.uuid(),
    room_id: z.uuid(),
    job: z.string(),
    client: z.string(),
    /** The change in the client's own words. */
    note: z.string().nullable(),
    since: z.iso.datetime({ offset: true }),
  })
  .strict();
export type FirmTodayItem = z.infer<typeof FirmTodayItem>;

export const FirmToday = z
  .object({
    items: z.array(FirmTodayItem).max(100),
    /** Proposals that wait on a client, so on nobody in the firm. */
    with_clients: z.number().int().min(0),
  })
  .strict();
export type FirmToday = z.infer<typeof FirmToday>;

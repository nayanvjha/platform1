import { AiRunSummary } from './ai';
import { ApprovalInboxItem } from './approval-inbox';
import { BoardCard } from './boards';
import { ConversationSummary } from './conversations';
import { ProfessionalCard } from './discovery';
import { ProjectAssetKind, ProjectRole } from './project-spine';
import { PublicImage } from './refs';
import { z } from './zod';

/**
 * A1 Home hub (prompt 70.2, A1-PLAN section 5): what the homeowner can pick up, read by
 * `GET /home/continue`. A new route rather than new keys on `HomeFeed`, because installed builds
 * parse `HomeFeed` strictly (D-FO-06, D-A1-01). Each source stands alone: one that throws is
 * `failed` and the others still answer; one whose `features.*` switch is off is `off` and never read.
 */

/** At most two conversations on H-11 (70.2); boards and AI designs can fill the other rows. */
export const HOME_CONTINUE_LIMITS = { conversations: 2, boards: 4, ai_designs: 4 } as const;

const failed = z.object({ status: z.literal('failed') }).strict();
const off = z.object({ status: z.literal('off') }).strict();
const ok = <T extends z.ZodType>(item: T, max: number) =>
  z.object({ status: z.literal('ok'), items: z.array(item).max(max) }).strict();

export const HomeContinue = z
  .object({
    conversations: z.discriminatedUnion('status', [
      ok(ConversationSummary, HOME_CONTINUE_LIMITS.conversations),
      failed,
    ]),
    /** Own boards with at least one item, most recently edited first; `off` while `features.boards` is off. */
    boards: z.discriminatedUnion('status', [
      ok(BoardCard, HOME_CONTINUE_LIMITS.boards),
      failed,
      off,
    ]),
    /**
     * Own AI designs, newest first: generating, failed, or finished with a kept concept (D-A1-04);
     * `off` while `features.ai` is off.
     */
    ai_designs: z.discriminatedUnion('status', [
      ok(AiRunSummary, HOME_CONTINUE_LIMITS.ai_designs),
      failed,
      off,
    ]),
    /** D-70-3 over the sources that answered: true shows H-11, false H-10. */
    has_continuable: z.boolean(),
  })
  .strict();
export type HomeContinue = z.infer<typeof HomeContinue>;

// ---------------------------------------------------------------------------------------------
// R-05-home (design parity 015, 016, 017; UXP-06 as design input): `GET /me/home`

/**
 * The blocks a signed-in Home is built from. The order per face is the setting `home.blocks`
 * (D-NS-01 stays open: the founder can reorder without a deploy); a missing or bad row uses
 * `HOME_BLOCKS_DEFAULT`, which follows the 015 and 016 references.
 */
export const HOME_BLOCK_IDS = ['continue', 'projects', 'waiting', 'jobs', 'saved'] as const;
export const HomeBlockId = z.enum(HOME_BLOCK_IDS);
export type HomeBlockId = z.infer<typeof HomeBlockId>;

export const HomeBlocksSetting = z
  .object({
    homeowner: z.array(HomeBlockId).max(6),
    professional: z.array(HomeBlockId).max(6),
  })
  .strict();
export type HomeBlocksSetting = z.infer<typeof HomeBlocksSetting>;

/** 015: Continue, Your projects, Waiting on you. 016: Continue, Jobs in progress, then the rest. */
export const HOME_BLOCKS_DEFAULT: HomeBlocksSetting = {
  homeowner: ['continue', 'projects', 'waiting', 'saved'],
  professional: ['continue', 'jobs', 'projects', 'waiting', 'saved'],
};

export const ME_HOME_LIMITS = { continue: 3, projects: 6, waiting: 5, jobs: 4, saved: 12 } as const;

const meId = z.uuid();
const meInstant = z.iso.datetime({ offset: false });
const meFailed = z.object({ status: z.literal('failed') }).strict();
const meOff = z.object({ status: z.literal('off') }).strict();
const meOk = <T extends z.ZodType>(item: T, max: number) =>
  z.object({ status: z.literal('ok'), items: z.array(item).max(max) }).strict();
const meOkTotal = <T extends z.ZodType>(item: T, max: number) =>
  z
    .object({
      status: z.literal('ok'),
      items: z.array(item).max(max),
      /** Every matching record, not only the ones listed. */
      total: z.number().int().min(0),
    })
    .strict();

/** A home project the caller owns or is an active member of; never sent otherwise. */
export const HomeProjectRef = z.object({ id: meId, name: z.string().min(1).max(200) }).strict();
export type HomeProjectRef = z.infer<typeof HomeProjectRef>;

export const MeHomeContinueKind = z.enum(['plan', 'canvas', 'room_design', 'board']);
export type MeHomeContinueKind = z.infer<typeof MeHomeContinueKind>;

/** 015 V4, 016 V3: the caller's own work, newest edit first, across kinds. */
export const MeHomeContinueItem = z
  .object({
    kind: MeHomeContinueKind,
    id: meId,
    title: z.string().min(1).max(200),
    updated_at: meInstant,
    home_project: HomeProjectRef.nullable(),
    /** A public picture where the kind has one (a board's cover); else the client draws the kind. */
    image: PublicImage.nullable(),
  })
  .strict();
export type MeHomeContinueItem = z.infer<typeof MeHomeContinueItem>;

/** 015 V5, V6: a project row with the count of things waiting on the caller in it. */
export const MeHomeProject = z
  .object({
    id: meId,
    name: z.string().min(1).max(200),
    role: ProjectRole,
    /** True when `GET /home-projects/{id}/cover/image` has a picture to give. */
    has_cover: z.boolean(),
    asset_count: z.number().int().min(0),
    last_activity_at: meInstant,
    waiting_count: z.number().int().min(0),
  })
  .strict();
export type MeHomeProject = z.infer<typeof MeHomeProject>;

/**
 * 015 V7, 016 V6: one thing waiting on the caller. Job kinds come from the shared waiting formula
 * (`waitingCountOf`), so `count` adds up to the same number the job's own badge shows; the others
 * are the records the matching notifications are sent for.
 */
export const MeHomeWaitingKind = z.enum([
  'review_estimate',
  'review_change',
  'send_estimate',
  'confirm_milestones',
  'check_snags',
  'accept_handover',
  'invite',
  'plan_review',
  'site_visit',
  'plan_approval',
]);
export type MeHomeWaitingKind = z.infer<typeof MeHomeWaitingKind>;

export const MeHomeWaitingItem = z
  .object({
    kind: MeHomeWaitingKind,
    /** The record itself: the job, membership, review, visit or approval. */
    id: meId,
    /** What the row opens: the job, the home project (invite) or the plan. */
    subject_id: meId,
    count: z.number().int().min(1),
    /** The person asking, first name only; null for job kinds and approvals. */
    actor_first_name: z.string().min(1).max(60).nullable(),
    /** Job kinds only: the job title, which both parties can see. */
    job_title: z.string().min(1).max(200).nullable(),
    /** Withheld (null) where the caller may not see it: the professional side of a job (DEV-04). */
    home_project: HomeProjectRef.nullable(),
    /** The sent estimate's total, homeowner side of `review_estimate` and `review_change` only. */
    amount_paise: z.number().int().min(0).nullable(),
    created_at: meInstant,
  })
  .strict();
export type MeHomeWaitingItem = z.infer<typeof MeHomeWaitingItem>;

/** 016 V5: a job where the caller is the professional. No home project name (DEV-04). */
export const MeHomeJob = z
  .object({
    id: meId,
    title: z.string().min(1).max(200),
    status: z.enum(['proposed', 'active', 'handover']),
    client_first_name: z.string().min(1).max(60).nullable(),
    /** Active jobs: the next milestone not yet confirmed. Null otherwise. */
    next: z
      .object({
        title: z.string().min(1).max(200),
        due_date: z.iso.date().nullable(),
      })
      .strict()
      .nullable(),
    updated_at: meInstant,
    /**
     * 088: the newest progress photo on the job, null where there is none to show. Only to a client
     * that lists `job_photo` in `x-tatva-client-features`.
     */
    image: PublicImage.nullable().optional(),
  })
  .strict();
export type MeHomeJob = z.infer<typeof MeHomeJob>;

/** 016 V6: what the caller added to their projects, newest first. */
export const MeHomeSaved = z
  .object({
    asset_id: meId,
    kind: ProjectAssetKind,
    title: z.string().min(1).max(200).nullable(),
    home_project: HomeProjectRef,
    created_at: meInstant,
  })
  .strict();
export type MeHomeSaved = z.infer<typeof MeHomeSaved>;

/**
 * `GET /me/home`. A new route, so no installed build parses it. Each block stands alone: one whose
 * source throws is `failed` and the others still answer; one whose switch is off is `off`.
 */
export const MeHome = z
  .object({
    face: z.enum(['homeowner', 'professional']),
    order: z.array(HomeBlockId).max(6),
    continue: z.discriminatedUnion('status', [
      meOk(MeHomeContinueItem, ME_HOME_LIMITS.continue),
      meFailed,
    ]),
    projects: z.discriminatedUnion('status', [
      meOkTotal(MeHomeProject, ME_HOME_LIMITS.projects),
      meFailed,
      meOff,
    ]),
    waiting: z.discriminatedUnion('status', [
      meOkTotal(MeHomeWaitingItem, ME_HOME_LIMITS.waiting),
      meFailed,
    ]),
    jobs: z.discriminatedUnion('status', [
      meOkTotal(MeHomeJob, ME_HOME_LIMITS.jobs),
      meFailed,
      meOff,
    ]),
    saved: z.discriminatedUnion('status', [
      meOk(MeHomeSaved, ME_HOME_LIMITS.saved),
      meFailed,
      meOff,
    ]),
  })
  .strict();
export type MeHome = z.infer<typeof MeHome>;

/**
 * `GET /me/home/more`: the professional Home's later blocks (088 V9 and V10, 016 V6). A new route
 * rather than new keys on `MeHome`, because installed builds parse that strictly.
 */
export const ME_HOME_MORE_LIMITS = { sent: 3, briefs: 3, professionals: 6 } as const;

/** 088 V10: a project shared with an enquiry that the professional has not read yet. */
export const MeHomeBrief = z
  .object({
    share_id: meId,
    conversation_id: meId,
    project_name: z.string().min(1).max(120),
    homeowner_first_name: z.string().min(1).max(60).nullable(),
    /** The share carries the project's brief; otherwise it is boards or plans only. */
    has_brief: z.boolean(),
    shared_at: meInstant,
  })
  .strict();
export type MeHomeBrief = z.infer<typeof MeHomeBrief>;

export const MeHomeMore = z
  .object({
    /** What the professional sent that the client has not answered: `GET /me/approvals` `open`. */
    sent: z.discriminatedUnion('status', [
      meOkTotal(ApprovalInboxItem, ME_HOME_MORE_LIMITS.sent),
      meFailed,
      meOff,
    ]),
    briefs: z.discriminatedUnion('status', [
      meOkTotal(MeHomeBrief, ME_HOME_MORE_LIMITS.briefs),
      meFailed,
    ]),
    /** Other professionals on the caller's home projects, public profiles only. */
    professionals: z.discriminatedUnion('status', [
      meOk(ProfessionalCard, ME_HOME_MORE_LIMITS.professionals),
      meFailed,
      meOff,
    ]),
  })
  .strict();
export type MeHomeMore = z.infer<typeof MeHomeMore>;

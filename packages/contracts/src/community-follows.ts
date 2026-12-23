import { RoomType } from './portfolio';
import { LocalityRef, PublicImage } from './refs';
import { z } from './zod';

const id = z.uuid();
const isoInstant = z.iso.datetime({ offset: false });

/**
 * PT-09 (TATVA-MVP-EXPERIENCE): homes, follow and Following, behind `mvx_community_follows` (404 while
 * off). A follow is private to the member who made it: no payload anywhere carries a list or a
 * count of followers, and the professional is never told who follows them.
 */

/**
 * Every working limit of follows and photo questions, stored in one settings row
 * (`community.limits`). All are proposals waiting for the founder's confirmation, not measured
 * figures.
 */
export const CommunityLimitsSetting = z
  .object({
    /** FR-4: professionals and boards one member may follow. */
    follows_max: z.number().int().min(1).max(5000).default(200),
    /** FR-6: questions one member may ask in 24 hours. */
    questions_per_day: z.number().int().min(1).max(100).default(3),
    question_min_chars: z.number().int().min(1).max(100).default(5),
    question_max_chars: z.number().int().min(20).max(1000).default(280),
    answer_max_chars: z.number().int().min(20).max(2000).default(1000),
    /** FR-7: how long the professional has. */
    answer_hours: z.number().int().min(1).max(720).default(72),
    /** FR-8: the answer-rate rule for the Ask control. */
    rate_window_days: z.number().int().min(1).max(365).default(90),
    rate_min_questions: z.number().int().min(1).max(1000).default(5),
    rate_min_percent: z.number().int().min(0).max(100).default(50),
  })
  .strict();
export type CommunityLimitsSetting = z.infer<typeof CommunityLimitsSetting>;
export const COMMUNITY_LIMITS_KEY = 'community.limits';

export const FollowKind = z.enum(['professional', 'board']);
export type FollowKind = z.infer<typeof FollowKind>;

/** The answer to `PUT /follows/{kind}/{id}`: the caller's own state, nothing about anyone else. */
export const FollowState = z
  .object({ kind: FollowKind, id, following: z.literal(true) })
  .strict();
export type FollowState = z.infer<typeof FollowState>;

const slug = z
  .string()
  .max(60)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);

export const HomesQuery = z
  .object({
    cursor: z.string().max(600).optional(),
    limit: z.coerce.number().int().min(1).max(30).optional(),
    /** A city's slug, as on localities (`gurugram`). */
    city: slug.optional(),
    room: RoomType.optional(),
    /** A style's slug. */
    style: slug.optional(),
  })
  .strict();
export type HomesQuery = z.infer<typeof HomesQuery>;

export const FollowingQuery = HomesQuery.pick({ cursor: true, limit: true }).strict();
export type FollowingQuery = z.infer<typeof FollowingQuery>;

/** The professional as a home story names them. */
export const HomeStoryProfessional = z
  .object({ id, slug: z.string(), display_name: z.string(), is_sample: z.boolean() })
  .strict();
export type HomeStoryProfessional = z.infer<typeof HomeStoryProfessional>;

/** FR-2: one published project of a verified professional. Never its size, budget or client. */
export const HomeStory = z
  .object({
    project_id: id,
    title: z.string(),
    room_type: RoomType.nullable(),
    city_slug: z.string().nullable(),
    area: LocalityRef.nullable(),
    published_at: isoInstant,
    cover: PublicImage,
    photo_count: z.number().int().min(1),
    professional: HomeStoryProfessional,
  })
  .strict();
export type HomeStory = z.infer<typeof HomeStory>;

export const HomesPage = z
  .object({ data: z.array(HomeStory), next_cursor: z.string().nullable() })
  .strict();
export type HomesPage = z.infer<typeof HomesPage>;

/**
 * What the Ask place on a home's photos shows (FR-8): the question form, "Request a consultation"
 * instead, or nothing (questions are switched off, or it is the caller's own home).
 */
export const AskControl = z.enum(['ask', 'consultation', 'none']);
export type AskControl = z.infer<typeof AskControl>;

/** What the caller may do on one home story; the project itself is `GET /portfolio-projects/{id}`. */
export const HomeStoryState = z
  .object({
    project_id: id,
    professional: HomeStoryProfessional,
    /** False for a guest. */
    following: z.boolean(),
    can_follow: z.boolean(),
    ask: AskControl,
  })
  .strict();
export type HomeStoryState = z.infer<typeof HomeStoryState>;

export const FollowedBoard = z
  .object({
    /** The publication's id, as in its public address. */
    id,
    title: z.string(),
    display_name: z.string(),
    published_at: isoInstant,
  })
  .strict();
export type FollowedBoard = z.infer<typeof FollowedBoard>;

/**
 * FR-5: homes published by the professionals the caller follows, newest first. `professionals` and
 * `boards` are the caller's own follows, sent on the first page only (empty after it).
 */
export const FollowingPage = z
  .object({
    data: z.array(HomeStory),
    next_cursor: z.string().nullable(),
    professionals: z.array(HomeStoryProfessional),
    boards: z.array(FollowedBoard),
  })
  .strict();
export type FollowingPage = z.infer<typeof FollowingPage>;

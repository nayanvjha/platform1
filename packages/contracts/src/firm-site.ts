import { z } from './zod';

const uuid = z.uuid();
const moment = z.iso.datetime({ offset: true });

/** The steps of making and fitting a room, in the order the work is done. */
export const SiteStage = z.enum(['measured', 'boards_cut', 'made', 'delivered', 'fitted']);
export type SiteStage = z.infer<typeof SiteStage>;

export const SITE_QUESTION_MAX = 120;
export const SITE_ANSWER_MAX = 500;
export const SITE_QUESTIONS_MOST = 100;
/** On one stage or one question. */
export const SITE_PHOTOS_MOST = 20;

export const SitePhoto = z
  .object({
    id: uuid,
    /** Short-lived signed addresses; null while the photo is still being checked. */
    thumb_path: z.string().nullable(),
    display_path: z.string().nullable(),
    added_at: moment,
  })
  .strict();
export type SitePhoto = z.infer<typeof SitePhoto>;

export const FirmSiteStage = z
  .object({
    stage: SiteStage,
    /** The day the firm gave. Null until somebody gives one: Tatva never makes one up. */
    due: z.iso.date().nullable(),
    late: z.boolean(),
    done_at: moment.nullable(),
    /** The version of the quote it was done against. */
    done_version: z.number().int().nullable(),
    /** Why the day was moved last, in the firm's words. */
    moved: z.string().nullable(),
    photos: z.array(SitePhoto),
  })
  .strict();
export type FirmSiteStage = z.infer<typeof FirmSiteStage>;

export const SiteQuestion = z
  .object({
    id: uuid,
    question: z.string(),
    asked_by: z.string().nullable(),
    asked_at: moment,
    due: z.iso.date().nullable(),
    late: z.boolean(),
    answer: z.string().nullable(),
    answered_by: z.string().nullable(),
    answered_at: moment.nullable(),
    photos: z.array(SitePhoto),
  })
  .strict();
export type SiteQuestion = z.infer<typeof SiteQuestion>;

export const FirmSite = z
  .object({
    /** The version the client agreed to. Null: there is no site work yet, and nothing below. */
    agreed: z
      .object({
        version: z.number().int(),
        at: moment,
        /** The room and its design version, when the quote was a proposal made from a room. */
        room_id: uuid.nullable(),
        design_version: z.number().int().nullable(),
        /** The room was changed after the client agreed, so it is not what is being built. */
        moved_on: z.boolean(),
      })
      .strict()
      .nullable(),
    /** Every room of the job that has a yes, the latest yes first. Each has steps of its own. */
    rooms: z
      .array(
        z
          .object({ room_id: uuid, title: z.string(), stages_done: z.number().int().min(0).max(5) })
          .strict(),
      )
      .max(200),
    /** False for a job that is done or dropped, and for a role that only reads. */
    can_write: z.boolean(),
    /** Always all five in order, or none before the client agreed. */
    stages: z.array(FirmSiteStage).max(5),
    /** Of the whole job. Open ones first, the soonest day first; then the answered ones, newest first. */
    questions: z.array(SiteQuestion).max(SITE_QUESTIONS_MOST),
  })
  .strict();
export type FirmSite = z.infer<typeof FirmSite>;

/** The room whose steps are meant; without it, whatever the client agreed to last. */
export const FirmSiteQuery = z.object({ room: uuid.optional() }).strict();
export type FirmSiteQuery = z.infer<typeof FirmSiteQuery>;

/** One thing at a time: the day, or whether the stage is done. */
export const SiteStagePut = z.union([
  z
    .object({
      due: z.iso.date(),
      /** Needed when a day was already given. */
      reason: z.string().trim().min(5).max(280).optional(),
    })
    .strict(),
  z.object({ done: z.boolean() }).strict(),
]);
export type SiteStagePut = z.infer<typeof SiteStagePut>;

export const SiteQuestionCreate = z
  .object({
    question: z.string().trim().min(1).max(SITE_QUESTION_MAX),
    due: z.iso.date().nullable(),
  })
  .strict();
export type SiteQuestionCreate = z.infer<typeof SiteQuestionCreate>;

export const SiteAnswerPut = z
  .object({ answer: z.string().trim().min(1).max(SITE_ANSWER_MAX) })
  .strict();
export type SiteAnswerPut = z.infer<typeof SiteAnswerPut>;

/** A photo that was already uploaded, put on one stage or one question. */
export const SitePhotoCreate = z.union([
  z.object({ file_id: uuid, stage: SiteStage }).strict(),
  z.object({ file_id: uuid, question_id: uuid }).strict(),
]);
export type SitePhotoCreate = z.infer<typeof SitePhotoCreate>;

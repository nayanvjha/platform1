import { ConversationCreated, EnquiryLookInput } from './conversations';
import { EnquiryProjectShareInput } from './enquiry-project-share';
import { RoomType } from './portfolio';
import { ProBudgetBand } from './professionals';
import { z } from './zod';

const id = z.uuid();
const isoInstant = z.iso.datetime({ offset: false });

/**
 * HZ-09: a structured consultation request on the first message of a conversation. Behind
 * `mvx_consultation` (404 while off). The message stays plain text for older apps; this carries the
 * same facts in a shape the professional can read at a glance and the pipeline (HZ-10) can count.
 * The professional sees only the fields the homeowner sent, never the home project's id.
 */
export const CONSULTATION_MESSAGE_MAX = 500;
export const CONSULTATION_WINDOWS_MAX = 3;
/** Tatva AI concepts one request may share. */
export const CONSULTATION_CONCEPTS_MAX = 5;
/** New consultation requests per member per day (spam control). */
export const CONSULTATION_PER_DAY = 5;

export const ConsultationTimeline = z.enum([
  'within_1_month',
  '1_to_3_months',
  '3_to_6_months',
  'exploring',
]);
export type ConsultationTimeline = z.infer<typeof ConsultationTimeline>;
export const CONSULTATION_TIMELINE_LABELS: Record<ConsultationTimeline, string> = {
  within_1_month: 'Within 1 month',
  '1_to_3_months': '1 to 3 months',
  '3_to_6_months': '3 to 6 months',
  exploring: 'Just exploring',
};

export const ConsultationMode = z.enum(['site_visit', 'video_call', 'message_first']);
export type ConsultationMode = z.infer<typeof ConsultationMode>;
export const CONSULTATION_MODE_LABELS: Record<ConsultationMode, string> = {
  site_visit: 'Site visit',
  video_call: 'Video call',
  message_first: 'Message first',
};

export const ConsultationPart = z.enum(['morning', 'afternoon', 'evening']);
export type ConsultationPart = z.infer<typeof ConsultationPart>;
/** One preferred time window: a day and a part of it. */
export const ConsultationWindow = z.object({ date: z.iso.date(), part: ConsultationPart }).strict();
export type ConsultationWindow = z.infer<typeof ConsultationWindow>;

export const ConsultationCreate = z
  .object({
    professional_id: id,
    /** The project the request is for; every field below is prefilled from it by the app. */
    home_project_id: id.optional(),
    room_type: RoomType,
    area_sqft: z.number().int().min(20).max(100000).optional(),
    budget_band: ProBudgetBand,
    timeline: ConsultationTimeline,
    locality_id: id.optional(),
    pincode: z
      .string()
      .regex(/^[1-9][0-9]{5}$/)
      .optional(),
    mode: ConsultationMode,
    windows: z.array(ConsultationWindow).max(CONSULTATION_WINDOWS_MAX).default([]),
    message: z.string().trim().min(1).max(CONSULTATION_MESSAGE_MAX).optional(),
    client_msg_id: id,
    /** Items ticked to share (existing grants; behind `enquiry_project_share`). Nothing by default. */
    project_share: EnquiryProjectShareInput.optional(),
    /**
     * FR-3: Tatva AI concepts ticked to share: versions of the homeowner's own room designs that are
     * on `home_project_id`. Each gets the existing conversation share of that one version. Behind
     * `enquiry_project_share`, `ai_redesign` and `sharing`.
     */
    concept_version_ids: z
      .array(id)
      .min(1)
      .max(CONSULTATION_CONCEPTS_MAX)
      .refine((ids) => new Set(ids).size === ids.length, { message: 'duplicate_id' })
      .optional(),
    /** INT-03 FR-6: the look sent with the request. Behind `mvx_look_search`; refused while off. */
    look: EnquiryLookInput.optional(),
    /** FR-2: "Update my project too". Only when true are the answers kept on `home_project_id`. */
    update_project: z.boolean().optional(),
  })
  .strict()
  .refine((v) => v.home_project_id || !(v.concept_version_ids || v.update_project), {
    message: 'project_required',
    path: ['home_project_id'],
  });
export type ConsultationCreate = z.infer<typeof ConsultationCreate>;

export const ConsultationStatus = z.enum(['requested', 'accepted', 'proposed', 'declined']);
export type ConsultationStatus = z.infer<typeof ConsultationStatus>;

export const ConsultationRequest = z
  .object({
    id,
    conversation_id: id,
    room_type: RoomType,
    area_sqft: z.number().int().nullable(),
    budget_band: ProBudgetBand,
    timeline: ConsultationTimeline,
    locality_id: id.nullable(),
    pincode: z.string().nullable(),
    mode: ConsultationMode,
    windows: z.array(ConsultationWindow),
    message: z.string().nullable(),
    status: ConsultationStatus,
    accepted_window: ConsultationWindow.nullable(),
    created_at: isoInstant,
    /** The homeowner's own project link; null for the professional. */
    home_project_id: id.nullable(),
  })
  .strict();
export type ConsultationRequest = z.infer<typeof ConsultationRequest>;

export const ConsultationCreated = ConversationCreated.extend({
  consultation: ConsultationRequest,
}).strict();
export type ConsultationCreated = z.infer<typeof ConsultationCreated>;

/**
 * The professional answers: accept one of the windows asked for, or propose another. `request_id`
 * is the request on their screen: 409 `INVALID_STATE` when the homeowner has sent a newer one.
 */
export const ConsultationRespond = z.discriminatedUnion('action', [
  z
    .object({
      action: z.literal('accept'),
      request_id: id,
      window_index: z.number().int().min(0).max(2),
    })
    .strict(),
  z.object({ action: z.literal('propose'), request_id: id, window: ConsultationWindow }).strict(),
]);
export type ConsultationRespond = z.infer<typeof ConsultationRespond>;

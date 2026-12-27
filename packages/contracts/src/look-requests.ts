import { LOOK_STYLE_MAX } from './look-filters';
import { ProBudgetBand } from './professionals';
import { z } from './zod';

/**
 * INT-03 FR-8 "Tell us what you need": when nobody fits a look, a homeowner may send it to Tatva's
 * staff (`POST /discovery/look-requests`, behind `mvx_look_search`, 404 while off). Staff look for
 * someone; no professional is told. It carries no phone number, address or project.
 */
export const LOOK_REQUEST_NOTE_MAX = 300;

/** Letters and hyphens only, so a number can never travel as a city or a trade. */
const wordSlug = z
  .string()
  .max(80)
  .regex(/^[a-z]+(?:-[a-z]+)*$/);

export const LookRequestCreate = z
  .object({
    style_ids: z.array(z.uuid()).max(LOOK_STYLE_MAX).default([]),
    /** Whom they look for, as the page says it. Alone it is not a request. */
    trade: wordSlug.optional(),
    budget_band: ProBudgetBand.optional(),
    city: wordSlug.optional(),
    /** Contact details in it answer 422 BLOCKED_TEXT (never echoed). */
    note: z.string().trim().min(1).max(LOOK_REQUEST_NOTE_MAX).optional(),
  })
  .strict()
  .refine((r) => r.style_ids.length > 0 || !!(r.budget_band ?? r.city ?? r.note), {
    message: 'nothing_to_send',
  });
export type LookRequestCreate = z.infer<typeof LookRequestCreate>;
export type LookRequestInput = z.input<typeof LookRequestCreate>;

export const LookRequestCreated = z.object({ id: z.uuid() }).strict();
export type LookRequestCreated = z.infer<typeof LookRequestCreated>;

export const LookRequestStatus = z.enum(['new', 'contacted', 'closed']);
export type LookRequestStatus = z.infer<typeof LookRequestStatus>;

/** One request as staff see it. The member's phone number is on the person record, never here. */
export const AdminLookRequest = z
  .object({
    id: z.uuid(),
    member: z.object({ id: z.uuid(), name: z.string().nullable() }).strict(),
    trade: z.string().nullable(),
    styles: z.array(z.string()),
    budget_band: ProBudgetBand.nullable(),
    city: z.string().nullable(),
    note: z.string().nullable(),
    status: LookRequestStatus,
    handled_by: z.string().nullable(),
    handled_at: z.iso.datetime({ offset: false }).nullable(),
    created_at: z.iso.datetime({ offset: false }),
  })
  .strict();
export type AdminLookRequest = z.infer<typeof AdminLookRequest>;

export const AdminLookRequestsQuery = z
  .object({ status: LookRequestStatus.default('new') })
  .strict();
export type AdminLookRequestsQuery = z.infer<typeof AdminLookRequestsQuery>;

/** `GET /admin/look-requests`: one status, longest waiting first, at most 200, and every count. */
export const AdminLookRequestList = z
  .object({
    data: z.array(AdminLookRequest),
    counts: z
      .object({
        new: z.number().int().min(0),
        contacted: z.number().int().min(0),
        closed: z.number().int().min(0),
      })
      .strict(),
  })
  .strict();
export type AdminLookRequestList = z.infer<typeof AdminLookRequestList>;

export const AdminLookRequestPatch = z.object({ status: LookRequestStatus }).strict();
export type AdminLookRequestPatch = z.infer<typeof AdminLookRequestPatch>;

/** The words on the phone and the website, one source. */
export const LOOK_REQUEST_COPY = {
  open: 'Tell us what you need',
  intro:
    'Tatva staff read this and look for someone. No professional is contacted or shown your request.',
  sending: 'What we will send',
  trade: 'Looking for',
  looks: 'Looks',
  budget: 'Budget',
  city: 'City',
  none: 'Not chosen',
  note: 'Add a note',
  noteHelp: 'For example, the room and when you want to start. No phone numbers, emails or links.',
  send: 'Send',
  busy: 'Sending',
  sent: 'Sent. Tatva staff will look for someone who fits. This is not a booking.',
  empty: 'Write a short note first, so we know what you need.',
  offline: 'You are offline. Connect to send this.',
  blocked: 'Remove phone numbers, emails and links from your note.',
  limit: 'You have sent several requests today. Try again tomorrow.',
  role: 'Switch to your homeowner profile to send this.',
  off: 'This is not available right now.',
  failed: 'We could not send this. Try again.',
} as const;

/** What to say when sending failed. The note stays where it was typed. */
export function lookRequestError(code: string, status: number): string {
  if (code === 'BLOCKED_TEXT') return LOOK_REQUEST_COPY.blocked;
  if (code === 'ROLE_REQUIRED') return LOOK_REQUEST_COPY.role;
  if (status === 429) return LOOK_REQUEST_COPY.limit;
  if (status === 404) return LOOK_REQUEST_COPY.off;
  return LOOK_REQUEST_COPY.failed;
}

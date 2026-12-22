import { CanvasShareRole } from './canvas-collab';
import { ProjectRole } from './project-spine';
import { z } from './zod';

/**
 * MB-07 (`mvx_moodboard_notes`): who can open one moodboard, for the phone's People sheet. The home
 * project's people come with their project role; a professional asked to look at this one moodboard and
 * the links that are still open are shown to the owner only.
 */
const isoInstant = z.iso.datetime({ offset: false });

export const CanvasAccessMember = z
  .object({
    /** The project membership, to change or remove; null for the owner. */
    member_id: z.uuid().nullable(),
    first_name: z.string().nullable(),
    role: ProjectRole,
    you: z.boolean(),
    /** Asked, and has not said yes yet. */
    pending: z.boolean(),
  })
  .strict();
export type CanvasAccessMember = z.infer<typeof CanvasAccessMember>;

/** A professional asked to this moodboard only. `id` is what `DELETE /canvas/shares/{id}` takes. */
export const CanvasInvite = z
  .object({
    id: z.uuid(),
    professional_id: z.uuid(),
    name: z.string(),
    role: CanvasShareRole,
    expires_at: isoInstant,
  })
  .strict();
export type CanvasInvite = z.infer<typeof CanvasInvite>;

export const CanvasAccessLink = z
  .object({
    id: z.uuid(),
    role: CanvasShareRole,
    created_at: isoInstant,
    expires_at: isoInstant,
  })
  .strict();
export type CanvasAccessLink = z.infer<typeof CanvasAccessLink>;

/** `GET /canvas/documents/{id}/access`. */
export const CanvasAccessList = z
  .object({
    can_manage: z.boolean(),
    project_id: z.uuid().nullable(),
    members: z.array(CanvasAccessMember),
    professionals: z.array(CanvasInvite),
    links: z.array(CanvasAccessLink),
    /** The project's shortlisted professionals who can be asked; empty for anyone but the owner. */
    shortlist: z.array(z.object({ professional_id: z.uuid(), name: z.string() }).strict()),
  })
  .strict();
export type CanvasAccessList = z.infer<typeof CanvasAccessList>;

/** `POST /canvas/documents/{id}/invites`. */
export const CanvasInviteCreate = z
  .object({
    professional_id: z.uuid(),
    role: CanvasShareRole.default('commenter'),
    expires_in_days: z.number().int().min(1).max(30).default(30),
  })
  .strict();
export type CanvasInviteCreate = z.infer<typeof CanvasInviteCreate>;

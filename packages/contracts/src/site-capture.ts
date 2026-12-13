import { MeasurementState } from './design';
import { PlanId } from './plan';
import { PlanRole } from './plan-share';
import { RoomType } from './portfolio';
import { z } from './zod';

/**
 * Design parity P2.10 (screens 106 to 111): site capture, room by room. A physical record of what
 * is on site: photos and measured sizes for each room of a home plan. The rooms are the plan's own
 * (`PlanScene.rooms`, tracker decision 6): no second rooms model. A capture never changes the plan
 * and never writes a plan length's `site_verified` (only a site visit submit does, DS-055).
 *
 * Each measurement's state follows its method and the on-site confirmation (D-TB-03,
 * `stateForSource` in `@tatva/design`): a tape or laser reading the person says they took in the
 * room is site verified; anything else is estimated. The server always recomputes it.
 *
 * Behind `features.plan_site_visit` (BF-141 / DS-055, seed 050), off until counsel reads the
 * wording: every route answers 404 while it is off.
 */

const isoInstant = z.iso.datetime({ offset: false });

/** Upper bounds per room (PROPOSED; no source names a number). */
export const SITE_CAPTURE_LIMITS = { photos_per_room: 20, measurements_per_room: 40 } as const;

/** Length, width and height are one value per room (a new reading replaces the old). */
export const CaptureKind = z.enum(['length', 'width', 'height', 'wall', 'opening', 'other']);
export type CaptureKind = z.infer<typeof CaptureKind>;
export const SINGLE_CAPTURE_KINDS: readonly CaptureKind[] = ['length', 'width', 'height'];

/** How it was measured: tape, laser meter, or the person's best guess (`assumed`). */
export const CaptureMethod = z.enum(['tape', 'laser', 'assumed']);
export type CaptureMethod = z.infer<typeof CaptureMethod>;

export const AddCaptureMeasurement = z
  .object({
    kind: CaptureKind,
    /** The name of a wall, opening or other reading ("North wall"); not sent for the three sizes. */
    label: z.string().trim().min(1).max(60).optional(),
    value_mm: z.number().int().min(1).max(100_000),
    method: CaptureMethod,
    /** "I measured this in the room" (D-TB-03). */
    on_site_confirmed: z.boolean(),
    note: z.string().trim().min(1).max(500).optional(),
  })
  .strict()
  .refine((b) => SINGLE_CAPTURE_KINDS.includes(b.kind) === (b.label === undefined), {
    message: 'A wall, opening or other reading needs a name; length, width and height do not.',
    path: ['label'],
  });
export type AddCaptureMeasurement = z.infer<typeof AddCaptureMeasurement>;

export const AddCapturePhoto = z.object({ file_id: z.uuid() }).strict();
export type AddCapturePhoto = z.infer<typeof AddCapturePhoto>;

export const PutCaptureNote = z.object({ note: z.string().trim().max(500).nullable() }).strict();
export type PutCaptureNote = z.infer<typeof PutCaptureNote>;

export const CapturePhoto = z
  .object({
    file_id: z.uuid(),
    /** Null while the file is still being checked (not servable yet). */
    url: z.string().nullable(),
    /** The same picture on this API (`GET /files/{id}/content`, signed), or null. */
    path: z.string().nullable(),
    added_at: isoInstant,
  })
  .strict();
export type CapturePhoto = z.infer<typeof CapturePhoto>;

export const CaptureMeasurement = z
  .object({
    id: z.uuid(),
    kind: CaptureKind,
    label: z.string().nullable(),
    value_mm: z.number().int(),
    method: CaptureMethod,
    on_site_confirmed: z.boolean(),
    state: MeasurementState,
    note: z.string().nullable(),
    /** The measurer's first name; null once they left Tatva. */
    measured_by: z.string().nullable(),
    measured_at: isoInstant,
  })
  .strict();
export type CaptureMeasurement = z.infer<typeof CaptureMeasurement>;

const CaptureHeader = {
  plan_id: z.uuid(),
  plan_title: z.string(),
  /** The caller's plan role: owners and editors capture; commenters and viewers only look. */
  my_role: PlanRole,
  /** The plan owner's first name, for "Shared by". */
  owner_first_name: z.string().nullable(),
};

export const CaptureRoomSummary = z
  .object({
    room_id: PlanId,
    name: z.string(),
    room_type: RoomType,
    photo_count: z.number().int().min(0),
    cover: CapturePhoto.nullable(),
    length_mm: z.number().int().nullable(),
    width_mm: z.number().int().nullable(),
    /** The weaker state of length and width; null until both are measured ("No size yet"). */
    size_state: MeasurementState.nullable(),
  })
  .strict();
export type CaptureRoomSummary = z.infer<typeof CaptureRoomSummary>;

export const SiteCaptureList = z
  .object({ ...CaptureHeader, rooms: z.array(CaptureRoomSummary) })
  .strict();
export type SiteCaptureList = z.infer<typeof SiteCaptureList>;

export const SiteCaptureRoom = z
  .object({
    ...CaptureHeader,
    room_id: PlanId,
    name: z.string(),
    room_type: RoomType,
    photos: z.array(CapturePhoto),
    /** Length, width and height first (in that order), then the rest oldest first. */
    measurements: z.array(CaptureMeasurement),
    note: z.string().nullable(),
    limits: z
      .object({
        photos_per_room: z.number().int().positive(),
        measurements_per_room: z.number().int().positive(),
      })
      .strict(),
  })
  .strict();
export type SiteCaptureRoom = z.infer<typeof SiteCaptureRoom>;

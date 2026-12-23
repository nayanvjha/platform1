import { z } from 'zod';
import { CanvasOpResult } from './canvas-documents';

/**
 * MB-03 cut out (`mvx_moodboard_cutout`): a copy of one picture on a moodboard with its background
 * removed, placed above the original. The original is never changed.
 */
export const CanvasCutoutBody = z.object({ element_id: z.uuid() }).strict();
export type CanvasCutoutBody = z.infer<typeof CanvasCutoutBody>;
export const CanvasCutoutStarted = z.object({ job_id: z.uuid() }).strict();
export type CanvasCutoutStarted = z.infer<typeof CanvasCutoutStarted>;

/** Why a picture cannot be cut out. `checking`: it was just added and is still being checked. */
export const CanvasCutoutRefusal = z.enum([
  'not_yours',
  'licence',
  'too_large',
  'not_a_picture',
  'checking',
]);
export type CanvasCutoutRefusal = z.infer<typeof CanvasCutoutRefusal>;

/** `GET /canvas/documents/{id}/cutout?element_id=`: asked when a picture is chosen. */
export const CanvasCutoutCheck = z
  .object({
    allowed: z.boolean(),
    reason: CanvasCutoutRefusal.nullable(),
    /** One already under way, or finished and not placed yet, so coming back picks it up. */
    job_id: z.uuid().nullable(),
  })
  .strict();
export type CanvasCutoutCheck = z.infer<typeof CanvasCutoutCheck>;

/** `GET /canvas/cutouts/{jobId}`. The first read after it is done places it; `placed` says what is new. */
export const CanvasCutoutState = z
  .object({
    status: z.enum(['queued', 'running', 'done', 'failed', 'cancelled']),
    element_id: z.uuid().nullable(),
    placed: CanvasOpResult.nullable(),
  })
  .strict();
export type CanvasCutoutState = z.infer<typeof CanvasCutoutState>;

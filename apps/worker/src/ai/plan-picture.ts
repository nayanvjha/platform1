import {
  PLAN_PICTURE_KIND,
  PlanPictureSource,
  type AiCapability,
  type PlanPictureChecks,
} from '@tatva/contracts';

/**
 * AHS-P07.1: the worker's narrow branch for a picture from a 3D view (a `plan_render` run with
 * `params.kind = 'plan_picture'`). One concept; the render is the only image and goes as the `base`
 * of the edit; the instruction is the pinned prompt row's fixed text; every output carries
 * `checks.source` from the run's params and whether the render reached the model.
 */
export function isPlanPicture(cap: AiCapability, params: Record<string, unknown>): boolean {
  return cap === 'plan_render' && params.kind === PLAN_PICTURE_KIND;
}

/**
 * Adapter notes that mean the render was not delivered (both image adapters drop an input they
 * cannot send and say so). Such an output is kept but marked, and never scored as made from the view.
 */
export const RENDER_NOT_DELIVERED_NOTES: readonly string[] = ['guide_dropped', 'reference_dropped'];

export function renderDelivered(notes: readonly string[]): boolean {
  return !notes.some((n) => RENDER_NOT_DELIVERED_NOTES.includes(n));
}

/** The run's source, checked; null when it is missing or malformed (the run then fails). */
export function pictureSource(params: Record<string, unknown>): PlanPictureSource | null {
  const parsed = PlanPictureSource.safeParse(params.source);
  return parsed.success ? parsed.data : null;
}

/** The checks stored on a picture output. */
export function pictureChecks(
  source: PlanPictureSource,
  notes: readonly string[],
): PlanPictureChecks {
  return { source, render_delivered: renderDelivered(notes) };
}

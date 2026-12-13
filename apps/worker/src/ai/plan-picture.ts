import { MEASUREMENT_RE, MONEY_RE } from '@tatva/ai';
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

/** The instruction cap of an image request (as `guidedRequest` slices). */
export const PICTURE_INSTRUCTION_MAX = 4_000;

export type PictureInstructionOutcome =
  | { ok: true; instruction: string; compiler_version: string | null }
  | { ok: false; reason: 'compiler_mismatch' | 'policy' | 'too_long' };

/**
 * AHS-P07.2: the words a picture run sends. A row with no `schema.compiler` (`picture.p1`) sends its
 * fixed words only, as before. A row naming a compiler (`picture.p2`) sends its fixed
 * keep-the-geometry words first, then the compiled room description the API stored in
 * `params.picture_prompt`, which must name the same compiler version. The compiled words are
 * checked again before sending: no digit, no measurement, no money figure (the hooks' own
 * patterns). Never cut mid-sentence: an instruction over the cap is refused.
 */
export function pictureInstructionFor(
  row: { template: string; schema: unknown },
  params: Record<string, unknown>,
): PictureInstructionOutcome {
  const schema = (
    typeof row.schema === 'string' ? JSON.parse(row.schema) : (row.schema ?? {})
  ) as Record<string, unknown>;
  const fixed = row.template.trim();
  const compiler = typeof schema.compiler === 'string' ? schema.compiler : null;
  if (compiler === null)
    return {
      ok: true,
      instruction: fixed.slice(0, PICTURE_INSTRUCTION_MAX),
      compiler_version: null,
    };
  const text = params.picture_prompt;
  if (params.prompt_compiler_version !== compiler || typeof text !== 'string')
    return { ok: false, reason: 'compiler_mismatch' };
  const words = text.trim();
  if (/\d/.test(words) || MEASUREMENT_RE.test(words) || MONEY_RE.test(words))
    return { ok: false, reason: 'policy' };
  const instruction = words ? `${fixed} ${words}` : fixed;
  if (instruction.length > PICTURE_INSTRUCTION_MAX) return { ok: false, reason: 'too_long' };
  return { ok: true, instruction, compiler_version: compiler };
}

import { z } from 'zod';
import { AiRunStatus } from './ai';
import { PlanCamera } from './plan';

/**
 * AHS-P07.1: a Tatva AI visual idea made from a view of the member's own saved plan version.
 *
 * The web captures the 3D view at a saved camera, uploads it as a private `ai_input` file and posts
 * `POST /plans/{id}/pictures`. The server checks the version and the picture, works out the source
 * hashes and queues one `plan_render` run (J-30) whose only image is the render, sent as the `base`
 * of an image edit with fixed keep-the-geometry words. The Gemini image API has no control-image
 * parameter (EXTERNAL-STACK-RESEARCH section 1.2), so none is claimed. Behind the
 * `plan_picture_from_view` switch (404 while off; off in every environment).
 */

/** The one picture size (3:2, the IE-M5 preferred aspect); the server refuses any other size. */
export const PLAN_PICTURE_SIZE = { width_px: 1536, height_px: 1024 } as const;
/** `ai_runs.params.kind` of a picture run (the worker's narrow branch keys on it). */
export const PLAN_PICTURE_KIND = 'plan_picture';
/**
 * The `plan_render` prompt row a picture run is pinned to. AHS-P07.2: `picture.p2` (seed 158,
 * inactive), whose schema names the picture prompt compiler; `picture.p1` (seed 155) stays as it
 * was and a run pinned to it keeps its fixed words only.
 */
export const PLAN_PICTURE_PROMPT_VERSION = 'picture.p2';
/** AHS-P07.1's row: the fixed keep-the-geometry words only. */
export const PLAN_PICTURE_PROMPT_VERSION_P1 = 'picture.p1';
/**
 * AHS-P07.2: the version of the picture prompt compiler (`pictureInstruction` in `@tatva/design`).
 * Stored on each run as `params.prompt_compiler_version` and in the pinned row's
 * `schema.compiler`; any change to the compiler's rules is a new version.
 */
export const PLAN_PICTURE_COMPILER_VERSION = 'pic-prompt@1';
/** The label every result view shows (CLAUDE.md naming rule). */
export const PLAN_PICTURE_LABEL = 'Tatva AI visual idea';

const hex64 = z.string().regex(/^[0-9a-f]{64}$/);

export const PlanPictureRequest = z
  .object({
    /** The plan version the view was drawn from; must be the plan's current saved version. */
    version: z.number().int().min(1),
    camera: PlanCamera,
    /**
     * The vertical field of view of the captured picture in degrees (45 orbit, 70 walk, narrower
     * when the view was cropped to 3:2). The server's line reference uses it.
     */
    fov_deg: z.number().min(10).max(120),
    /** The caller's own private `ai_input` file holding the PNG capture. */
    render_file_id: z.uuid(),
  })
  .strict();
export type PlanPictureRequest = z.infer<typeof PlanPictureRequest>;

/**
 * What a picture was made from (doc 26 section 2). Stored in `ai_runs.params.source` and copied to
 * `ai_run_outputs.checks.source` on every output; no new column.
 */
export const PlanPictureSource = z
  .object({
    plan_id: z.uuid(),
    plan_version: z.number().int().min(1),
    /** Spec hashes of every modelled piece on the camera's floor, sorted. */
    spec_hashes: z.array(hex64).max(500),
    camera_hash: hex64,
    render_sha256: hex64,
    /** sha256 of the canonical line drawing of the same camera (the AHS-P07.3 drift reference). */
    line_ref_sha256: hex64,
    width_px: z.number().int().min(1),
    height_px: z.number().int().min(1),
    fov_deg: z.number().min(10).max(120),
  })
  .strict();
export type PlanPictureSource = z.infer<typeof PlanPictureSource>;

/**
 * The checks a picture output carries. `render_delivered` is false when the adapter reported that
 * the render was dropped (`guide_dropped` or `reference_dropped`): the output is kept but is never
 * scored as made from the view.
 */
export const PlanPictureChecks = z
  .object({ source: PlanPictureSource, render_delivered: z.boolean() })
  .strict();
export type PlanPictureChecks = z.infer<typeof PlanPictureChecks>;

export const PlanPictureResult = z
  .object({ run_id: z.uuid(), status: AiRunStatus, replayed: z.boolean() })
  .strict();
export type PlanPictureResult = z.infer<typeof PlanPictureResult>;

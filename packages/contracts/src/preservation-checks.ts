import { z } from './zod';

/**
 * AHS-P06.7 (doc 20 section 5): the structure preservation checks of a Tatva AI photo result. Kept
 * apart from `ai-eval.ts` so `ai.ts` (the `ai.checks` setting) can import it without a cycle.
 */

// ---------------------------------------------------------------------------------------------
// AHS-P06.7: structure preservation checks I-01, I-02, I-03 (doc 20 section 5)
// ---------------------------------------------------------------------------------------------

/** The method ids of the three preservation checks (versioned like `edge_v1`). */
export const PRESERVATION_METHODS = {
  /** I-01: F1 of the two `edge_v1` edge maps, outside the mark less a band, at the work width. */
  i01: 'edge_f1_v1',
  /** I-02: `ssim_v1` outside the mark less a band (windows wholly inside it), at the work width. */
  i02: 'ssim_v1',
  /** I-03: mean absolute RGB change inside the mark, at the work width. */
  i03: 'mad_v1',
} as const;

/** The width the three checks resize every picture to (the picture's own aspect). */
export const PRESERVATION_WORK_WIDTH = 512;
/** The band outside the mark the checks leave out (the feather and resize blur reach into it). */
export const PRESERVATION_BAND_PX = 3;

const Unit = z.number().min(0).max(1);

/**
 * The thresholds and mode in `ai.checks.preservation`. Every number is a PLACEHOLDER (doc 20
 * section 5 proposes I-01 0.6 and I-02 0.85) until AHS-P10.2 calibrates them; none is final.
 * `off` computes and writes nothing; `report` writes `checks.preservation` and never refuses a
 * result. Either way the worker computes only while `features.ahs_photo_tools` is on.
 */
export const PreservationSetting = z
  .object({
    mode: z.enum(['off', 'report']),
    thresholds_version: z.string().min(1).max(40),
    i01_f1_min: Unit,
    i02_ssim_min: z.number().min(-1).max(1),
    i03_mad_min: z.number().min(0).max(255),
  })
  .strict();
export type PreservationSetting = z.infer<typeof PreservationSetting>;

/** The placeholder thresholds, used when `ai.checks` carries no `preservation` block (mode off). */
export const PRESERVATION_PLACEHOLDER: PreservationSetting = {
  mode: 'off',
  thresholds_version: 'placeholder-p06.7-1',
  i01_f1_min: 0.6,
  i02_ssim_min: 0.85,
  // The masked region "really changed": the locked-run minimum pixel change (LOCKED_MIN_PIXEL_CHANGE).
  i03_mad_min: 2,
};

/** One check against its placeholder threshold; `not_computed` when it does not apply. */
export const PreservationVerdict = z.enum(['pass', 'below', 'not_computed']);
export type PreservationVerdict = z.infer<typeof PreservationVerdict>;

/**
 * `ai_run_outputs.checks.preservation` (staff only, dropped from member payloads with `quality`).
 * I-01 and I-02 are measured on the provider's own picture before Tatva composites the outside
 * back (only those values compare providers); the `_final` values are measured on the stored
 * picture, where the outside equals the base by design. A whole-picture edit or a generation
 * has no mark: only `i01_f1`, over the whole frame.
 */
export const PreservationChecks = z
  .object({
    i01_f1: Unit.nullable(),
    i01_f1_final: Unit.nullable(),
    i02_ssim: z.number().min(-1).max(1).nullable(),
    i02_ssim_final: z.number().min(-1).max(1).nullable(),
    i03_mad: z.number().min(0).max(255).nullable(),
    method: z
      .object({
        i01: z.string().min(1).max(40),
        i02: z.string().min(1).max(40),
        i03: z.string().min(1).max(40),
        work_width: z.number().int().min(1),
        band_px: z.number().int().min(0),
      })
      .strict(),
    thresholds_version: z.string().min(1).max(40),
    verdict: z
      .object({ i01: PreservationVerdict, i02: PreservationVerdict, i03: PreservationVerdict })
      .strict(),
    /** What the person reads for a marked edit (I-02 on the provider picture); null without a mark. */
    outside_mark: z.enum(['unchanged', 'repainted']).nullable(),
    compared_with: z.enum(['input', 'base_master']),
    elapsed_ms: z.number().int().min(0),
    computed_at: z.iso.datetime({ offset: false }),
  })
  .strict();
export type PreservationChecks = z.infer<typeof PreservationChecks>;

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
 * result. AI-02: `block` also holds back a new design that changed the room, but only while
 * `features.mvx_ai_gate_blocking` is on; without that switch it is `report`. In every mode the
 * worker computes only while `features.ahs_photo_tools` is on.
 */
export const PreservationSetting = z
  .object({
    mode: z.enum(['off', 'report', 'block']),
    thresholds_version: z.string().min(1).max(40),
    i01_f1_min: Unit,
    i02_ssim_min: z.number().min(-1).max(1),
    i03_mad_min: z.number().min(0).max(255),
    /** AI-02 FR-5: how many times a run may draw again after a drifted picture. Absent means once. */
    max_auto_retries: z.union([z.literal(0), z.literal(1)]).optional(),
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

/** AI-02 FR-3: whether a new design kept the room; `unreadable` when nothing could be compared. */
export const GateVerdict = z.enum(['kept', 'drifted', 'unreadable']);
export type GateVerdict = z.infer<typeof GateVerdict>;

/** AI-02 FR-4: what a drifted design changed. Nothing free finds `ceiling_changed` yet. */
export const GateReason = z.enum([
  'window_moved',
  'door_moved',
  'ceiling_changed',
  'layout_changed',
]);
export type GateReason = z.infer<typeof GateReason>;

/** AI-02: what was compared: the lines of the room, or the stored places of windows and doors. */
export const GateCheck = z.enum(['room_lines', 'windows_doors']);
export type GateCheck = z.infer<typeof GateCheck>;

/** AI-02 (staff): the gate result of one picture, in `checks.preservation.gate` and the run events. */
export const PreservationGate = z
  .object({
    verdict: GateVerdict,
    reason: GateReason.nullable(),
    checked: z.array(GateCheck).max(2),
    mode: z.enum(['report', 'block']),
    thresholds_version: z.string().min(1).max(40),
    elapsed_ms: z.number().int().min(0),
  })
  .strict();
export type PreservationGate = z.infer<typeof PreservationGate>;

/**
 * AI-02 FR-7: what the owner reads of the gate, only for a client that says `ai_gate`: words, never
 * a value. A shown design is `drifted` only while the check reports and does not hold.
 */
export const ConceptPreservation = PreservationGate.pick({
  verdict: true,
  reason: true,
  checked: true,
  thresholds_version: true,
});
export type ConceptPreservation = z.infer<typeof ConceptPreservation>;

/** The owner's words of a stored `checks` value; null when the gate did not look at the picture. */
export function conceptPreservation(checks: unknown): ConceptPreservation | null {
  const block = (checks as { preservation?: { gate?: unknown } | null } | null)?.preservation;
  const g = PreservationGate.safeParse(block?.gate);
  if (!g.success) return null;
  const { verdict, reason, checked, thresholds_version } = g.data;
  return { verdict, reason, checked, thresholds_version };
}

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
    /** AI-02: the gate's result, for a new design made from a photo. */
    gate: PreservationGate.optional(),
  })
  .strict();
export type PreservationChecks = z.infer<typeof PreservationChecks>;

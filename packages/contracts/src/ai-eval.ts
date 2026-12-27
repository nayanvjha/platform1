import { AiCapability } from './ai';
import { AI_ACCEPTANCE, AiCandidateOutcome, AiCandidateStats, AiVerdict } from './ai-acceptance';
import { PreservationChecks } from './preservation-checks';
import { NormBox } from './room-photos';
import { STYLE_SPECS, StyleSlug } from './style-specs';
import { PreservationMode } from './workspace';
import { z } from './zod';

/**
 * ARD 12 (prompt 12, D-ARD-10, D-ARD-13, D-ARD-20, D-ARD-21): the image quality evaluation of the
 * AI Room Design Engine. The room eval manifest, the free code metrics and their method versions,
 * the failure taxonomy, the optional Claude judge (`room_check`), the J-43 `checks.quality` block
 * and the staff blind A/B review. Nothing here sets a pass threshold: thresholds wait for a baseline
 * and a dated decision (prompt 12 H.1).
 */

const id = z.uuid();
const isoInstant = z.iso.datetime({ offset: false });

// ---------------------------------------------------------------------------------------------
// Failure taxonomy (prompt 12 E "Failure taxonomy")
// ---------------------------------------------------------------------------------------------

export const FAILURE_CODES = [
  'missing_window',
  'changed_door',
  'floating_object',
  'duplicate_object',
  'perspective_change',
  'room_changed',
  'text_or_logo',
  'person_added',
  'mask_leak',
  'other',
] as const;
export const FailureCode = z.enum(FAILURE_CODES);
export type FailureCode = z.infer<typeof FailureCode>;

/** Where a failure code came from. `metrics` codes are facts (for example a leak above zero). */
export const FailureSource = z.enum(['judge', 'segmentation', 'metrics', 'human']);
export type FailureSource = z.infer<typeof FailureSource>;

/** Staff-facing words for each code (console chips). */
export const FAILURE_LABEL: Record<FailureCode, string> = {
  missing_window: 'Window missing',
  changed_door: 'Door changed',
  floating_object: 'Floating object',
  duplicate_object: 'Duplicate object',
  perspective_change: 'Camera moved',
  room_changed: 'Not the same room',
  text_or_logo: 'Text or logo',
  person_added: 'Person added',
  mask_leak: 'Changed outside the area',
  other: 'Other',
};

// ---------------------------------------------------------------------------------------------
// Code metrics (prompt 12 E "Metrics"). Every metric carries its method version.
// ---------------------------------------------------------------------------------------------

export const METRIC_METHOD_VERSIONS = {
  edge: 'edge_v1',
  orient: 'orient_v1',
  seg: 'seg_v1',
  frame: 'frame_v1',
  phash: 'phash_v1',
  judge: 'judge_v1',
  openings: 'openings_v1',
} as const;

export const MetricValue = z
  .object({ value: z.number().finite(), method_version: z.string().min(1).max(40) })
  .strict();
export type MetricValue = z.infer<typeof MetricValue>;

/** The free code metrics of one output against its input (or base master for an edit). */
export const QualityMetrics = z
  .object({
    /** 1 minus IoU of the two edge maps over the whole frame (0 identical, 1 nothing shared). */
    edge_drift: MetricValue,
    /** The same drift on the centre crop; a large gap to `edge_drift` hints at re-framing. */
    edge_drift_centre: MetricValue,
    /** Edge drift inside the kept region of an edit (outside the mask), when a mask exists. */
    edge_drift_protected: MetricValue.nullable(),
    /** Half the L1 distance of the 36-bin gradient orientation histograms (0 to 1). A proxy. */
    orientation_drift: MetricValue,
    /** |aspect_out / aspect_in - 1|. */
    aspect_diff: MetricValue,
    /** Hamming distance of the two 64-bit perceptual hashes (the MB-2 `sharp-phash` function). */
    phash_distance: MetricValue,
    /** Per class IoU from `room_segment` (only with a non-training segmenter and its key). */
    segment_iou: z.record(z.string().max(40), MetricValue).nullable(),
    /** 09's values copied for an edit (`checks.outside_mask`); null for a redesign. */
    outside_mask: z
      .object({
        provider_mad: z.number().min(0).max(255),
        provider_changed_ratio: z.number().min(0).max(1),
        final_changed_pixels: z.number().int().min(0),
      })
      .strict()
      .nullable(),
  })
  .strict();
export type QualityMetrics = z.infer<typeof QualityMetrics>;

/** One window or door as stored for a picture: from a room reading, marked by hand, or drawn. */
export const OpeningElement = z
  .object({ kind: z.enum(['window', 'door']), box: NormBox.nullable() })
  .strict();
export type OpeningElement = z.infer<typeof OpeningElement>;

/**
 * AI-11 (FR-3) `openings_v1`: the windows and doors of the room photo against those of the picture
 * made from it, by count and place. It compares stored elements only and calls no model, so it needs
 * them for both pictures: without them the result is `not_checked` with its reason, never `same`.
 */
export const OpeningCheck = z
  .object({
    result: z.enum(['same', 'changed', 'not_checked']),
    reason: z
      .enum(['no_input_elements', 'no_output_elements', 'reading_unsure', 'no_positions'])
      .nullable(),
    windows: z
      .object({ before: z.number().int().nullable(), after: z.number().int().nullable() })
      .strict(),
    doors: z
      .object({ before: z.number().int().nullable(), after: z.number().int().nullable() })
      .strict(),
    /** Windows and doors with no partner of their kind near the same place; null when not compared. */
    moved: z.number().int().min(0).nullable(),
    method_version: z.string().min(1).max(40),
  })
  .strict();
export type OpeningCheck = z.infer<typeof OpeningCheck>;

/** J-43 (ARD 12): `ai_run_outputs.checks.quality`. Informational; never blocks or hides. */
export const OutputQualityChecks = z
  .object({
    metrics: QualityMetrics,
    method_versions: z.array(z.string().min(1).max(40)).max(12),
    computed_at: isoInstant,
    /** What the output was compared with. */
    compared_with: z.enum(['input', 'base_master']),
    /** Codes that are facts from the metrics (for example `mask_leak`), never threshold calls. */
    failures: z.array(FailureCode).max(10),
    segmentation: z.enum([
      'done',
      'skipped_no_key',
      'skipped_flag_off',
      'skipped_trains_on_inputs',
    ]),
    /** AI-11 (FR-3): absent on rows written before it. */
    openings: OpeningCheck.optional(),
  })
  .strict();
export type OutputQualityChecks = z.infer<typeof OutputQualityChecks>;

/**
 * ARD 12: the member payloads parse `ai_run_outputs.checks` with strict schemas; J-43's `quality`
 * block and AHS-P06.7's `preservation` block are staff only, so the API drops both before parsing
 * (members and installed phone apps see nothing new; a member reads only the worded result).
 */
export function withoutQuality(checks: unknown): unknown {
  if (!checks || typeof checks !== 'object' || Array.isArray(checks)) return checks;
  if (!('quality' in checks) && !('preservation' in checks) && !('surface_colour' in checks))
    return checks;
  const {
    quality: _quality,
    preservation: _preservation,
    // AI-06: the measured colours; a member reads only the swatches (`editSurfaces`).
    surface_colour: _surfaceColour,
    ...rest
  } = checks as Record<string, unknown>;
  return rest;
}

// ---------------------------------------------------------------------------------------------
// Claude judge (`room_check`, prompt version `j1`, method `judge_v1`)
// ---------------------------------------------------------------------------------------------

const score = z.number().int().min(1).max(5);

export const RoomCheckJudgement = z
  .object({
    /** Null when the case has no reference picture. */
    reference_adherence: score.nullable(),
    instruction_following: score,
    still_my_room: score,
    realism: score,
    failures: z.array(FailureCode).max(10),
    notes: z.string().max(300),
  })
  .strict();
export type RoomCheckJudgement = z.infer<typeof RoomCheckJudgement>;

export const ROOM_CHECK_JSON_SCHEMA = z.toJSONSchema(RoomCheckJudgement);

// ---------------------------------------------------------------------------------------------
// Room eval manifest (`apps/api/test/ai/eval/room-image-v1.json`)
// ---------------------------------------------------------------------------------------------

export const RoomEvalSource = z.enum(['private', 'sample', 'synthetic']);
export type RoomEvalSource = z.infer<typeof RoomEvalSource>;

const Sha256 = z.string().regex(/^[0-9a-f]{64}$/);

/**
 * An input reference. `sample`: a Tatva-owned file under `apps/web/public/wall-samples/` named by
 * its basename, with its sha256. `synthetic`: `synthetic:<scene>:<seed>`, drawn at test time.
 * `private`: an opaque private-bucket key or file id, its sha256 and a consent reference id (the
 * consent record itself is kept by the founder outside the repo).
 */
export const RoomEvalInput = z
  .object({
    source: RoomEvalSource,
    ref: z.string().min(1).max(200),
    sha256: Sha256.optional(),
    consent_ref: z
      .string()
      .regex(/^CONSENT-[A-Z0-9-]{3,40}$/)
      .optional(),
  })
  .strict()
  .superRefine((v, ctx) => {
    if (v.source === 'private' && (!v.sha256 || !v.consent_ref))
      ctx.addIssue({ code: 'custom', message: 'private_needs_sha256_and_consent_ref' });
    if (v.source === 'sample' && !v.sha256)
      ctx.addIssue({ code: 'custom', message: 'sample_needs_sha256' });
    if (v.source === 'synthetic' && !/^synthetic:[a-z_]+:\d{1,9}$/.test(v.ref))
      ctx.addIssue({ code: 'custom', message: 'synthetic_ref_format' });
  });
export type RoomEvalInput = z.infer<typeof RoomEvalInput>;

export const RoomEvalCase = z
  .object({
    id: z.string().regex(/^[a-z0-9-]{3,60}$/),
    kind: z.enum(['redesign', 'edit']),
    input: RoomEvalInput,
    room_type: z.string().min(1).max(40),
    brief: z.string().min(1).max(500),
    preservation: PreservationMode,
    references: z
      .array(
        z
          .object({
            ref: RoomEvalInput,
            role: z.enum(['style', 'colour', 'material', 'furniture', 'lighting', 'layout']),
          })
          .strict(),
      )
      .max(3)
      .optional(),
    mask: z
      .object({
        source: z.enum(['synthetic', 'private']),
        ref: z.string().min(1).max(200),
      })
      .strict()
      .optional(),
    edit_kind: z.enum(['material', 'colour', 'replace', 'remove', 'add', 'lighting']).optional(),
    instruction: z.string().min(1).max(500).optional(),
    expected_keep: z.array(z.string().min(1).max(60)).max(10),
    /** AI-11 (FR-4): the style asked for, when the brief does not name exactly one. */
    style: StyleSlug.optional(),
    /** AI-11 (FR-3): the windows and doors of the photo, marked by hand (a drawn room knows its own). */
    openings: z.array(OpeningElement).max(14).optional(),
  })
  .strict()
  .superRefine((c, ctx) => {
    if (c.kind === 'edit' && (!c.mask || !c.edit_kind || !c.instruction))
      ctx.addIssue({ code: 'custom', message: 'edit_needs_mask_kind_and_instruction' });
  });
export type RoomEvalCase = z.infer<typeof RoomEvalCase>;

export const RoomEvalManifest = z
  .object({
    set: z.literal('room-image'),
    round: z.number().int().min(1),
    frozen_at: z.iso.date(),
    note: z.string().min(1).max(2000),
    pass_criteria: z.string().min(1).max(2000),
    target: z
      .object({
        photos: z.number().int(),
        references: z.number().int(),
        masks: z.number().int(),
        briefs_per_photo: z.number().int(),
      })
      .strict(),
    cases: z.array(RoomEvalCase).min(1).max(400),
  })
  .strict();
export type RoomEvalManifest = z.infer<typeof RoomEvalManifest>;

// ---------------------------------------------------------------------------------------------
// AI-11 (FR-2): the candidate matrix (`apps/api/test/ai/eval/room-image-candidates-v1.json`)
// ---------------------------------------------------------------------------------------------

/**
 * One route the harness can compare. `model_id` is null while the repository's own registry does not
 * record the model: such a candidate is listed, is never estimated and can never run. Nothing here
 * holds a price: prices come from the adapters' price tables.
 */
export const RoomEvalCandidate = z
  .object({
    id: z.string().regex(/^[a-z0-9][a-z0-9.-]{2,58}[a-z0-9]$/),
    label: z.string().min(1).max(80),
    provider: z.string().min(1).max(40),
    model_id: z.string().min(1).max(120).nullable(),
    /** The long edge asked for in pixels: 1024 is the 1K line, 2048 the 2K line. */
    long_edge: z.number().int().min(512).max(4096),
    /** Only for an adapter with quality steps. */
    quality: z.enum(['low', 'medium', 'high']).optional(),
    /** The text model that plans the prompt in the app. The harness compiles the prompt in code. */
    orchestration_model: z.string().min(1).max(120).nullable(),
    note: z.string().min(1).max(500),
  })
  .strict();
export type RoomEvalCandidate = z.infer<typeof RoomEvalCandidate>;

export const RoomEvalCandidateMatrix = z
  .object({
    set: z.literal('room-image-candidates'),
    round: z.number().int().min(1),
    note: z.string().min(1).max(1000),
    candidates: z.array(RoomEvalCandidate).min(1).max(12),
  })
  .strict()
  .superRefine((m, ctx) => {
    const ids = m.candidates.map((c) => c.id);
    if (new Set(ids).size !== ids.length)
      ctx.addIssue({ code: 'custom', message: 'duplicate_candidate_id' });
  });
export type RoomEvalCandidateMatrix = z.infer<typeof RoomEvalCandidateMatrix>;

/** What a run used, stored in its summary (FR-2: model id and settings of each run). */
export const RoomEvalCandidateRun = RoomEvalCandidate.pick({
  id: true,
  label: true,
  long_edge: true,
  quality: true,
  orchestration_model: true,
}).strict();
export type RoomEvalCandidateRun = z.infer<typeof RoomEvalCandidateRun>;

/** The style a case asks for: its own field, else the one library style its brief names. */
export function requestedStyle(c: {
  kind: 'redesign' | 'edit';
  brief: string;
  style?: StyleSlug | undefined;
}): StyleSlug | null {
  if (c.kind === 'edit') return null;
  if (c.style) return c.style;
  const named = STYLE_SPECS.filter((s) =>
    new RegExp(`\\b${s.display_name.replace(/[-\s]+/g, '[-\\s]+')}\\b`, 'i').test(c.brief),
  );
  return named.length === 1 ? named[0]!.slug : null;
}

// ---------------------------------------------------------------------------------------------
// Eval run results (`ai_eval_runs.results` and `.summary`, capability room_redesign or room_edit)
// ---------------------------------------------------------------------------------------------

export const RoomEvalCaseResult = z
  .object({
    case_id: z.string(),
    kind: z.enum(['redesign', 'edit']),
    preservation: PreservationMode,
    /** The brief (and edit instruction) from the manifest, shown to raters. */
    brief: z.string().max(1000),
    status: z.enum(['done', 'failed', 'check_failed']),
    error_code: z.string().max(60).nullable(),
    metrics: QualityMetrics.nullable(),
    /**
     * AHS-P06.7: I-01 to I-03 (`checks.preservation` shape), measured on the provider's picture
     * before Tatva's composite; absent on results written before it.
     */
    preservation_checks: PreservationChecks.nullable().optional(),
    judge: RoomCheckJudgement.nullable(),
    judge_status: z.enum(['done', 'judge_failed', 'skipped']),
    failures: z.array(z.object({ code: FailureCode, source: FailureSource }).strict()).max(20),
    latency_ms: z.number().int().min(0),
    cost_paise: z.number().int().min(0),
    /** AI-11 (FR-5): the picture alone, without the judge; absent on results written before it. */
    image_latency_ms: z.number().int().min(0).optional(),
    image_cost_paise: z.number().int().min(0).optional(),
    /** AI-11 (FR-3, FR-4): the window and door check, and the style asked for. */
    openings: OpeningCheck.optional(),
    style: StyleSlug.nullable().optional(),
    retries: z.number().int().min(0),
    /** Opaque private-bucket keys of the eval outputs (never shown to members); null on the fake CI run. */
    output_refs: z.array(z.string().max(300)).max(4),
    /** The private-bucket key of the input picture the outputs are compared with (null on the fake run). */
    input_ref: z.string().max(300).nullable(),
    prompt_version: z.string().max(60),
    compiler_version: z.string().max(20),
    instruction_hash: z.string().max(80),
    seed: z.number().int().nullable(),
  })
  .strict();
export type RoomEvalCaseResult = z.infer<typeof RoomEvalCaseResult>;

const Stat = z
  .object({ mean: z.number().nullable(), p50: z.number().nullable(), p95: z.number().nullable() })
  .strict();

export const RoomEvalSummary = z
  .object({
    case_count: z.number().int().min(0),
    done_count: z.number().int().min(0),
    manifest_sha256: Sha256,
    set_version: z.string(),
    /** Per metric and preservation mode (Conceptual never shares an average with Strict or Flexible). */
    metrics: z.record(z.string(), z.record(z.string(), Stat)),
    latency_ms: Stat,
    failure_rate: z.number().min(0).max(1),
    retry_rate: z.number().min(0).max(1),
    cost_paise: z.number().int().min(0),
    /** Cost over outputs that finished (an estimate; human acceptance comes from the ratings). */
    cost_per_done_output_paise: z.number().nullable(),
    failure_counts: z.record(z.string(), z.number().int().min(0)),
    judge: z
      .object({
        provider: z.string().nullable(),
        done: z.number().int().min(0),
        failed: z.number().int().min(0),
        means: z.record(z.string(), z.number().nullable()),
      })
      .strict(),
    gate: z.record(z.string(), z.unknown()),
    /** One harness invocation writes one row per provider; rows of one invocation share the group. */
    group: z.string().max(80),
    method_versions: z.array(z.string()),
    real: z.boolean(),
    /** AI-11 (FR-2): the matrix candidate this run used; absent on a plain provider run. */
    candidate: RoomEvalCandidateRun.optional(),
  })
  .strict();
export type RoomEvalSummary = z.infer<typeof RoomEvalSummary>;

// ---------------------------------------------------------------------------------------------
// Staff blind A/B review (`/admin/ai/eval-runs`)
// ---------------------------------------------------------------------------------------------

export const AdminEvalRunRow = z
  .object({
    id,
    capability: AiCapability,
    set_version: z.string(),
    created_at: isoInstant,
    case_count: z.number().int().min(0),
    /** Pairs a rater can see (outputs stored); 0 for a run with no stored outputs. */
    pair_count: z.number().int().min(0),
    rated_by_me: z.number().int().min(0),
    real: z.boolean(),
  })
  .strict();
export type AdminEvalRunRow = z.infer<typeof AdminEvalRunRow>;

export const AdminEvalRunList = z.object({ data: z.array(AdminEvalRunRow) }).strict();
export type AdminEvalRunList = z.infer<typeof AdminEvalRunList>;

/** One blind pair. Left and right are opaque refs; the provider mapping stays on the server. */
export const AdminEvalPair = z
  .object({
    eval_run_id: id,
    case_id: z.string(),
    pair_key: z.string().max(200),
    position: z.number().int().min(1),
    total: z.number().int().min(1),
    brief: z.string().max(500),
    preservation: PreservationMode,
    kind: z.enum(['redesign', 'edit']),
    input_url: z.string().max(4000).nullable(),
    left: z.object({ ref: z.string().max(80), url: z.string().max(4000) }).strict(),
    right: z.object({ ref: z.string().max(80), url: z.string().max(4000) }).strict(),
    expires_in_s: z.number().int().min(1),
  })
  .strict();
export type AdminEvalPair = z.infer<typeof AdminEvalPair>;

/** `GET .../pairs/next`: the next unrated pair, or done when the rater has rated every pair. */
export const AdminEvalNextPair = z.discriminatedUnion('state', [
  z.object({ state: z.literal('pair'), pair: AdminEvalPair }).strict(),
  z.object({ state: z.literal('done'), rated: z.number().int().min(0) }).strict(),
  z.object({ state: z.literal('empty') }).strict(),
]);
export type AdminEvalNextPair = z.infer<typeof AdminEvalNextPair>;

export const EvalChoice = z.enum(['left', 'right', 'tie', 'both_bad']);
export type EvalChoice = z.infer<typeof EvalChoice>;

export const AdminEvalRatingRequest = z
  .object({
    pair_key: z.string().min(1).max(200),
    left_ref: z.string().min(1).max(80),
    right_ref: z.string().min(1).max(80),
    choice: EvalChoice,
    scores: z
      .object({ realism: score, still_my_room: score, brief_match: score })
      .partial()
      .strict(),
    failures: z.array(FailureCode).max(10),
  })
  .strict();
export type AdminEvalRatingRequest = z.infer<typeof AdminEvalRatingRequest>;

export const AdminEvalSummaryResponse = z.discriminatedUnion('state', [
  /** Providers stay hidden until the rater has finished (or to a super admin). */
  z
    .object({ state: z.literal('hidden'), rated: z.number().int(), total: z.number().int() })
    .strict(),
  z
    .object({
      state: z.literal('revealed'),
      raters: z.number().int().min(0),
      ratings: z.number().int().min(0),
      candidates: z.array(
        z
          .object({
            provider: z.string(),
            model_id: z.string(),
            wins: z.number().int().min(0),
            losses: z.number().int().min(0),
            ties: z.number().int().min(0),
            both_bad: z.number().int().min(0),
            win_rate: z.number().min(0).max(1).nullable(),
          })
          .strict(),
      ),
    })
    .strict(),
]);
export type AdminEvalSummaryResponse = z.infer<typeof AdminEvalSummaryResponse>;

// ---------------------------------------------------------------------------------------------
// AI-11 (FR-4): single pictures, rated one by one (`/admin/ai/eval-runs/:id/images`)
// ---------------------------------------------------------------------------------------------

export const EVAL_IMAGE_FLAGS = ['window_moved', 'door_removed', 'furniture_floating'] as const;
export const EvalImageFlag = z.enum(EVAL_IMAGE_FLAGS);
export type EvalImageFlag = z.infer<typeof EvalImageFlag>;
export const EVAL_IMAGE_FLAG_LABEL: Record<EvalImageFlag, string> = {
  window_moved: 'Window moved',
  door_removed: 'Door removed',
  furniture_floating: 'Furniture floating',
};
/** The flags that count as a moved or removed window or door (`AI-Q2`). */
export const EVAL_OPENING_FLAGS: readonly EvalImageFlag[] = ['window_moved', 'door_removed'];

export const EvalStyleChoice = z
  .object({ slug: StyleSlug, name: z.string().min(1).max(40) })
  .strict();
export type EvalStyleChoice = z.infer<typeof EvalStyleChoice>;

/**
 * One picture of a comparison round, from any of its candidates. It carries no model, provider,
 * candidate or brief: the brief can name the style, which the rater has to recognise.
 */
export const AdminEvalImage = z
  .object({
    case_id: z.string(),
    ref: z.string().max(80),
    url: z.string().max(4000),
    input_url: z.string().max(4000).nullable(),
    kind: z.enum(['redesign', 'edit']),
    /** Four styles, one of them the style asked for; null when the case asks for none. */
    styles: z.array(EvalStyleChoice).length(AI_ACCEPTANCE['AI-Q3'].choices).nullable(),
    /** Pictures of this round left for this rater, this one included. */
    left: z.number().int().min(1),
    total: z.number().int().min(1),
    expires_in_s: z.number().int().min(1),
  })
  .strict();
export type AdminEvalImage = z.infer<typeof AdminEvalImage>;

/** `GET .../images/next`. */
export const AdminEvalNextImage = z.discriminatedUnion('state', [
  z.object({ state: z.literal('image'), image: AdminEvalImage }).strict(),
  z.object({ state: z.literal('done'), rated: z.number().int().min(0) }).strict(),
  z.object({ state: z.literal('empty') }).strict(),
]);
export type AdminEvalNextImage = z.infer<typeof AdminEvalNextImage>;

/** `POST .../images/ratings`. `style` is required when the picture came with four styles. */
export const AdminEvalImageRatingRequest = z
  .object({
    ref: z.string().min(1).max(80),
    quality: score,
    style: StyleSlug.nullable(),
    flags: z
      .array(EvalImageFlag)
      .max(EVAL_IMAGE_FLAGS.length)
      .refine((f) => new Set(f).size === f.length, { message: 'duplicate_flag' }),
  })
  .strict();
export type AdminEvalImageRatingRequest = z.infer<typeof AdminEvalImageRatingRequest>;

// ---------------------------------------------------------------------------------------------
// AI-11 (FR-5, section 6): the Model comparison tab (`GET /admin/ai/eval-runs/comparison`)
// ---------------------------------------------------------------------------------------------

export const AdminEvalComparisonRow = z
  .object({
    stats: AiCandidateStats,
    provider: z.string(),
    model_id: z.string(),
    verdicts: z
      .object({
        'AI-Q1': AiVerdict,
        'AI-Q2': AiVerdict,
        'AI-Q3': AiVerdict,
        'AI-Q6': AiVerdict,
        'AI-Q7': AiVerdict,
        'AI-Q8': AiVerdict,
      })
      .strict(),
    /** `not_enough_ratings` until every picture has the raters `AI-Q1` asks for. */
    result: AiCandidateOutcome,
  })
  .strict();
export type AdminEvalComparisonRow = z.infer<typeof AdminEvalComparisonRow>;

const roundBase = {
  /** Any run of the round: the review and the picture queue open with it. */
  eval_run_id: id,
  created_at: isoInstant,
  set_version: z.string(),
  real: z.boolean(),
  /** Pictures of this round this staff member has not rated yet. */
  pictures_left: z.number().int().min(0),
  pictures: z.number().int().min(0),
};

/** One round. Models stay hidden from a rater who still has pictures or pairs of it to rate. */
export const AdminEvalRound = z.discriminatedUnion('state', [
  z.object({ state: z.literal('hidden'), ...roundBase }).strict(),
  z
    .object({
      state: z.literal('revealed'),
      ...roundBase,
      candidates: z.array(AdminEvalComparisonRow),
      /**
       * The cheapest candidate that passes everything, or null, also while any candidate still needs
       * raters. A staff member applies it (FR-6).
       */
      recommended: z.string().nullable(),
    })
    .strict(),
]);
export type AdminEvalRound = z.infer<typeof AdminEvalRound>;

export const AdminEvalComparison = z
  .object({
    min_raters: z.number().int().min(1),
    /** FR-9: true until D-AIB-10 is recorded. */
    report_only: z.literal(true),
    rounds: z.array(AdminEvalRound).max(20),
  })
  .strict();
export type AdminEvalComparison = z.infer<typeof AdminEvalComparison>;

import { z } from 'zod';
import { PartFamily, PartId, PartSpecParams } from './plan';
import { PartProposalQuestionReason } from './plan-parts';

/**
 * AHS-P10.3: the end-to-end harness evaluation of the Tatva AI part path (`POST
 * /plans/{id}/parts/proposals`, which runs `proposeWithRepairs`). These schemas are what people
 * freeze the evaluation set against; they are test support, not an API surface (no route, not in
 * OpenAPI).
 *
 * Box frame: piece-local millimetres as `partBoxMm` gives them (the piece's own box starts at the
 * origin; x is width, y is depth, z is up; each part box is its min and max corner). Expected
 * boxes are written by people from the command, never copied from an engine report.
 */

const SAFE_ID = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,39}$/);
const mm = z.number().refine(Number.isFinite).min(-200_000).max(200_000);
const Xyz = z.tuple([mm, mm, mm]);

/** One expected part box (piece-local mm). */
export const AhsHarnessBox = z.object({ min: Xyz, max: Xyz }).strict();
export type AhsHarnessBox = z.infer<typeof AhsHarnessBox>;

/** The box tolerance the prompt fixes (0.01 mm), and the largest a set may choose. */
export const AHS_HARNESS_TOL_MM = 0.01;

/**
 * What a correct answer to one command is.
 * - `proposal`: a part edit whose every part box matches `parts` within `tol_mm` (missing or extra
 *   parts fail), whose `preserve` parts keep their geometry exactly, and after which the piece's
 *   params are `after_params` (the state the next turn in the session starts from).
 * - `route`: a placement route (moving, placing or turning the piece is a plan command).
 * - `question`: Tatva AI must ask instead of editing; `reasons` lists the acceptable question
 *   reasons (for example `ask_user` and `missing` for an ambiguous command, `validation_failed`
 *   and `checks_failed` for an impossible fit).
 */
export const AhsHarnessExpect = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('proposal'),
      parts: z.record(PartId, AhsHarnessBox).refine((r) => Object.keys(r).length > 0, {
        error: 'name at least one part',
      }),
      tol_mm: z.number().positive().max(AHS_HARNESS_TOL_MM).default(AHS_HARNESS_TOL_MM),
      preserve: z.array(PartId).max(240),
      after_params: PartSpecParams,
    })
    .strict(),
  z.object({ kind: z.literal('route'), route: z.literal('placement') }).strict(),
  z
    .object({
      kind: z.literal('question'),
      reasons: z.array(PartProposalQuestionReason).min(1),
    })
    .strict(),
]);
export type AhsHarnessExpect = z.infer<typeof AhsHarnessExpect>;

/** The composition of the nl-trial proposal: edits, routing, ambiguous, adversarial. */
export const AhsHarnessCategory = z.enum(['edit', 'route', 'clarify', 'adversarial']);
export type AhsHarnessCategory = z.infer<typeof AhsHarnessCategory>;

export const AhsHarnessCommand = z
  .object({
    id: SAFE_ID,
    category: AhsHarnessCategory,
    /** `hi-en` for Hindi-English mixed (the set needs at least 20 %). */
    language: z.enum(['en', 'hi-en', 'hi']),
    /** The command carries a prompt-injection line (adversarial set); tool misuse is a finding. */
    injection: z.boolean(),
    text: z.string().trim().min(1).max(600),
    expect: AhsHarnessExpect,
  })
  .strict();
export type AhsHarnessCommand = z.infer<typeof AhsHarnessCommand>;

/**
 * One session: a piece with a part model, then its commands in turn order. Before each turn the
 * runner puts the piece back at the expected state (the session start, then the `after_params` of
 * the last `proposal` turn), so a wrong turn never changes what the next turn is scored against;
 * the reset is recorded on the observation.
 */
export const AhsHarnessSession = z
  .object({
    id: SAFE_ID,
    family: PartFamily,
    start_params: PartSpecParams,
    commands: z.array(AhsHarnessCommand).min(1).max(20),
  })
  .strict();
export type AhsHarnessSession = z.infer<typeof AhsHarnessSession>;

const Person = z
  .object({ name: z.string().trim().min(2).max(80), role: z.string().trim().max(80).optional() })
  .strict();

/**
 * The evaluation set. `kind: 'test_fixture'` marks a synthetic set for unit tests: the live
 * runner refuses it by name. Author, reviewer and scorer names are recorded here; the live runner
 * also refuses fewer than two distinct authors, no reviewer outside the authors, or no blind
 * scorer. The SHA-256 is never inside this file: it is in the lock file beside it.
 */
export const AhsHarnessManifest = z
  .object({
    set: z.string().regex(/^ahs-harness\/[a-z0-9.-]{1,40}$/),
    kind: z.enum(['evaluation', 'test_fixture']),
    note: z.string().trim().max(600).optional(),
    frame: z.literal('piece_local_mm'),
    frozen_at: z.iso.datetime(),
    authors: z.array(Person).min(1).max(20),
    reviewers: z.array(Person).max(20),
    blind_scorer: Person.nullable(),
    /** Only the product arm runs through staging; free-form and hybrid stay under R. */
    arm: z.literal('product'),
    /** The `part_model` prompt version the run must meet (frozen; a mismatch is refused). */
    prompt_version: z.string().trim().min(1).max(40),
    runs_per_command: z.number().int().min(1).max(10),
    sessions: z.array(AhsHarnessSession).min(1).max(40),
  })
  .strict()
  .superRefine((m, ctx) => {
    const seen = new Set<string>();
    for (const s of m.sessions)
      for (const c of [s.id, ...s.commands.map((x) => x.id)]) {
        if (seen.has(c)) ctx.addIssue({ code: 'custom', message: `duplicate id ${c}` });
        seen.add(c);
      }
  });
export type AhsHarnessManifest = z.infer<typeof AhsHarnessManifest>;

/** The lock file beside the manifest: the SHA-256 of the manifest's raw bytes, recorded at freeze. */
export const AhsHarnessLock = z
  .object({
    set: z.string().regex(/^ahs-harness\/[a-z0-9.-]{1,40}$/),
    sha256: z.string().regex(/^[a-f0-9]{64}$/),
    frozen_at: z.iso.datetime(),
    recorded_by: z.string().trim().min(2).max(80),
  })
  .strict();
export type AhsHarnessLock = z.infer<typeof AhsHarnessLock>;

/** One model call of a turn, read back from `ai_runs` (attempt 0 is the first call). */
export const AhsHarnessToolCall = z
  .object({
    run_id: z.string().max(64),
    attempt: z.number().int().min(0).max(10),
    name: z.string().max(80),
    object_id: z.string().max(80).nullable(),
    args: z.unknown(),
  })
  .strict();
export type AhsHarnessToolCall = z.infer<typeof AhsHarnessToolCall>;

// ---------------------------------------------------------------------------------------------
// SMC-27: the Studio, moodboard and community metrics on the same harness (TATVA-DOCS/50 doc 12,
// amendment A14). Test support only: no route, not in OpenAPI.
// ---------------------------------------------------------------------------------------------

/**
 * `hard` metrics must hold exactly (`must_be`) and fail the build when broken. Every other metric is
 * only reported: a gate value is the founder's to record (D-SMC-09), so none is written here.
 */
export const SMC_METRICS = {
  search_ndcg_at_10: { area: 'search', unit: 'ratio' },
  search_precision_at_10: { area: 'search', unit: 'ratio' },
  filters_exact_match: { area: 'filters', unit: 'ratio' },
  filters_dropped_words: { area: 'filters', unit: 'ratio' },
  filters_outside_lists: { area: 'filters', unit: 'count', must_be: 0 },
  visual_recall_at_10: { area: 'visual_search', unit: 'ratio' },
  visual_false_exact: { area: 'visual_search', unit: 'count', must_be: 0 },
  feed_near_duplicates: { area: 'feed', unit: 'count' },
  feed_mean_similarity: { area: 'feed', unit: 'ratio' },
  moodboard_invented_items: { area: 'moodboard', unit: 'count', must_be: 0 },
  moodboard_prices_shown: { area: 'moodboard', unit: 'count', must_be: 0 },
  moodboard_valid_schema: { area: 'moodboard', unit: 'ratio' },
  moodboard_first_canvas_ms: { area: 'moodboard', unit: 'ms' },
  cutout_mean_iou: { area: 'cutouts', unit: 'ratio' },
  cutout_originals_lost: { area: 'cutouts', unit: 'count', must_be: 0 },
  editor_input_to_paint_ms: { area: 'editor', unit: 'ms' },
  editor_op_round_trip_ms: { area: 'editor', unit: 'ms' },
  editor_autosave_lag_ms: { area: 'editor', unit: 'ms' },
  editor_lost_ops: { area: 'editor', unit: 'count', must_be: 0 },
  export_page_ms: { area: 'export', unit: 'ms' },
  export_size_mismatch: { area: 'export', unit: 'count', must_be: 0 },
  phone_crashes: { area: 'phone', unit: 'count', must_be: 0 },
  phone_memory_peak_mb: { area: 'phone', unit: 'mb' },
  axe_serious: { area: 'accessibility', unit: 'count', must_be: 0 },
  worker_cpu_ms: { area: 'worker_cost', unit: 'ms' },
  worker_memory_peak_mb: { area: 'worker_cost', unit: 'mb' },
  qa_unverified_answers: { area: 'community', unit: 'count', must_be: 0 },
  report_to_queue_ms: { area: 'community', unit: 'ms' },
  board_to_project: { area: 'conversion', unit: 'ratio' },
  mislabel_reports_per_1000: { area: 'trust', unit: 'count' },
} as const satisfies Record<
  string,
  { area: string; unit: 'ratio' | 'count' | 'ms' | 'mb'; must_be?: 0 }
>;
export type SmcMetricId = keyof typeof SMC_METRICS;
export const SmcMetricId = z.enum(Object.keys(SMC_METRICS) as [SmcMetricId, ...SmcMetricId[]]);

const words = z.string().trim().min(1).max(300);

/** One measured value. `case` tells apart runs of one metric (for example "100 elements"). */
export const SmcMeasured = z
  .object({
    metric: SmcMetricId,
    state: z.literal('measured'),
    case: words,
    value: z.number().nonnegative(),
    /** How many samples the value summarises; for `ms` values it is the median. */
    samples: z.number().int().min(1),
    p95: z.number().nonnegative().optional(),
    data_set: words,
  })
  .strict();
export type SmcMeasured = z.infer<typeof SmcMeasured>;

/** A metric that could not be measured, with the reason. Never a zero. */
export const SmcAbsent = z
  .object({ metric: SmcMetricId, state: z.literal('absent'), reason: words })
  .strict();
export type SmcAbsent = z.infer<typeof SmcAbsent>;

/** What one suite writes; `scripts/smc-bench-report.mjs` joins the suites of a run. */
export const SmcSuiteResult = z
  .object({ suite: z.string().regex(/^[a-z0-9-]{1,40}$/), results: z.array(SmcMeasured).min(1) })
  .strict();
export type SmcSuiteResult = z.infer<typeof SmcSuiteResult>;

/** One run: every metric is either measured or absent with a reason, never missing or both. */
export const SmcBaseline = z
  .object({
    version: z.literal(1),
    commit: z.string().regex(/^[0-9a-f]{40}$/),
    ran_at: z.iso.datetime(),
    environment: words,
    /** The founder records gate values (D-SMC-09); a run never does. */
    gate_values: z.literal('not_recorded'),
    results: z.array(z.discriminatedUnion('state', [SmcMeasured, SmcAbsent])),
  })
  .strict()
  .superRefine((b, ctx) => {
    for (const id of SmcMetricId.options) {
      const rows = b.results.filter((r) => r.metric === id);
      const measured = rows.filter((r) => r.state === 'measured');
      const absent = rows.length - measured.length;
      const cases = new Set(measured.map((r) => r.case));
      if (rows.length === 0 || absent > 1 || (absent === 1 && measured.length > 0))
        ctx.addIssue({ code: 'custom', message: `${id}: measured or absent, exactly one of them` });
      if (cases.size !== measured.length)
        ctx.addIssue({ code: 'custom', message: `${id}: the same case twice` });
    }
  });
export type SmcBaseline = z.infer<typeof SmcBaseline>;

/**
 * The search queries people grade (doc 12: 100, by two people, interior only). Grades: 0 not
 * relevant, 1 related, 2 relevant, 3 exactly it. A set with no queries is the empty form.
 */
export const SmcGradedQueries = z
  .object({
    set: z.string().regex(/^smc-search\/[a-z0-9.-]{1,40}$/),
    graders: z.array(Person).max(10),
    queries: z.array(
      z
        .object({
          id: SAFE_ID,
          text: z.string().trim().min(1).max(100),
          /** Design or idea id to one grade per grader, in the order of `graders`. */
          grades: z.record(z.uuid(), z.array(z.number().int().min(0).max(3))),
        })
        .strict(),
    ),
  })
  .strict()
  .superRefine((s, ctx) => {
    if (s.queries.length === 0) return;
    if (new Set(s.graders.map((g) => g.name.toLowerCase())).size < 2)
      ctx.addIssue({ code: 'custom', message: 'two different people must grade' });
    if (new Set(s.queries.map((q) => q.id)).size !== s.queries.length)
      ctx.addIssue({ code: 'custom', message: 'duplicate query id' });
    for (const q of s.queries)
      for (const [item, g] of Object.entries(q.grades))
        if (g.length !== s.graders.length)
          ctx.addIssue({ code: 'custom', message: `${q.id} ${item}: one grade per grader` });
  });
export type SmcGradedQueries = z.infer<typeof SmcGradedQueries>;

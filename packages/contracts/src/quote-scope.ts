import { z } from './zod';
import { BoqCategory, BoqLine } from './plan-boq';

/**
 * What a firm's quotation includes, and which finishes changed under it. Kept apart from
 * `stale`: that word still means "a quoted line no longer matches the plan" and nothing here
 * changes it.
 */

/** The plan's item categories a firm can take a position on (areas and the schedule are not work). */
export const ScopeCategory = BoqCategory.exclude(['area', 'schedule']);
export type ScopeCategory = z.infer<typeof ScopeCategory>;

export const ScopeState = z.enum(['included', 'excluded', 'by_others']);
export type ScopeState = z.infer<typeof ScopeState>;
export const SCOPE_STATE_LABEL: Record<ScopeState, string> = {
  included: 'Included',
  excluded: 'Excluded',
  by_others: 'By others',
};

/** Which parts a firm counts when it says "front area". */
export const FrontAreaRule = z
  .object({ with_loft: z.boolean(), with_skirting: z.boolean() })
  .strict();
export type FrontAreaRule = z.infer<typeof FrontAreaRule>;

export const QuoteScopeRow = z
  .object({
    category: ScopeCategory,
    state: ScopeState,
    note: z.string().trim().min(1).max(200).nullable(),
  })
  .strict();
export type QuoteScopeRow = z.infer<typeof QuoteScopeRow>;

/** `PUT /projects/{id}/estimates/draft/scope`. A category left out has no position yet. */
export const QuoteScope = z
  .object({
    rows: z
      .array(QuoteScopeRow)
      .max(ScopeCategory.options.length)
      .refine((rows) => new Set(rows.map((r) => r.category)).size === rows.length, {
        error: 'one state for each category',
      }),
    front_area: FrontAreaRule.nullable(),
  })
  .strict();
export type QuoteScope = z.infer<typeof QuoteScope>;

/** An item of the plan as it is now. */
export const ScopeItem = z
  .object({
    boq_line_id: z.string().min(1).max(160),
    category: ScopeCategory,
    label: z.string().min(1).max(200),
    room: z.string().max(40).nullable(),
    quantity: z.number().min(0),
    unit: BoqLine.shape.unit,
    /**
     * True when the quotation still holds a line of this kind in this place that the plan no longer
     * has: the item was probably changed (a wider door), not forgotten.
     */
    after_change: z.boolean(),
  })
  .strict();
export type ScopeItem = z.infer<typeof ScopeItem>;

export const FirmFrontArea = z
  .object({
    run_id: z.string().max(40),
    label: z.string().min(1).max(40),
    room: z.string().max(40).nullable(),
    main_sq_m: z.number().min(0),
    /** Null when the wardrobe has none. */
    loft_sq_m: z.number().min(0).nullable(),
    skirting_sq_m: z.number().min(0).nullable(),
    /** By the firm's rule; null while the firm has not chosen one. */
    counted_sq_m: z.number().min(0).nullable(),
  })
  .strict();
export type FirmFrontArea = z.infer<typeof FirmFrontArea>;

export const ScopeGaps = z
  .object({
    /** `not_set`: no position on anything, so nothing can be called missing. */
    status: z.enum(['set', 'not_set']),
    scope: QuoteScope.nullable(),
    /** False when the quotation has no line from a readable plan: nothing could be compared. */
    plan_compared: z.boolean(),
    /** Included, in the plan, and on no line of the quotation. */
    missing: z.array(ScopeItem),
    /** Excluded or by others, in the plan and not quoted: said quietly. */
    outside: z.array(ScopeItem),
    /** In the plan, not quoted, and the firm has taken no position on the category. */
    not_decided: z.array(ScopeItem),
    /** Quoted although the firm says the category is excluded or by others. */
    quoted_outside: z.array(ScopeItem),
    /** Included by the firm, but the plan has nothing of it to compare with. */
    not_in_plan: z.array(ScopeCategory),
    /** Lines not taken from this plan (typed by hand). They may cover a missing item; a person must say. */
    unlinked_lines: z.number().int().min(0),
    front_areas: z.array(FirmFrontArea),
  })
  .strict();
export type ScopeGaps = z.infer<typeof ScopeGaps>;

export const FinishPlace = z.enum([
  'floor',
  'wall',
  'wall_face',
  'dado',
  'ceiling',
  'carcass',
  'shutter',
]);
export type FinishPlace = z.infer<typeof FinishPlace>;

/** One side of a finish change. A null `id` is "Not chosen". */
export const FinishSide = z
  .object({
    id: z.string().max(80).nullable(),
    name: z.string().min(1).max(120),
    /** The exact product code, when one was chosen for the surface. */
    code: z.string().max(120).nullable(),
  })
  .strict();
export type FinishSide = z.infer<typeof FinishSide>;
export const FINISH_NOT_CHOSEN = 'Not chosen';

export const FinishChange = z
  .object({
    ref: z.string().min(1).max(160),
    surface: FinishPlace,
    category: ScopeCategory,
    /** "Floor", "Wardrobe, doors". */
    label: z.string().min(1).max(120),
    room: z.string().max(40).nullable(),
    old: FinishSide,
    new: FinishSide,
    from_plan_version: z.number().int().min(1),
    /** The quotation line of the surface, or null when no single line holds it. */
    line_key: z.uuid().nullable(),
    /** The firm's position on the category, or null while it has none. */
    scope: ScopeState.nullable(),
  })
  .strict();
export type FinishChange = z.infer<typeof FinishChange>;

export const FinishChanges = z
  .object({
    /** False when an older plan version could not be read: an empty list then proves nothing. */
    compared: z.boolean(),
    items: z.array(FinishChange),
    /** What the plan holds no choice for, so no change of it can be seen. */
    cannot_see: z.array(z.string().min(1).max(120)),
  })
  .strict();
export type FinishChanges = z.infer<typeof FinishChanges>;

import { SearchText } from './discovery';
import { Chip, IDEAS_PAGE, type IdeasSearchFilters } from './ideas';
import { InspirationBudgetBand } from './inspiration';
import { RoomType } from './portfolio';
import type { ChipRef } from './studio';
import { z } from './zod';

/**
 * SMC-10 search by sentence (`POST /search/parse`), behind `features.smc_nl_search`. A sentence
 * becomes chips the person can take away before anything is searched. The sentence travels only in a
 * request body and is never stored or logged (MVP-D-077). Tatva AI may propose a room, a style, a
 * colour family or a material from the product's own lists; code keeps or refuses each one.
 */
export const SearchParseSurface = z.enum(['ideas', 'studio']);
export type SearchParseSurface = z.infer<typeof SearchParseSurface>;

/**
 * PT-06 (`mvx_search_v2`): which results the sentence is for. Sent only by clients that know it, so
 * an older client never receives `scope_chips`.
 */
export const SearchScope = z.enum(['ideas', 'professionals', 'boards']);
export type SearchScope = z.infer<typeof SearchScope>;

export const SearchParseBody = z
  .object({ q: SearchText, surface: SearchParseSurface, scope: SearchScope.optional() })
  .strict();
export type SearchParseBody = z.infer<typeof SearchParseBody>;

/**
 * `Chip` plus a budget band and a city, and two sources: `tatva_ai`, and `amount_band` for a band
 * worked out from an amount, which always says what it rests on. `Chip` itself is unchanged.
 */
export const ParsedChip = z
  .object({
    kind: z.enum([...Chip.shape.kind.options, 'budget', 'city']),
    slug: Chip.shape.slug,
    label: Chip.shape.label,
    source: z.enum(['exact', 'synonym', 'tatva_ai', 'amount_band']),
    /** How many Tatva quotations the band rests on; which ones is for staff only. */
    basis: z
      .object({ quotation_count: z.number().int().positive(), as_of: z.iso.datetime() })
      .strict()
      .optional(),
  })
  .strict()
  .refine((c) => (c.source === 'amount_band') === (c.basis !== undefined), {
    message: 'basis goes with amount_band',
    path: ['basis'],
  });
export type ParsedChip = z.infer<typeof ParsedChip>;

/**
 * Why words were not used. `amount`: money no published band covers. `not_used_here`: the words
 * name a filter this search does not have, or a second band or city.
 */
export const NotUnderstoodReason = z.enum(['unknown', 'amount', 'not_used_here']);
export type NotUnderstoodReason = z.infer<typeof NotUnderstoodReason>;

/** Why Tatva AI did not read the words that were left over. */
export const SearchParseFallback = z.enum([
  'guest',
  'ai_off',
  'not_set_up',
  'consent_required',
  'limit_reached',
  'model_failed',
]);
export type SearchParseFallback = z.infer<typeof SearchParseFallback>;

export const ScopeChip = z
  .object({
    key: z.enum([
      'room',
      'style',
      'colour_family',
      'material',
      'budget',
      'city',
      'trade',
      'language',
      'budget_band',
    ]),
    value: z.string().min(1).max(60),
    label: z.string().min(1).max(100),
    words: z.string().max(100).optional(),
  })
  .strict();
export type ScopeChip = z.infer<typeof ScopeChip>;

export const SearchParseResult = z
  .object({
    chips: z.array(ParsedChip).max(14),
    not_understood: z
      .array(z.object({ text: z.string().min(1).max(100), reason: NotUnderstoodReason }).strict())
      .max(50),
    mode: z.enum(['tatva_ai', 'words_only']),
    /** Present only when words were left over and Tatva AI did not read them. */
    reason: SearchParseFallback.optional(),
    /**
     * PT-06: present only when the body named a `scope` and `mvx_search_v2` is on. The chips in that
     * scope's own vocabulary (for professionals the HZ-06 keys: `trade`, `budget_band`, `language`,
     * `city`, `style`; a pincode cannot travel in search text, which refuses six-digit runs); a budget band keeps the words it came from.
     */
    scope_chips: z.array(ScopeChip).max(20).optional(),
    /** PT-06: chips this scope cannot filter by, by label ("Not used here"). */
    scope_not_used: z.array(z.string().max(100)).max(20).optional(),
  })
  .strict();
export type SearchParseResult = z.infer<typeof SearchParseResult>;

const slugs = (max: number) => z.array(z.string().min(1).max(60)).max(max);

/**
 * What the model answers (seed 223 stores this schema; a test keeps them equal). No budget band and
 * no city: those come only from the person's own words.
 */
export const SearchParseModelOutput = z
  .object({
    room: slugs(3),
    style: slugs(IDEAS_PAGE.max_styles),
    colour_family: slugs(3),
    material: slugs(3),
    unknown_words: z.array(z.string().min(1).max(60)).max(10),
    flags: z.object({ injection_suspected: z.boolean() }).strict(),
  })
  .strict();
export type SearchParseModelOutput = z.infer<typeof SearchParseModelOutput>;

/** `search.budget_words`: staff's words for each band. */
const words = z.array(z.string().trim().min(2).max(40)).max(20);
export const SearchBudgetWordsSetting = z
  .object({ essential: words, comfort: words, premium: words, luxury: words })
  .strict();
export type SearchBudgetWordsSetting = z.infer<typeof SearchBudgetWordsSetting>;

const share = z
  .object({ from: z.number().min(0).max(100), to: z.number().min(0).max(100) })
  .strict();
/** Percent of the sorted quotations each band covers, lowest band first and never overlapping. */
export const SearchBudgetBandWindows = z
  .object({ essential: share, comfort: share, premium: share, luxury: share })
  .strict()
  .refine(
    (w) =>
      InspirationBudgetBand.options
        .flatMap((b) => [w[b].from, w[b].to])
        .every((v, i, all) => i === 0 || v >= all[i - 1]!),
    { message: 'bands go from low to high without overlapping' },
  );
export type SearchBudgetBandWindows = z.infer<typeof SearchBudgetBandWindows>;

const BandRange = z
  .object({
    min_paise: z.number().int().nonnegative(),
    max_paise: z.number().int().nonnegative(),
    quotation_count: z.number().int().positive(),
    source_ids: z.array(z.uuid()).min(1),
  })
  .strict()
  .refine((r) => r.min_paise <= r.max_paise, { message: 'the lowest amount comes first' })
  .refine((r) => new Set(r.source_ids).size === r.quotation_count, {
    message: 'quotation_count is the number of quotations listed',
  });

/**
 * `search.budget_amount_bands`: the ranges staff published from `computeBudgetBands`, with when,
 * from what and how they were worked out. Absent until the founder has picked the windows.
 */
export const SearchBudgetAmountBandsSetting = z
  .object({
    computed_at: z.iso.datetime(),
    /** Which quotations were read. */
    source: z.enum(['project_estimates', 'quotation_studio']),
    windows: SearchBudgetBandWindows,
    min_sample: z.number().int().positive(),
    bands: z.partialRecord(RoomType, z.partialRecord(InspirationBudgetBand, BandRange)),
  })
  .strict();
export type SearchBudgetAmountBandsSetting = z.infer<typeof SearchBudgetAmountBandsSetting>;

const of = (chips: readonly ParsedChip[], kind: ParsedChip['kind']) =>
  chips.filter((c) => c.kind === kind).map((c) => c.slug);

/**
 * "Show results" for Ideas: the kept chips as filters. Furniture, lighting, features and themes have
 * no filter, so their names join the text, as in every other search. With no chip left the sentence
 * itself is searched as plain words.
 */
export function ideasSearchOf(
  chips: readonly ParsedChip[],
  sentence: string,
): { q?: string; filters?: IdeasSearchFilters } {
  if (chips.length === 0) return { q: sentence };
  const text = chips
    .filter((c) => ['furniture', 'lighting', 'feature', 'theme'].includes(c.kind))
    .map((c) => c.label)
    .join(' ')
    .slice(0, 100);
  const some = (v: string[]) => (v.length > 0 ? v : undefined);
  const raw = {
    room: some(of(chips, 'room')) as IdeasSearchFilters['room'],
    style: some(of(chips, 'style')),
    category: of(chips, 'trade')[0],
    locality: some(of(chips, 'area')),
    colour_family: some(of(chips, 'colour_family')),
    material: some(of(chips, 'material')),
    budget: of(chips, 'budget')[0] as IdeasSearchFilters['budget'],
    city: of(chips, 'city')[0],
  };
  const filters = Object.fromEntries(
    Object.entries(raw).filter(([, v]) => v !== undefined),
  ) as IdeasSearchFilters;
  return {
    ...(text ? { q: text } : {}),
    ...(Object.keys(filters).length > 0 ? { filters } : {}),
  };
}

/** "Show results" for Studio (`POST /studio/find`), which already takes every other chip kind. */
export function studioFindOf(
  chips: readonly ParsedChip[],
  sentence: string,
): { q?: string; chips?: ChipRef[] } {
  const refs = chips.flatMap((c) =>
    c.kind === 'budget' || c.kind === 'city' ? [] : [{ kind: c.kind, slug: c.slug }],
  );
  return refs.length > 0 ? { chips: refs.slice(0, 12) } : { q: sentence };
}

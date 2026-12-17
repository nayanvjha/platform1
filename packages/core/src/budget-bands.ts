/**
 * SMC-10 budget bands (D-SMC-12): what "comfort" or "premium" means in rupees for one room, worked
 * out from real quotations and never by a model. Pure, with no figures of its own: the founder picks
 * the windows, and staff publish the result in `search.budget_amount_bands`. Until then an amount in
 * a search is "not understood". SMC-12 reads the same setting with `bandForAmount`.
 */
export const BUDGET_BAND_SLUGS = ['essential', 'comfort', 'premium', 'luxury'] as const;
export type BudgetBandSlug = (typeof BUDGET_BAND_SLUGS)[number];

/** What one quotation asks for one room of the standard size. */
export interface TracedTotal {
  quotation_id: string;
  room_type: string;
  total_paise: number;
}

/** A band's share of the sorted totals, in percent: 0 to 25 is the cheapest quarter. */
export type BandWindows = Record<BudgetBandSlug, { from: number; to: number }>;

export interface BudgetBandRange {
  min_paise: number;
  max_paise: number;
  quotation_count: number;
  /** The quotations it rests on. Staff only. */
  source_ids: string[];
}
export type RoomBudgetBands = Partial<Record<BudgetBandSlug, BudgetBandRange>>;

/** Nearest rank (Postgres `percentile_disc`): always a total somebody was really quoted. */
const ranked = (sorted: readonly TracedTotal[], percent: number) =>
  sorted[Math.max(0, Math.ceil((percent / 100) * sorted.length) - 1)]!.total_paise;

/**
 * The bands of each room type that has at least `minSample` quotations. The order of the input does
 * not matter. A window no quotation falls in gives no band.
 */
export function computeBudgetBands(
  totals: readonly TracedTotal[],
  windows: BandWindows,
  minSample: number,
): Record<string, RoomBudgetBands> {
  const out: Record<string, RoomBudgetBands> = {};
  for (const room of [...new Set(totals.map((t) => t.room_type))].sort()) {
    const sorted = totals
      .filter((t) => t.room_type === room)
      .sort((a, b) => a.total_paise - b.total_paise);
    if (new Set(sorted.map((t) => t.quotation_id)).size < minSample) continue;
    const bands: RoomBudgetBands = {};
    for (const slug of BUDGET_BAND_SLUGS) {
      const { from, to } = windows[slug];
      const [min_paise, max_paise] = [ranked(sorted, from), ranked(sorted, to)];
      const inside = sorted.filter((t) => t.total_paise >= min_paise && t.total_paise <= max_paise);
      const source_ids = [...new Set(inside.map((t) => t.quotation_id))].sort();
      if (source_ids.length > 0)
        bands[slug] = { min_paise, max_paise, quotation_count: source_ids.length, source_ids };
    }
    out[room] = bands;
  }
  return out;
}

/**
 * The band an amount falls in, or null: no bands for that room, or an amount below, above or between
 * them. An amount on the line between two bands takes the lower one.
 */
export function bandForAmount(
  amountPaise: number,
  roomType: string,
  bands: Readonly<Partial<Record<string, RoomBudgetBands>>>,
): BudgetBandSlug | null {
  const room = bands[roomType];
  const holds = (slug: BudgetBandSlug) => {
    const r = room?.[slug];
    return r !== undefined && amountPaise >= r.min_paise && amountPaise <= r.max_paise;
  };
  return BUDGET_BAND_SLUGS.find(holds) ?? null;
}

const RUPEES: readonly (readonly [RegExp, number])[] = [
  [/^(?:k|thousand)$/, 1e3],
  [/^(?:lakhs?|lacs?)$/, 1e5],
  [/^(?:crores?|cr)$/, 1e7],
];

/** "3 lakh", "₹2,50,000" or "Rs 80k" in paise; null for a range, which names no single amount. */
export function amountInPaise(text: string): number | null {
  const m =
    /^(?:(?:₹|rs\.?|inr)\s*)?(\d[\d,]*(?:\.\d+)?)\s*([a-z]+)?(?:\s*(?:rupees|rs|inr))?$/i.exec(
      text.trim(),
    );
  if (!m) return null;
  const unit = (m[2] ?? '').toLowerCase();
  const times = /^(?:|rupees|rs|inr)$/.test(unit) ? 1 : RUPEES.find(([re]) => re.test(unit))?.[1];
  if (times === undefined) return null;
  return Math.round(Number(m[1]!.replace(/,/g, '')) * times * 100);
}

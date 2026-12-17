import { SMC_METRICS, type SmcBaseline, type SmcMeasured } from '@tatva/contracts';

/**
 * SMC-27: the scorers of the Studio, moodboard and community metrics (test support; nothing in the
 * product calls them). Pure: same input, same number. Definitions are doc 12's; no gate value is
 * here, because the founder records those after a baseline (D-SMC-09).
 */

const mean = (v: readonly number[]) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0);

/** Discounted gain of the first `k` grades, against the best order the same grades allow. */
export function ndcgAt(
  ranked: readonly string[],
  grades: Readonly<Record<string, number>>,
  k = 10,
): number {
  const gain = (g: number, i: number) => (2 ** g - 1) / Math.log2(i + 2);
  const sum = (v: readonly number[]) => v.slice(0, k).reduce((a, g, i) => a + gain(g, i), 0);
  const best = sum(Object.values(grades).sort((a, b) => b - a));
  return best === 0 ? 0 : sum(ranked.map((id) => grades[id] ?? 0)) / best;
}

/** Share of the first `k` places holding something graded at least `relevant`. Empty places miss. */
export function precisionAt(
  ranked: readonly string[],
  grades: Readonly<Record<string, number>>,
  k = 10,
  relevant = 2,
): number {
  return ranked.slice(0, k).filter((id) => (grades[id] ?? 0) >= relevant).length / k;
}

/** Share of the wanted ids found in the first `k`. */
export function recallAt(ranked: readonly string[], wanted: readonly string[], k = 10): number {
  const top = new Set(ranked.slice(0, k));
  return wanted.length === 0 ? 0 : wanted.filter((id) => top.has(id)).length / wanted.length;
}

/** Overlap of two masks of the same size (true is the object): intersection over union. */
export function maskIou(a: ArrayLike<boolean>, b: ArrayLike<boolean>): number {
  if (a.length !== b.length) throw new Error('masks differ in size');
  let both = 0;
  let either = 0;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] && b[i]) both += 1;
    if (a[i] || b[i]) either += 1;
  }
  return either === 0 ? 1 : both / either;
}

/** Cosine similarity of every pair on a page: how many are near copies, and the average. */
export function pageSimilarity(
  vectors: readonly (readonly number[])[],
  nearCopy = 0.95,
): { near_duplicates: number; mean: number } {
  const size = (v: readonly number[]) => Math.hypot(...v);
  const pairs: number[] = [];
  vectors.forEach((a, i) =>
    vectors.slice(i + 1).forEach((b) => {
      const d = size(a) * size(b);
      pairs.push(d === 0 ? 0 : a.reduce((t, x, n) => t + x * (b[n] ?? 0), 0) / d);
    }),
  );
  return { near_duplicates: pairs.filter((p) => p >= nearCopy).length, mean: mean(pairs) };
}

/** Median and 95th percentile (nearest rank) of timings, in whole tenths of a millisecond. */
export function timing(samples: readonly number[]): {
  value: number;
  p95: number;
  samples: number;
} {
  if (samples.length === 0) throw new Error('no samples');
  const s = [...samples].sort((a, b) => a - b);
  const at = (q: number) => Math.round(s[Math.max(0, Math.ceil(q * s.length) - 1)]! * 10) / 10;
  return { value: at(0.5), p95: at(0.95), samples: s.length };
}

/** One made moodboard as the generator suite sees it. */
export interface MoodboardCase {
  /** Ids the generator was offered: real catalogue items and designs. */
  offered: readonly string[];
  placed: readonly { source_id: string | null; price_shown?: boolean }[];
  /** Whether the founder's price rule lets this board show prices (SMC-08, D-SMC-05). */
  prices_allowed: boolean;
}

/** The generator's hard rules: nothing invented, and no price that is not allowed. */
export function moodboardBreaches(cases: readonly MoodboardCase[]): {
  invented: number;
  prices: number;
} {
  let invented = 0;
  let prices = 0;
  for (const c of cases) {
    const offered = new Set(c.offered);
    for (const p of c.placed) {
      if (!p.source_id || !offered.has(p.source_id)) invented += 1;
      if (p.price_shown === true && !c.prices_allowed) prices += 1;
    }
  }
  return { invented, prices };
}

/** Parsed search filters against what people expected, and the hard rule on allowed values. */
export function filterScores(
  cases: readonly {
    expected: Readonly<Record<string, readonly string[]>>;
    parsed: Readonly<Record<string, readonly string[]>>;
  }[],
  allowed: Readonly<Record<string, readonly string[]>>,
): { exact: number; outside: number } {
  const flat = (f: Readonly<Record<string, readonly string[]>>) =>
    Object.entries(f)
      .flatMap(([k, v]) => v.map((x) => `${k}=${x}`))
      .sort()
      .join('&');
  return {
    exact: mean(cases.map((c) => (flat(c.expected) === flat(c.parsed) ? 1 : 0))),
    outside: cases
      .flatMap((c) => Object.entries(c.parsed).flatMap(([k, v]) => v.map((x) => [k, x] as const)))
      .filter(([k, x]) => !(allowed[k] ?? []).includes(x)).length,
  };
}

/** The hard rules a run broke. Measured values never appear here: they have no gate yet. */
export function brokenHardRules(results: SmcBaseline['results']): SmcMeasured[] {
  return results.filter((r): r is SmcMeasured => {
    if (r.state !== 'measured') return false;
    const m = SMC_METRICS[r.metric];
    return 'must_be' in m && r.value !== m.must_be;
  });
}

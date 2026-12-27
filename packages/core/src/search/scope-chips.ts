/**
 * PT-06 (TATVA-MVP-EXPERIENCE): one sentence, three scopes. The sentence reader (`search-parse.ts`)
 * gives chips in the Ideas vocabulary; this maps them to what each scope can filter by, and reads
 * the professional directory's own keys from the words (HZ-06 vocabulary: `trade`, `budget_band`,
 * `languages`, `city`). Pure code over word lists: no model, nothing stored.
 *
 * Budget words (FR-7): an amount ("8 lakh", "8,00,000", "Rs 12 lakh", "1.2 crore"), a range ("5 to
 * 10 lakh", Hindi "5 se 10 lakh") or a ceiling ("under 8 lakh", Hindi "8 lakh ke andar", "8 lakh
 * tak", "8 lakh se kam") maps to the nearest of the four HZ-01 bands, and the chip keeps the words
 * it came from.
 */

import { takeAmounts } from '../search-parse';

export type SearchScope = 'ideas' | 'professionals' | 'boards';

/** The HZ-01 bands, low to high, with their upper limits in rupees (the last has none). */
export const PRO_BUDGET_BANDS = [
  { slug: 'under_5l', max: 5_00_000 },
  { slug: '5_to_15l', max: 15_00_000 },
  { slug: '15_to_40l', max: 40_00_000 },
  { slug: '40l_plus', max: Number.POSITIVE_INFINITY },
] as const;
export type ProBudgetSlug = (typeof PRO_BUDGET_BANDS)[number]['slug'];

const PRO_BAND_LABEL: Record<ProBudgetSlug, string> = {
  under_5l: 'Under 5 lakh',
  '5_to_15l': '5 to 15 lakh',
  '15_to_40l': '15 to 40 lakh',
  '40l_plus': '40 lakh and above',
};

/** Languages a professional may list (HZ-01), by the words people type for them. */
export const LANGUAGE_WORDS: Record<string, readonly string[]> = {
  hi: ['hindi', 'हिंदी', 'हिन्दी'],
  en: ['english'],
  mr: ['marathi', 'मराठी'],
  ta: ['tamil'],
  te: ['telugu'],
  kn: ['kannada'],
  ml: ['malayalam'],
  bn: ['bengali', 'bangla'],
  gu: ['gujarati'],
  pa: ['punjabi'],
};
const LANGUAGE_LABEL: Record<string, string> = {
  hi: 'Hindi',
  en: 'English',
  mr: 'Marathi',
  ta: 'Tamil',
  te: 'Telugu',
  kn: 'Kannada',
  ml: 'Malayalam',
  bn: 'Bengali',
  gu: 'Gujarati',
  pa: 'Punjabi',
};

/** One chip as the sentence reader gives it (Ideas vocabulary). */
export interface ReadChip {
  kind: string;
  slug: string;
  label: string;
  source?: string;
}

/** A chip in the scope's own vocabulary. `words` is what the person typed, for budgets. */
export interface ScopeChip {
  key:
    | 'room'
    | 'style'
    | 'colour_family'
    | 'material'
    | 'budget'
    | 'city'
    | 'trade'
    | 'language'
    | 'budget_band';
  value: string;
  label: string;
  words?: string;
}

export interface ScopeVocabulary {
  /** Active trades (categories) with the words that name them. */
  trades: readonly { slug: string; name: string; words?: readonly string[] }[];
  /** The words that name each Ideas budget band (`search.budget_words`), so its chip can say them. */
  budgetWords?: Partial<Record<string, readonly string[]>>;
}

export interface ScopeReading {
  chips: ScopeChip[];
  /** Chips the reader found that this scope cannot filter by, by label. */
  not_used_here: string[];
}

const NUMBER = String.raw`(\d+(?:[.,]\d+)*)`;
const AMOUNT = new RegExp(
  String.raw`(?:(?<![a-z])(?:₹|rs\.?|inr))?\s*${NUMBER}\s*(lakhs?|lacs?|l\b|crores?|cr\b|k\b|thousand)?`,
  'gi',
);

/** Rupees in one amount phrase, or null when it is not money. */
export function rupees(numberText: string, unit: string | undefined): number | null {
  const n = Number(numberText.replace(/,/g, ''));
  if (!Number.isFinite(n) || n <= 0) return null;
  const u = (unit ?? '').toLowerCase();
  if (/^(lakh|lakhs|lac|lacs|l)$/.test(u)) return Math.round(n * 1_00_000);
  if (/^(crore|crores|cr)$/.test(u)) return Math.round(n * 1_00_00_000);
  if (/^(k|thousand)$/.test(u)) return Math.round(n * 1_000);
  // A bare number (after a rupee mark) counts only when it is plainly rupees.
  return n >= 10_000 ? Math.round(n) : null;
}

/** The band an amount falls in. */
export function bandOf(amount: number): ProBudgetSlug {
  return PRO_BUDGET_BANDS.find((b) => amount <= b.max)!.slug;
}

/**
 * FR-7: the budget the words name, as one HZ-01 band and the words it came from. A range takes the
 * band of its middle; a ceiling ("under", "ke andar", "tak", "se kam") the band of its ceiling.
 */
export function proBudgetFromText(text: string): { band: ProBudgetSlug; words: string } | null {
  const s = text.toLowerCase();
  const range = new RegExp(
    String.raw`${NUMBER}\s*(lakhs?|lacs?|l|crores?|cr|k)?\s*(?:to|-|–|se)\s*${NUMBER}\s*(lakhs?|lacs?|l\b|crores?|cr\b|k\b)`,
    'i',
  ).exec(s);
  if (range) {
    const hiUnit = range[4];
    const lo = rupees(range[1]!, range[2] ?? hiUnit);
    const hi = rupees(range[3]!, hiUnit);
    if (lo !== null && hi !== null && lo <= hi) {
      return { band: bandOf((lo + hi) / 2), words: range[0].trim() };
    }
  }
  for (const m of s.matchAll(AMOUNT)) {
    const unit = m[2];
    // A bare number is money only with a rupee mark, so a pincode is never read as a budget.
    if (!unit && !/^\s*(₹|rs|inr)/.test(m[0])) continue;
    const amount = rupees(m[1]!, unit);
    if (amount === null) continue;
    const after = s.slice((m.index ?? 0) + m[0].length);
    const before = s.slice(0, m.index ?? 0);
    const ceilingAfter = /^\s*(ke andar|tak|se kam|ke neeche|ke niche|max|maximum)\b/.exec(after);
    const ceilingBefore = /(under|below|within|upto|up to|less than|max|maximum)\s*$/.exec(before);
    const words = [ceilingBefore?.[0], m[0], ceilingAfter?.[0]]
      .filter(Boolean)
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
    return { band: bandOf(amount), words };
  }
  return null;
}

const words = (text: string) => ` ${text.toLowerCase().replace(/[^\p{L}\p{M}\d]+/gu, ' ')} `;

/** Languages named in the words. */
export function languagesFromText(text: string): string[] {
  const w = words(text);
  return Object.entries(LANGUAGE_WORDS)
    .filter(([, names]) => names.some((n) => w.includes(` ${n.toLowerCase()} `)))
    .map(([code]) => code);
}

/** Trades named in the words (a trade's name, its slug words or its own words). */
export function tradesFromText(text: string, vocab: ScopeVocabulary): ScopeChip[] {
  const w = words(text);
  const out: ScopeChip[] = [];
  for (const t of vocab.trades) {
    const names = [t.name, t.slug.replace(/-/g, ' '), ...(t.words ?? [])].map((n) =>
      n.toLowerCase(),
    );
    const singular = names.map((n) => n.replace(/s$/, ''));
    if ([...names, ...singular].some((n) => n.length > 2 && w.includes(` ${n} `))) {
      out.push({ key: 'trade', value: t.slug, label: t.name });
    }
  }
  return out;
}

/** What a `ScopeChip` may filter by: a chip of another kind (an area, a lamp) is not offered here. */
const SCOPE_KEYS: ReadonlySet<string> = new Set([
  'room',
  'style',
  'colour_family',
  'material',
  'budget',
  'city',
  'trade',
]);

/**
 * FR-7: the words an Ideas budget band came from. An amount keeps its amount words ("under 8 lakh");
 * a band named by a word keeps that word, longest first. Nothing when the band says its own name.
 */
function ideasBudgetWords(
  chip: ReadChip,
  sentence: string,
  vocab: ScopeVocabulary,
): string | undefined {
  if (chip.source === 'amount_band')
    return proBudgetFromText(sentence)?.words ?? takeAmounts(sentence).amounts[0];
  const said = words(sentence);
  return [...(vocab.budgetWords?.[chip.slug] ?? [])]
    .sort((a, b) => b.length - a.length)
    .find((w) => said.includes(words(w)) && w.toLowerCase() !== chip.label.toLowerCase());
}

/**
 * The chips for one scope. Ideas: the reader's chips, a budget band with the words it came from. Boards: rooms, styles, colours and
 * materials (boards have no budget or city). Professionals: city and style from the reader, plus
 * trade, budget band and languages from the words; rooms, colours and materials are
 * listed as not used here.
 */
export function scopeChips(
  scope: SearchScope,
  read: readonly ReadChip[],
  sentence: string,
  vocab: ScopeVocabulary,
): ScopeReading {
  const as = (c: ReadChip): ScopeChip => ({
    key: c.kind as ScopeChip['key'],
    value: c.slug,
    label: c.label,
  });
  if (scope === 'ideas') {
    return {
      chips: read
        .filter((c) => SCOPE_KEYS.has(c.kind))
        .map((c) => {
          const from = c.kind === 'budget' ? ideasBudgetWords(c, sentence, vocab) : undefined;
          return { ...as(c), ...(from ? { words: from.slice(0, 100) } : {}) };
        }),
      not_used_here: [],
    };
  }
  if (scope === 'boards') {
    const keep = new Set(['room', 'style', 'colour_family', 'material']);
    return {
      chips: read.filter((c) => keep.has(c.kind)).map(as),
      not_used_here: read.filter((c) => !keep.has(c.kind)).map((c) => c.label),
    };
  }
  const keep = new Set(['city', 'style']);
  const chips: ScopeChip[] = read.filter((c) => keep.has(c.kind)).map(as);
  chips.push(...tradesFromText(sentence, vocab));
  const budget = proBudgetFromText(sentence);
  if (budget) {
    chips.push({
      key: 'budget_band',
      value: budget.band,
      label: PRO_BAND_LABEL[budget.band],
      words: budget.words,
    });
  }
  for (const code of languagesFromText(sentence)) {
    chips.push({ key: 'language', value: code, label: LANGUAGE_LABEL[code] ?? code });
  }
  return {
    chips,
    // A trade the reader found is used when the trades found here name it too.
    not_used_here: read
      .filter(
        (c) =>
          !keep.has(c.kind) &&
          c.kind !== 'budget' &&
          !chips.some((x) => x.key === c.kind && x.value === c.slug),
      )
      .map((c) => c.label),
  };
}

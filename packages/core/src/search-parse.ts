/**
 * SMC-10 search by sentence: pure, no model and no I/O. Tatva AI only proposes; this file decides.
 *
 * Pass 1 (`readSentence`) is the word list search already has (`extractChips`), plus budget words,
 * city names and amounts of money. Pass 2 (`acceptParse`) takes what a model proposed for the words
 * left over and keeps a value only when it is in the closed list the server gave it. A budget band
 * and a city never come from a model: the person's own words must name them.
 */
import {
  chipKey,
  dictionaryChips,
  extractChips,
  phraseForm,
  SEARCH_CAPS,
  type buildSearchDictionary,
  type ChipKind,
  type SearchChip,
} from './ideas-search';
import {
  amountInPaise,
  bandForAmount,
  BUDGET_BAND_SLUGS,
  type BudgetBandSlug,
  type RoomBudgetBands,
} from './budget-bands';

export interface SentenceChip {
  kind: ChipKind | 'budget' | 'city';
  slug: string;
  label: string;
  source: 'exact' | 'synonym' | 'tatva_ai' | 'amount_band';
  /** For `amount_band`: how many quotations the band rests on, and when it was worked out. */
  basis?: { quotation_count: number; as_of: string };
}

export interface LeftOut {
  text: string;
  /** `unknown`: no such word. `amount`: money no published band covers. `not_used_here`: see `surface`. */
  reason: 'unknown' | 'amount' | 'not_used_here';
}

export interface SentenceContext {
  dictionary: ReturnType<typeof buildSearchDictionary>;
  /** Studio has no budget and no city filter. */
  surface: 'ideas' | 'studio';
  /** `search.budget_words`: staff's words per band. The band's own name always counts. */
  budgetWords: Partial<Record<BudgetBandSlug, readonly string[]>>;
  /** Only the cities the city filter accepts now; empty while that filter is off. */
  cities: readonly { slug: string; name: string }[];
}

export interface SentenceReading {
  chips: SentenceChip[];
  leftOut: LeftOut[];
  /** Words nothing recognised, in order: what a model may be asked about. */
  unread: string[];
}

/** What a model may propose (checked against its own schema before it gets here). */
export interface ProposedFilters {
  room: readonly string[];
  style: readonly string[];
  colour_family: readonly string[];
  material: readonly string[];
  unknown_words: readonly string[];
}

/** The kinds a model may propose, with the most one search may hold. */
export const PROPOSABLE = { room: 3, style: SEARCH_CAPS.styles, colour_family: 3, material: 3 };
export type ProposableKind = keyof typeof PROPOSABLE;
export const PROPOSABLE_KINDS = Object.keys(PROPOSABLE) as ProposableKind[];

/**
 * Words a sentence is built with. They name no filter, so they are neither searched for nor listed
 * as not understood.
 */
const SENTENCE_WORDS = new Set(
  (
    'i im we us me my our you your want wants need needs like love looking look find show see get give ' +
    'please some something that this these it is are be would could can should will have has ' +
    'design designs photo photos picture pictures home house by at from under below within over ' +
    'above around about upto than less more budget cost price nice good very really so but'
  ).split(' '),
);

/**
 * Money in a sentence: a number with a rupee sign, a unit (k, lakh, crore) or Indian or western
 * comma groups, or a bare number of four digits or more. A number followed by a length or area unit
 * is a size, not money. Read before `phraseForm`, which would take the commas away.
 */
const NUMBER = String.raw`\d[\d,]*(?:\.\d+)?`;
const UNIT = String.raw`(?:k|thousand|lakhs?|lacs?|crores?|cr)(?![a-z])`;
const MONEY = new RegExp(
  String.raw`(?:(?:₹|rs\.?|inr)\s*)?${NUMBER}(?:\s*${UNIT})?(?:\s*(?:-|to)\s*(?:(?:₹|rs\.?|inr)\s*)?${NUMBER}(?:\s*${UNIT})?)?(?:\s*(?:rupees|rs|inr)(?![a-z]))?`,
  'gi',
);
const SIZE_AFTER = /^\s*(?:sq|sqft|ft|feet|foot|inch|inches|mm|cm|m\b|x\s*\d|bhk|bed)/i;

function isMoney(match: string, after: string): boolean {
  if (/₹|rs|inr|rupees/i.test(match)) return true;
  if (new RegExp(String.raw`\d\s*${UNIT}`, 'i').test(match)) return true;
  if (SIZE_AFTER.test(after)) return false;
  return /\d,\d{2,3}/.test(match) || /\d{4,}/.test(match);
}

/** The amounts of money in a sentence, and the sentence with a mark where each one stood. */
export function takeAmounts(sentence: string): { amounts: string[]; rest: string } {
  const amounts: string[] = [];
  const rest = sentence.replace(MONEY, (match: string, offset: number) => {
    const prev = sentence[offset - 1];
    if (prev && /[a-z0-9]/i.test(prev)) return match;
    if (!isMoney(match, sentence.slice(offset + match.length))) return match;
    amounts.push(match.trim());
    return ` ${GAP} `;
  });
  return { amounts, rest };
}

/** Stands where a phrase was taken out, so the words around it never join into a new phrase. */
const GAP = '¦';
const MAX_WORDS = 3;

interface Extra {
  kind: 'budget' | 'city';
  slug: string;
  label: string;
  source: 'exact' | 'synonym';
}

const bandLabel = (slug: BudgetBandSlug) => slug[0]!.toUpperCase() + slug.slice(1);

function extraPhrases(ctx: SentenceContext): Map<string, Extra> {
  const map = new Map<string, Extra>();
  const add = (phrase: string, e: Extra) => {
    const key = phraseForm(phrase);
    if (key && key.split(' ').length <= MAX_WORDS && !map.has(key)) map.set(key, e);
  };
  for (const slug of BUDGET_BAND_SLUGS) {
    const base = { kind: 'budget' as const, slug, label: bandLabel(slug) };
    add(slug, { ...base, source: 'exact' });
    for (const w of ctx.budgetWords[slug] ?? []) add(w, { ...base, source: 'synonym' });
  }
  for (const c of ctx.cities) {
    const base = { kind: 'city' as const, slug: c.slug, label: c.name, source: 'exact' as const };
    add(c.name, base);
    add(c.slug, base);
  }
  return map;
}

/** Pass 1: the words the product already knows. */
export function readSentence(sentence: string, ctx: SentenceContext): SentenceReading {
  const { amounts, rest } = takeAmounts(sentence);
  const leftOut: LeftOut[] = amounts.map((text) => ({ text, reason: 'amount' }));
  const extras = extraPhrases(ctx);
  const own: SentenceChip[] = [];
  const words = phraseForm(rest).split(' ').filter(Boolean);
  const kept: string[] = [];
  for (let i = 0; i < words.length;) {
    let took = 0;
    for (let n = Math.min(MAX_WORDS, words.length - i); n >= 1 && !took; n--) {
      const phrase = words.slice(i, i + n).join(' ');
      const e = extras.get(phrase);
      if (!e) continue;
      if (ctx.surface === 'studio') {
        // A word Studio's own list knows stays with that list.
        if (ctx.dictionary.has(phrase)) break;
        leftOut.push({ text: phrase, reason: 'not_used_here' });
      } else if (!own.some((c) => c.kind === e.kind)) {
        own.push({ ...e });
      } else if (!own.some((c) => c.kind === e.kind && c.slug === e.slug)) {
        // One search takes one band and one city: the first one named.
        leftOut.push({ text: phrase, reason: 'not_used_here' });
      }
      took = n;
    }
    if (took) {
      kept.push(GAP);
      i += took;
    } else {
      kept.push(words[i]!);
      i += 1;
    }
  }
  const read = extractChips(kept.join(' '), ctx.dictionary);
  const unread = [...new Set(read.residual.split(' '))].filter(
    (w) => w && w !== GAP && !SENTENCE_WORDS.has(w),
  );
  const chips: SentenceChip[] = [...read.chips, ...own];
  return { chips, leftOut, unread };
}

/** The values a model may choose from: the product's own lists, never anything else. */
export function allowedFilters(
  dictionary: SentenceContext['dictionary'],
): Record<ProposableKind, SearchChip[]> {
  const out: Record<ProposableKind, SearchChip[]> = {
    room: [],
    style: [],
    colour_family: [],
    material: [],
  };
  for (const chip of dictionaryChips(dictionary).values())
    if (chip.kind in out) out[chip.kind as ProposableKind].push(chip);
  return out;
}

export interface ParseResult {
  chips: SentenceChip[];
  leftOut: LeftOut[];
  /** Proposed values kept and refused, for the run record. */
  added: number;
  refused: number;
}

/** Pass 1's answer on its own: every unread word is listed, so nothing is silently ignored. */
export function wordsOnly(reading: SentenceReading): ParseResult {
  return {
    chips: reading.chips,
    leftOut: [...reading.leftOut, ...unknown(reading.unread)],
    added: 0,
    refused: 0,
  };
}

const unknown = (words: readonly string[]): LeftOut[] =>
  words.map((text) => ({ text, reason: 'unknown' as const }));

/**
 * Pass 2. Pass 1 wins: a kind is only added to, never replaced. A value outside the closed list, or
 * past its cap, is refused. The model's own list of words it did not understand is believed only
 * when it kept to the list and added something; otherwise every unread word is listed.
 */
export function acceptParse(
  reading: SentenceReading,
  proposed: ProposedFilters,
  dictionary: SentenceContext['dictionary'],
): ParseResult {
  const allowed = dictionaryChips(dictionary);
  const chips = [...reading.chips];
  let added = 0;
  let refused = 0;
  for (const kind of PROPOSABLE_KINDS) {
    for (const slug of new Set(proposed[kind])) {
      if (chips.some((c) => c.kind === kind && c.slug === slug)) continue;
      const known = allowed.get(chipKey({ kind, slug }));
      const full =
        chips.length >= SEARCH_CAPS.chips ||
        chips.filter((c) => c.kind === kind).length >= PROPOSABLE[kind];
      if (!known || full) {
        refused += 1;
        continue;
      }
      chips.push({ kind, slug, label: known.label, source: 'tatva_ai' });
      added += 1;
    }
  }
  const said = new Set(proposed.unknown_words.flatMap((w) => phraseForm(w).split(' ')));
  const left =
    added > 0 && refused === 0 ? reading.unread.filter((w) => said.has(w)) : reading.unread;
  return { chips, leftOut: [...reading.leftOut, ...unknown(left)], added, refused };
}

/**
 * An amount of money as a budget band, from the bands staff published (`search.budget_amount_bands`).
 * Only when the sentence names one room and one amount and no band of its own: an amount for two
 * rooms, or for a whole home, says nothing about either. Otherwise the amount stays left out.
 */
export function withAmountBand(
  result: ParseResult,
  published: { computed_at: string; bands: Partial<Record<string, RoomBudgetBands>> } | undefined,
): ParseResult {
  const rooms = result.chips.filter((c) => c.kind === 'room');
  const amounts = result.leftOut.filter((l) => l.reason === 'amount');
  const [room] = rooms;
  const [amount] = amounts;
  if (!published || !room || !amount || rooms.length > 1 || amounts.length > 1) return result;
  if (result.chips.some((c) => c.kind === 'budget')) return result;
  const paise = amountInPaise(amount.text);
  const slug = paise === null ? null : bandForAmount(paise, room.slug, published.bands);
  const range = slug ? published.bands[room.slug]?.[slug] : undefined;
  if (!slug || !range) return result;
  const basis = { quotation_count: range.quotation_count, as_of: published.computed_at };
  return {
    ...result,
    chips: [
      ...result.chips,
      { kind: 'budget', slug, label: bandLabel(slug), source: 'amount_band', basis },
    ],
    leftOut: result.leftOut.filter((l) => l !== amount),
  };
}

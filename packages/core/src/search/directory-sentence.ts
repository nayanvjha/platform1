import { LANGUAGE_WORDS, type ScopeChip } from './scope-chips';

/**
 * PT-06 FR-4: what one sentence asks of the professional directory, from the answer of
 * `POST /search/parse` with the professionals scope. The filters are the directory's own (slugs and
 * codes); `rest` is what the person typed that is no filter, kept as the words to search for, so
 * "carpenter in Delhi who speaks Hindi" never quietly drops Delhi. Pure code, nothing stored.
 */
export interface SentenceAnswer {
  chips: readonly { kind: string; slug: string; label: string }[];
  not_understood: readonly { text: string; reason: string }[];
  scope_chips?: readonly ScopeChip[];
}

export interface DirectorySentence {
  trade: { slug: string; label: string } | null;
  areas: { slug: string; label: string }[];
  styles: { slug: string; label: string }[];
  city: string | null;
  budget: { band: string; words: string | null } | null;
  languages: string[];
  rest: string;
  /** What was understood but a list of professionals cannot be narrowed by, such as a room. */
  notUsed: string[];
}

/** Words that join a sentence and name nothing to look for. */
const JOINING = new Set(
  (
    'a an the in at on of for from with near nearby around who whom that which and or to my our me i ' +
    'we is are can could speak speaks speaking spoken language languages budget cost price within under ' +
    'below upto up less than good best need needs want wants looking find some any please home house ' +
    'mein ke ka ki se tak'
  ).split(' '),
);

/** Said when budget words hold no amount, so that they are not dropped in silence (FR-7). */
export const BUDGET_WITHOUT_AMOUNT = 'a budget with no amount';

/** Null when nothing in the sentence is a filter: it is then a plain search for the words. */
export function directorySentence(answer: SentenceAnswer): DirectorySentence | null {
  const scoped = answer.scope_chips ?? [];
  const of = (key: ScopeChip['key']) => scoped.filter((c) => c.key === key);
  const named = (c: { value: string; label: string }) => ({ slug: c.value, label: c.label });
  const [trade, ...otherTrades] = of('trade');
  const [band] = of('budget_band');
  const areas = answer.chips
    .filter((c) => c.kind === 'area')
    .map((c) => ({ slug: c.slug, label: c.label }));
  const languages = of('language').map((c) => c.value);
  const styles = of('style').map(named);
  const city = of('city')[0]?.value ?? null;
  if (!trade && !band && !city && !areas.length && !languages.length && !styles.length) return null;

  const said = new Set(languages.flatMap((l) => LANGUAGE_WORDS[l] ?? []));
  const rest = answer.not_understood
    .filter((n) => n.reason === 'unknown')
    .map((n) => n.text)
    .filter((w) => !said.has(w.toLowerCase()) && !JOINING.has(w.toLowerCase()))
    .join(' ');
  const used = new Set(['trade', 'area', 'style', 'city', 'budget']);
  return {
    trade: trade ? named(trade) : null,
    areas,
    styles,
    city,
    budget: band ? { band: band.value, words: band.words ?? null } : null,
    languages,
    rest,
    notUsed: [
      // "low budget" names a price band for ideas; professionals are listed by amounts only.
      ...(!band && answer.chips.some((c) => c.kind === 'budget') ? [BUDGET_WITHOUT_AMOUNT] : []),
      ...otherTrades.map((t) => t.label),
      ...answer.chips.filter((c) => !used.has(c.kind)).map((c) => c.label),
    ],
  };
}

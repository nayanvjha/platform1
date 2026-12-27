'use client';

import {
  IdeasSearchResult,
  ideasSearchOf,
  SearchCounts,
  SearchParseResult,
  type NotUnderstoodReason,
  type ParsedChip,
} from '@tatva/contracts';
import { buttonClass } from '@tatva/ui-web';
import Link from 'next/link';
import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from 'react';
import { IdeasGrid } from '@/components/ideas/IdeasGrid';
import { Icon } from '@tatva/icons/web';
import { Skeleton } from '@/components/ui/Skeleton';
import { SEARCH_COPY } from '@/content/site/search';
import { memberFetch, type MemberResult } from '@/lib/member-api';
import { dayMonthYear } from '@/lib/site-showcase';
import styles from './describe.module.css';
import site from './site.module.css';

const C = SEARCH_COPY.describe;

const FROM: Record<ParsedChip['source'], string> = {
  exact: C.fromWords,
  synonym: C.fromWords,
  tatva_ai: C.fromTatvaAi,
  amount_band: C.fromAmount,
};
const LEFT_OUT: readonly (readonly [NotUnderstoodReason, string])[] = [
  ['unknown', C.unknown],
  ['amount', C.amount],
  ['not_used_here', C.notHere],
];

const chipId = (c: ParsedChip) => `${c.kind}:${c.slug}`;

function failure(res: Extract<MemberResult<unknown>, { ok: false }>, otherwise: string): string {
  if (res.code === 'NETWORK') return C.offline;
  if (res.status === 400) return C.refused;
  if (res.status === 429) return C.busy;
  return otherwise;
}

interface Reading {
  sentence: string;
  result: SearchParseResult;
  chips: ParsedChip[];
}
interface Found {
  ideas: IdeasSearchResult['data'];
  next: string | null;
  /** PT-06 FR-5: filters whose removal finds something, by their place among the chips. */
  relaxed: { at: number; count: number }[];
}
/** At most this many looser searches are counted, and this many offered. */
const RELAX_ASKED = 6;
const RELAX_OFFERED = 3;

/** How many ideas there would be without each chip; nothing when it cannot be told. */
async function relaxedFrom(from: Reading): Promise<Found['relaxed']> {
  const options = from.chips.flatMap((chip, at) => {
    const search = ideasSearchOf(
      from.chips.filter((c) => c !== chip),
      from.sentence,
    );
    // With no chip left the sentence itself would be searched again, chip and all.
    return from.chips.length > 1 ? [{ at, search }] : [];
  });
  const asked = options.slice(0, RELAX_ASKED);
  if (asked.length === 0) return [];
  const res = await memberFetch('/ideas/search/counts', SearchCounts, {
    method: 'POST',
    body: { searches: asked.map((o) => o.search) },
  });
  if (!res.ok) return [];
  return asked
    .map((o, i) => ({ at: o.at, count: res.data.counts[i] ?? 0 }))
    .filter((o) => o.count > 0)
    .sort((a, b) => b.count - a.count)
    .slice(0, RELAX_OFFERED);
}

/**
 * SMC-10 "Describe it": a sentence becomes filters the person can take away, and only "Show results"
 * searches. The words travel in request bodies only (MVP-D-077), so unlike the box above they never
 * reach the address bar. It needs script; without it the page is the plain form alone.
 */
export function DescribeSearch({
  products,
  scoped = false,
}: {
  products: boolean;
  /** PT-06 (`mvx_search_v2`): the words behind a budget band, and looser searches when none match. */
  scoped?: boolean;
}) {
  const scripted = useSyncExternalStore(
    () => () => undefined,
    () => true,
    () => false,
  );
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<'reading' | 'searching' | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [reading, setReading] = useState<Reading | null>(null);
  const [found, setFound] = useState<Found | null>(null);
  const controls = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  /** The chip to move to once the next reading is drawn. */
  const focusAt = useRef<number | null>(null);
  /** Only the latest request may change the page. */
  const turn = useRef(0);

  // The chip that takes a removed one's place, the last one, or "Show results" when none is left.
  useEffect(() => {
    if (focusAt.current === null) return;
    const buttons = controls.current?.querySelectorAll<HTMLButtonElement>('[data-chip]');
    const chip = buttons?.[Math.min(focusAt.current, buttons.length - 1)];
    (chip ?? controls.current?.querySelector<HTMLButtonElement>('[data-show]'))?.focus();
    focusAt.current = null;
  }, [reading]);

  if (!scripted) return null;

  async function read(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const sentence = field.current?.value.trim() ?? '';
    const mine = ++turn.current;
    setBusy('reading');
    setProblem(null);
    setReading(null);
    setFound(null);
    const res = await memberFetch('/search/parse', SearchParseResult, {
      method: 'POST',
      body: { q: sentence, surface: 'ideas', ...(scoped ? { scope: 'ideas' } : {}) },
    });
    if (mine !== turn.current) return;
    setBusy(null);
    if (!res.ok) return setProblem(failure(res, C.failed));
    focusAt.current = 0;
    setReading({ sentence, result: res.data, chips: res.data.chips });
  }

  async function show(from: Reading, cursor: string | null) {
    const mine = ++turn.current;
    setBusy('searching');
    setProblem(null);
    if (!cursor) setFound(null);
    const res = await memberFetch('/ideas/search', IdeasSearchResult, {
      method: 'POST',
      body: { ...ideasSearchOf(from.chips, from.sentence), ...(cursor ? { cursor } : {}) },
    });
    if (mine !== turn.current) return;
    const relaxed =
      scoped && res.ok && !cursor && res.data.data.length === 0 ? await relaxedFrom(from) : [];
    if (mine !== turn.current) return;
    setBusy(null);
    if (!res.ok) return setProblem(failure(res, C.failedResults));
    setFound((before) => ({
      ideas: [...(cursor ? (before?.ideas ?? []) : []), ...res.data.data],
      next: res.data.next_cursor,
      relaxed,
    }));
  }

  /** One filter fewer, searched for at once: its count is already known. */
  function relax(from: Reading, at: number) {
    const next = { ...from, chips: from.chips.filter((_, i) => i !== at) };
    // The pressed offer goes away, so focus moves to the chips that are left.
    focusAt.current = at;
    setReading(next);
    void show(next, null);
  }

  /** What a chip rests on: the words of a budget band when the server said them (FR-7). */
  function fromOf(from: Reading, chip: ParsedChip): string {
    const said =
      chip.kind === 'budget'
        ? from.result.scope_chips?.find((c) => c.key === 'budget' && c.value === chip.slug)?.words
        : undefined;
    return said ? C.fromSaid(said) : FROM[chip.source];
  }

  function remove(from: Reading, at: number) {
    // Results for filters that are no longer shown would mislead, so they go with the chip.
    turn.current += 1;
    setBusy(null);
    setFound(null);
    focusAt.current = at;
    setReading({ ...from, chips: from.chips.filter((_, i) => i !== at) });
  }

  return (
    <div className={styles.describe}>
      <button
        type="button"
        className={buttonClass('secondary', 'md')}
        aria-expanded={open}
        aria-controls="describe-panel"
        onClick={() => setOpen((o) => !o)}
      >
        {C.toggle}
      </button>
      <div id="describe-panel" hidden={!open} className={styles.panel}>
        <form onSubmit={(e) => void read(e)} className={site.searchForm}>
          <label htmlFor="describe-q" className={styles.label}>
            {C.label}
          </label>
          <input
            ref={field}
            id="describe-q"
            type="text"
            required
            minLength={2}
            maxLength={100}
            autoComplete="off"
            enterKeyHint="search"
            aria-describedby="describe-hint"
            className={site.searchInput}
          />
          <button type="submit" className={buttonClass('primary', 'md')}>
            {C.submit}
          </button>
          <p id="describe-hint" className={`${site.muted} ${styles.hint}`}>
            {C.hint}
          </p>
        </form>
        {busy === 'reading' ? <Skeleton variant="pill" label={C.reading} /> : null}
        <div ref={controls} className={styles.answer}>
          {reading ? (
            <>
              <h2 className="t-title-3">{C.understood}</h2>
              {reading.chips.length > 0 ? (
                <ul className={site.chips}>
                  {reading.chips.map((c, i) => (
                    <li key={chipId(c)}>
                      <button
                        type="button"
                        data-chip={chipId(c)}
                        className={`${site.chip} ${styles.chip}`}
                        aria-label={C.remove(c.label)}
                        aria-describedby={`from-${chipId(c)}`}
                        onClick={() => remove(reading, i)}
                      >
                        <span>{c.label}</span>
                        <span id={`from-${chipId(c)}`} className={styles.from}>
                          {fromOf(reading, c)}
                        </span>
                        <Icon name="close" size={16} />
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className={site.muted}>{C.nothing}</p>
              )}
            </>
          ) : null}
          {/* Always in the page, so a screen reader hears what is written into it. */}
          <div role="status" className={styles.notes}>
            {reading
              ? LEFT_OUT.map(([reason, title]) => {
                  const words = reading.result.not_understood
                    .filter((n) => n.reason === reason)
                    .map((n) => n.text);
                  return words.length > 0 ? (
                    <p key={reason}>
                      {title}: {words.join(', ')}
                    </p>
                  ) : null;
                })
              : null}
            {reading?.chips.map((c) =>
              c.basis ? (
                <p key={chipId(c)}>
                  {C.amountBasis(c.basis.quotation_count, dayMonthYear(c.basis.as_of))}
                </p>
              ) : null,
            )}
            {reading?.result.reason ? <p>{C.simple}</p> : null}
          </div>
          {reading ? (
            <button
              type="button"
              data-show
              className={buttonClass('primary', 'md')}
              aria-busy={busy === 'searching'}
              onClick={() => void show(reading, null)}
            >
              {C.show}
            </button>
          ) : null}
          <div role="status" className={styles.notes}>
            {problem ? <p>{problem}</p> : null}
            {found ? (
              <p>
                {found.ideas.length > 0
                  ? C.count(found.ideas.length, found.next !== null)
                  : C.empty}
              </p>
            ) : null}
          </div>
        </div>
        {reading && busy === 'searching' && !found ? <Skeleton variant="image" /> : null}
        {reading && found && found.ideas.length > 0 ? (
          <section aria-label={C.results} className={styles.results}>
            <IdeasGrid ideas={found.ideas} />
            {found.next ? (
              <button
                type="button"
                className={buttonClass('secondary', 'md')}
                aria-busy={busy === 'searching'}
                onClick={() => void show(reading, found.next)}
              >
                {C.more}
              </button>
            ) : null}
          </section>
        ) : null}
        {reading && found && found.relaxed.length > 0 ? (
          <ul className={site.chips}>
            {found.relaxed.map(({ at, count }) => (
              <li key={at}>
                <button
                  type="button"
                  className={buttonClass('secondary', 'md')}
                  onClick={() => relax(reading, at)}
                >
                  {SEARCH_COPY.relax(reading.chips[at]!.label, count)}
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        {found && found.ideas.length === 0 && products ? (
          <Link href="/products/search" className={site.textLink} prefetch={false}>
            {C.products}
          </Link>
        ) : null}
      </div>
    </div>
  );
}

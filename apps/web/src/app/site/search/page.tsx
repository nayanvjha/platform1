import type { Metadata } from 'next';
import { ROOM_LABEL } from '@tatva/core';
import { buttonClass } from '@tatva/ui-web';
import Link from 'next/link';
import { BoardsSearch } from '@/components/site/BoardsSearch';
import { DescribeSearch } from '@/components/site/DescribeSearch';
import { PhotoSearch } from '@/components/site/PhotoSearch';
import { ScopeLinks } from '@/components/site/ScopeLinks';
import { SearchCards } from '@/components/site/SearchCards';
import scopeStyles from '@/components/site/search-scope.module.css';
import { SiteSearchBox } from '@/components/site/SiteSearchBox';
import { SiteSection } from '@/components/site/SiteSection';
import styles from '@/components/site/site.module.css';
import { BOARDS_FIELD, SEARCH_COPY as C } from '@/content/site/search';
import { scopeFrom, searchHref, type SiteScope } from '@/lib/search-scope';
import { signedIn } from '@/lib/signed-in';
import { requireEditorial } from '@/lib/site-editorial';
import { readAppFeatures } from '@/lib/site-features';
import { popularSearches, queryFrom, QUERY_MAX, siteSearch } from '@/lib/site-search';

export const dynamic = 'force-dynamic';

/** Never indexed; its result links may be followed (the proxy sends `noindex, follow`). */
export const metadata: Metadata = {
  title: { absolute: 'Search | Tatva' },
  robots: { index: false, follow: true },
};

/**
 * G-04 task 6 (05_WEBSITE 4.5): one box over designs, products and professionals. A plain GET
 * form, so it works without script. Empty state: "No results for {query}" and popular searches.
 */
export default async function SearchPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const f = await requireEditorial();
  const params = await searchParams;
  // PT-06: without the switch there is one scope and no row of them, as before.
  const scopes: SiteScope[] = f.searchV2
    ? [
        'all',
        ...(f.ideas ? (['ideas'] as const) : []),
        ...(f.searchPros ? (['professionals'] as const) : []),
        ...(f.boardCollab && (await signedIn(f)) ? (['boards'] as const) : []),
      ]
    : ['all'];
  const scope = scopeFrom(params.scope, scopes);
  if (scope === 'boards')
    return (
      <div className={styles.page}>
        <header className={styles.hero}>
          <h1 className={styles.headline}>{C.title}</h1>
          <ScopeLinks scope={scope} scopes={scopes} q="" field={BOARDS_FIELD} />
        </header>
        <BoardsSearch />
      </div>
    );
  const q = queryFrom(params.q);
  const [outcome, popular] = await Promise.all([
    siteSearch(q, f, scope),
    // The popular words are rooms and styles, which find no professional.
    scope === 'professionals' ? [] : popularSearches(f),
  ]);
  // PT-07: signed-in members only; the server still decides who may use it (FR-9).
  const byPhoto = f.photoSearch && scope !== 'professionals' && (await signedIn(f));
  const lookOn = byPhoto && (await readAppFeatures())?.flags.mvx_look_search?.state === 'on';
  const hits =
    outcome.kind === 'results' ? outcome.groups.reduce((n, g) => n + g.hits.length, 0) : 0;
  return (
    <div className={styles.page}>
      <header className={styles.hero}>
        <h1 className={styles.headline}>{C.title}</h1>
        <form action="/search" method="get" role="search" className={styles.searchForm}>
          <label htmlFor="site-q" className="visually-hidden">
            {C.label}
          </label>
          {f.searchSuggest ? (
            <SiteSearchBox
              // A new search is a new box: the address, not the old text, says what it holds.
              key={q}
              id="site-q"
              defaultValue={q}
              maxLength={QUERY_MAX}
              className={styles.searchInput}
              {...(f.searchV2 ? { scope: scope === 'all' ? 'ideas' : scope } : {})}
            />
          ) : (
            <input
              id="site-q"
              name="q"
              type="search"
              defaultValue={q}
              maxLength={QUERY_MAX}
              placeholder={C.placeholder}
              className={styles.searchInput}
              autoComplete="off"
            />
          )}
          {scope === 'all' ? null : <input type="hidden" name="scope" value={scope} />}
          <button type="submit" className={buttonClass('primary', 'md')}>
            {C.submit}
          </button>
        </form>
        {f.searchV2 ? <ScopeLinks scope={scope} scopes={scopes} q={q} field="site-q" /> : null}
      </header>
      {byPhoto ? (
        <PhotoSearch save={f.saveV2 === true} findPros={lookOn} roomNames={ROOM_LABEL} />
      ) : null}
      {f.describeSearch && scope !== 'professionals' ? (
        <DescribeSearch products={f.productSearch} {...(f.searchV2 ? { scoped: true } : {})} />
      ) : null}
      {outcome.kind === 'results' ? (
        <SiteSection
          page="search"
          section="results"
          className={styles.section}
          labelledBy="results-title"
        >
          <h2 id="results-title" className="visually-hidden">
            Results
          </h2>
          {outcome.failed ? <p role="status">{C.failed}</p> : null}
          {outcome.read ? (
            <p data-testid="search-read">
              {C.readAs([
                ...outcome.read.filters,
                ...(outcome.read.rest ? [outcome.read.rest] : []),
              ])}
              {outcome.read.notUsed.length > 0 ? (
                <span className={styles.muted}> {C.notUsedHere(outcome.read.notUsed)}</span>
              ) : null}
            </p>
          ) : null}
          {f.searchV2 && hits > 0 ? (
            <p role="status" className={styles.muted}>
              {C.shown(hits)}
            </p>
          ) : null}
          {hits === 0 && !outcome.failed ? (
            <div data-testid="search-empty">
              <p className="t-title-3">{C.empty(q)}</p>
              {outcome.relaxed.length > 0 ? (
                <ul className={scopeStyles.relax}>
                  {outcome.relaxed.map((r) => (
                    <li key={r.q}>
                      <Link
                        href={r.href ?? searchHref(scope, r.q)}
                        className={buttonClass('secondary', 'md')}
                        prefetch={false}
                      >
                        {C.relax(r.label, r.count)}
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : null}
          {outcome.groups
            .filter((g) => g.hits.length > 0)
            .map((g) => (
              <section
                key={g.kind}
                aria-labelledby={`g-${g.kind}`}
                className={styles.section}
                data-group={g.kind}
              >
                <h3 id={`g-${g.kind}`} className="t-title-2">
                  {C.groups[g.kind]}
                </h3>
                {g.kind === 'professionals' ? (
                  <ul className={styles.results}>
                    {g.hits.map((h) => (
                      <li key={h.id}>
                        <Link href={h.href} className={styles.textLink} prefetch={false}>
                          {h.title}
                        </Link>{' '}
                        <span className={styles.muted}>
                          {h.meta}
                          {h.sample ? ` · ${C.sample}` : ''}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <SearchCards hits={g.hits} />
                )}
                {g.seeAll ? (
                  <Link href={g.seeAll} className={styles.textLink} prefetch={false}>
                    {C.seeAll}
                  </Link>
                ) : null}
              </section>
            ))}
        </SiteSection>
      ) : null}
      {popular.length > 0 && (outcome.kind === 'empty_query' || hits === 0) ? (
        <section aria-labelledby="popular-title" className={styles.section}>
          <h2 id="popular-title" className="t-title-3">
            {C.suggestions}
          </h2>
          <ul className={styles.chips}>
            {popular.map((p) => (
              <li key={p}>
                <Link href={searchHref(scope, p)} className={styles.chip} prefetch={false}>
                  {p}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

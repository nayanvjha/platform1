import {
  CategoryList,
  DirectoryList,
  LocalityList,
  ProfessionalList,
  StyleList,
  type DirectoryCard,
} from '@tatva/contracts';
import type { Metadata } from 'next';
import Link from 'next/link';
import { SiteImage } from '@/components/images/SiteImage';
import { SIZES } from '@/components/images/site-image';
import { EmptyState } from '@/components/states/EmptyState';
import {
  activeFilterCount,
  BUDGET_OPTIONS,
  directoryParams,
  directoryQuery,
  directoryRequest,
  FILTER_WORDS,
  LANGUAGE_OPTIONS,
  priceLine,
  ratingLine,
  withoutQuery,
} from '@/lib/directory-filters';
import { publicPost, publicRead } from '@/lib/public-api';
import { profilePath } from '@/lib/seo';
import { SiteCta } from '@/components/site/SiteCta';
import site from '@/components/site/site.module.css';
import { PROFESSIONALS_COPY as P } from '@/content/site/professionals';
import { readAppFeatures, siteFeatures } from '@/lib/site-features';
import styles from './professionals.module.css';

export const metadata: Metadata = {
  title: 'Verified home professionals in Gurugram | Tatva',
  description: 'Home professionals in Gurugram whose documents Tatva has checked.',
};

export const dynamic = 'force-dynamic';

/**
 * G-03: the "Professionals" destination of the public navigation. A plain list of verified
 * professionals from the public `GET /professionals` (structured filters only, MVP-D-077), newest
 * page first, each a link to their profile. The "More" link carries only the API's opaque cursor.
 */
export default async function ProfessionalsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const raw = params.cursor;
  const cursor = typeof raw === 'string' && raw.length <= 1024 ? raw : null;
  // HZ-06: while `mvx_directory_v2` is on, the list reads the directory with the URL's filters.
  const app = await readAppFeatures();
  const v2 = app?.flags.mvx_directory_v2?.state === 'on';
  // The choices for the trade, area and style lists; a list that cannot be read is left out.
  const [trades, areas, styleList] = v2
    ? await Promise.all([
        publicRead('/taxonomy/categories?listed=true', CategoryList),
        publicRead('/locations', LocalityList),
        publicRead('/taxonomy/styles', StyleList),
      ])
    : [null, null, null];
  const filters = directoryParams(params);
  const q = new URLSearchParams({ limit: '24' });
  if (cursor) q.set('cursor', cursor);
  const [res, features] = await Promise.all([
    v2
      ? publicPost('/professionals/directory', directoryRequest(filters, 24), DirectoryList)
      : publicRead(`/professionals?${q.toString()}`, ProfessionalList),
    siteFeatures(),
  ]);
  if (res.kind === 'failed') throw new Error(`professionals list ${res.status}`);
  const list: (ProfessionalList['data'][number] & Partial<DirectoryCard>)[] =
    res.kind === 'ok' ? res.data.data : [];
  const next = res.kind === 'ok' ? res.data.next_cursor : null;
  const relax =
    v2 && res.kind === 'ok' ? ((res.data as DirectoryList).meta?.relax ?? []) : [];
  const dirMeta =
    v2 && res.kind === 'ok' && 'filter_lines' in (res.data.meta ?? {})
      ? (res.data as DirectoryList).meta
      : null;
  const nextHref = next
    ? v2
      ? `/professionals?${directoryQuery(filters, next)}`
      : `/professionals?cursor=${encodeURIComponent(next)}`
    : null;
  return (
    <>
      {features.editorial && !cursor ? (
        // G-04 task 4 (05_WEBSITE 4.11): the landing block for professionals, above the list.
        <section className={site.section} aria-labelledby="for-pros" data-testid="pros-landing">
          <h2 id="for-pros" className="t-title-1">
            {P.forPros}
          </h2>
          <p className={site.muted}>{P.forProsBody}</p>
          <ul className={site.choices}>
            {P.tools
              .filter((t) => !t.needsPlan || features.plan)
              .map((t) => (
                <li key={t.title} className={site.step}>
                  <h3 className="t-title-3">{t.title}</h3>
                  <p className={site.muted}>{t.body}</p>
                </li>
              ))}
          </ul>
          <h3 className="t-title-3">{P.verifiedTitle}</h3>
          <p className={site.muted}>{P.verifiedBody}</p>
          {features.signIn ? (
            <SiteCta
              page="professionals"
              cta="create_pro_profile"
              href="/welcome"
              className={site.textLink}
            >
              {P.create}
            </SiteCta>
          ) : null}
        </section>
      ) : null}
      <section className={styles.page} aria-labelledby="pros-title">
        <h1 id="pros-title" className="t-title-1">
          Verified professionals in Gurugram
        </h1>
        <p className={styles.lede}>
          Each one has passed Tatva&apos;s document checks. Open a profile to see their work.
        </p>
        {v2 ? (
          <form
            method="get"
            action="/professionals"
            className={styles.filters}
            aria-label="Filters"
          >
            {trades?.kind === 'ok' ? (
              <label className={styles.filter}>
                <span>Trade</span>
                <select name="trade" defaultValue={filters.trade ?? ''}>
                  <option value="">Any trade</option>
                  {trades.data.data.map((c) => (
                    <option key={c.id} value={c.slug}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            {areas?.kind === 'ok' ? (
              <label className={styles.filter}>
                <span>Area</span>
                <select name="area" defaultValue={filters.area ?? ''}>
                  <option value="">Any area</option>
                  {areas.data.data.map((l) => (
                    <option key={l.id} value={l.slug}>
                      {l.name}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            {styleList?.kind === 'ok' && styleList.data.data.length > 0 ? (
              <fieldset className={styles.filter}>
                <legend>Style (up to 3)</legend>
                <div className={styles.checks}>
                  {styleList.data.data.map((s) => (
                    <label key={s.id}>
                      <input
                        type="checkbox"
                        name="style"
                        value={s.id}
                        defaultChecked={filters.styles.includes(s.id)}
                      />{' '}
                      {s.name}
                    </label>
                  ))}
                </div>
              </fieldset>
            ) : null}
            {dirMeta?.rating_filter || filters.rating ? (
              <label className={styles.filter}>
                <span>Rating</span>
                <select name="rating" defaultValue={filters.rating ? String(filters.rating) : ''}>
                  <option value="">Any rating</option>
                  <option value="3">Rated 3 or more</option>
                  <option value="4">Rated 4 or more</option>
                  <option value="4.5">Rated 4.5 or more</option>
                </select>
                <span>
                  <input
                    type="checkbox"
                    name="new"
                    value="1"
                    defaultChecked={filters.includeNew}
                  />{' '}
                  Include new professionals
                </span>
              </label>
            ) : null}
            <label className={styles.filter}>
              <span>Budget</span>
              <select name="budget" defaultValue={filters.budget ?? ''}>
                <option value="">Any budget</option>
                {BUDGET_OPTIONS.map(([code, label]) => (
                  <option key={code} value={code}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <fieldset className={styles.filter}>
              <legend>Language</legend>
              <div className={styles.checks}>
                {LANGUAGE_OPTIONS.map(([code, label]) => (
                  <label key={code}>
                    <input
                      type="checkbox"
                      name="lang"
                      value={code}
                      defaultChecked={filters.languages.includes(code)}
                    />{' '}
                    {label}
                  </label>
                ))}
              </div>
            </fieldset>
            <label className={styles.filter}>
              <span>Replies</span>
              <select name="replies" defaultValue={filters.replies ? String(filters.replies) : ''}>
                <option value="">Any reply time</option>
                <option value="24">Usually within 24 hours</option>
                <option value="48">Usually within 48 hours</option>
              </select>
            </label>
            <label className={styles.filter}>
              <span>Your pincode</span>
              <input
                name="pincode"
                inputMode="numeric"
                pattern="[1-9][0-9]{5}"
                maxLength={6}
                placeholder="560034"
                defaultValue={filters.pincode ?? ''}
              />
            </label>
            <div className={styles.filterActions}>
              <button type="submit" className={styles.apply}>
                Show professionals
              </button>
              {activeFilterCount(filters) > 0 ? (
                <Link href="/professionals" className={styles.more}>
                  Clear filters
                </Link>
              ) : null}
            </div>
          </form>
        ) : null}
        {dirMeta ? (
          <details className={styles.ordering}>
            <summary>
              {dirMeta.result_count} {dirMeta.result_count === 1 ? 'professional' : 'professionals'}
              . How results are ordered
            </summary>
            {[...dirMeta.ordering_explained.split('\n'), ...dirMeta.filter_lines].map((line) => (
              <p key={line}>{line}</p>
            ))}
          </details>
        ) : null}
        {list.length === 0 ? (
          v2 && activeFilterCount(filters) > 0 ? (
            <EmptyState icon="people" title="No professionals match these filters">
              Remove a filter to see more professionals.
              {relax.map((x) => (
                <Link
                  key={x.filter}
                  className={styles.more}
                  href={`/professionals?${withoutQuery(filters, x.filter)}`}
                >
                  Remove {FILTER_WORDS[x.filter]} to see {x.count} more
                </Link>
              ))}
            </EmptyState>
          ) : (
            <EmptyState icon="people" title="No professionals listed yet">
              Profiles appear here once a professional has passed Tatva&apos;s checks.
            </EmptyState>
          )
        ) : (
          <ul className={styles.grid} data-testid="professionals-list">
            {list.map((p, i) => (
              <li key={p.id}>
                <Link href={profilePath(p.slug)} className={styles.card}>
                  {p.cover ? (
                    <SiteImage
                      fileId={p.cover.file_id}
                      alt={p.cover.alt}
                      ratio="landscape"
                      sizes={SIZES.third}
                      priority={i === 0 && !cursor}
                    />
                  ) : (
                    <span className={styles.noCover} aria-hidden="true" />
                  )}
                  <span className="t-title-3">{p.display_name}</span>
                  <span className={styles.meta}>
                    {p.primary_category.name}
                    {p.localities[0] ? ` · ${p.localities[0].name}` : ''}
                    {p.is_sample ? ' · Sample' : ''}
                  </span>
                  {ratingLine(p) ? <span className={styles.meta}>{ratingLine(p)}</span> : null}
                  {p.price_from_paise !== undefined &&
                  priceLine({
                    price_from_paise: p.price_from_paise,
                    price_basis: p.price_basis ?? null,
                  }) ? (
                    <span className={styles.meta}>
                      {priceLine({
                        price_from_paise: p.price_from_paise,
                        price_basis: p.price_basis ?? null,
                      })}
                    </span>
                  ) : null}
                  {p.badges?.map((b) => (
                    <span key={b} className={styles.meta}>
                      {b}
                    </span>
                  ))}
                  {p.why?.length ? (
                    <span className={styles.why}>Why you see this: {p.why.join(', ')}</span>
                  ) : null}
                </Link>
              </li>
            ))}
          </ul>
        )}
        {nextHref ? (
          <Link className={styles.more} href={nextHref}>
            More professionals
          </Link>
        ) : null}
      </section>
    </>
  );
}

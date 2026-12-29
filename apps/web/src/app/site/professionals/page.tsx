import {
  CategoryList,
  DirectoryList,
  LocalityList,
  ProfessionalList,
  StyleList,
  MEMBER_SESSION_COOKIE,
  ProjectContext,
  type DirectoryCard as DirectoryResult,
} from '@tatva/contracts';
import { cityName, citySlug, nobodyInCityLine } from '@tatva/core';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { ApplyFilters } from '@/components/directory/ApplyFilters';
import { DirectoryCards } from '@/components/directory/DirectoryCards';
import { MemberDirectory } from '@/components/directory/MemberDirectory';
import { PageProjectChip } from '@/components/member/ProjectContextChip';
import { ProjectContextProvider } from '@/lib/project-context';
import { applyFilters, forgetPincode } from './actions';
import { loadCardBadges } from '@/lib/public-pages';
import type { Metadata } from 'next';
import Link from 'next/link';
import { EmptyState } from '@/components/states/EmptyState';
import {
  activeFilterCount,
  BUDGET_OPTIONS,
  clearedQuery,
  directoryParams,
  directoryQuery,
  directoryRequest,
  FILTER_WORDS,
  LANGUAGE_OPTIONS,
  PINCODE_COOKIE,
  withoutQuery,
} from '@/lib/directory-filters';
import { publicRead } from '@/lib/public-api';
import { visitorPost, visitorRead } from '@/lib/signed-in';
import { Icon } from '@tatva/icons/web';
import { SiteCta } from '@/components/site/SiteCta';
import site from '@/components/site/site.module.css';
import { PROFESSIONALS_COPY as P } from '@/content/site/professionals';
import { readAppFeatures, siteFeatures } from '@/lib/site-features';
import styles from './professionals.module.css';

export const metadata: Metadata = {
  title: { absolute: 'Verified home professionals in Gurugram | Tatva' },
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
  const jar = await cookies();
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
  const features = await siteFeatures();
  // A signed-in member's list is read in their browser with their session.
  const member = v2 && features.memberShell && !!jar.get(MEMBER_SESSION_COOKIE);
  const asked = directoryParams(params, jar.get(PINCODE_COOKIE)?.value);
  // INT-01: the member's own project, and only while the project context is on.
  const projectOn = member && features.projectContext === true;
  const filters = {
    ...asked,
    project: projectOn ? asked.project : null,
    city: v2 ? asked.city : null,
  };
  if (filters.project && !filters.city && !filters.anyCity)
    filters.city = await projectCity(filters.project);
  // An old link with a pincode is sent on without it.
  if (params.pincode !== undefined) redirect(`/professionals?${directoryQuery(filters, cursor)}`);
  const q = new URLSearchParams({ limit: '24' });
  if (cursor) q.set('cursor', cursor);
  const res = v2
    ? await visitorPost('/professionals/directory', directoryRequest(filters, 24), DirectoryList)
    : await visitorRead(`/professionals?${q.toString()}`, ProfessionalList);
  if (res.kind === 'failed') throw new Error(`professionals list ${res.status}`);
  const list: (ProfessionalList['data'][number] & Partial<DirectoryResult>)[] =
    res.kind === 'ok' ? res.data.data : [];
  const next = res.kind === 'ok' ? res.data.next_cursor : null;
  const dirMeta =
    v2 && res.kind === 'ok' && 'filter_lines' in (res.data.meta ?? {})
      ? (res.data as DirectoryList).meta
      : null;
  // What each filter hides (HZ-06 FR-7), above the list and when nothing matches.
  const relax = (dirMeta?.relax ?? []).map((x) => {
    const words = `Remove ${FILTER_WORDS[x.filter]} to see ${x.count - dirMeta!.result_count} more`;
    return x.filter === 'pincode' ? (
      <form key={x.filter} action={forgetPincode.bind(null, directoryQuery(filters, null))}>
        <button type="submit" className={styles.more}>
          {words}
        </button>
      </form>
    ) : (
      <Link
        key={x.filter}
        className={styles.more}
        href={`/professionals?${withoutQuery(filters, x.filter)}`}
      >
        {words}
      </Link>
    );
  });
  const nextHref = next
    ? v2
      ? `/professionals?${directoryQuery(filters, next)}`
      : `/professionals?cursor=${encodeURIComponent(next)}`
    : null;
  const samples = list.some((p) => p.is_sample);
  const badges = await loadCardBadges(list.map((p) => p.id));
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
          {samples ? 'Professionals' : 'Verified professionals'} in{' '}
          {filters.city ? cityName(filters.city) : 'Gurugram'}
        </h1>
        <p className={styles.lede}>
          {samples
            ? 'Profiles marked Sample are examples and do not reply. Everyone else has passed Tatva’s document checks.'
            : 'Each one has passed Tatva’s document checks. Open a profile to see their work.'}
        </p>
        {projectOn || filters.city ? (
          <div className={styles.project}>
            {projectOn ? (
              // Another project has another city.
              <ProjectContextProvider drop={['city', 'cursor']}>
                <PageProjectChip />
              </ProjectContextProvider>
            ) : null}
            {filters.city ? (
              <Link
                className={styles.cityChip}
                href={`/professionals?${withoutQuery(filters, 'city')}`}
                aria-label={`Remove filter: ${cityName(filters.city)}`}
                data-testid="city-chip"
              >
                {cityName(filters.city)}
                <Icon name="close" size={16} />
              </Link>
            ) : null}
          </div>
        ) : null}
        {v2 ? (
          <form action={applyFilters} className={styles.filters} aria-label="Filters">
            {filters.project ? (
              <input type="hidden" name="project" value={filters.project} />
            ) : null}
            {filters.city || filters.anyCity ? (
              <input type="hidden" name="city" value={filters.city ?? 'any'} />
            ) : null}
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
                  <input type="checkbox" name="new" value="1" defaultChecked={filters.includeNew} />{' '}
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
              <span>Your pincode (not put in the page address)</span>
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
              {/* New filters, or a pincode added or removed: the count starts again from what the
                  page shows. An empty list already says so below, so the button keeps its words. */}
              <ApplyFilters
                applied={`${directoryQuery(filters, null)}#${filters.pincode ?? ''}`}
                initial={dirMeta?.result_count || null}
              />
              {activeFilterCount(filters) > 0 ? (
                <button
                  type="submit"
                  formAction={forgetPincode.bind(null, clearedQuery(filters))}
                  formNoValidate
                  className={styles.more}
                >
                  Clear filters
                </button>
              ) : null}
            </div>
          </form>
        ) : null}
        {dirMeta && nobodyInCityLine(dirMeta.filter_lines) ? (
          <p>{nobodyInCityLine(dirMeta.filter_lines)}</p>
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
        {member ? (
          <MemberDirectory
            request={directoryRequest({ ...filters, cursor: null }, 24)}
            savedOn={app?.flags.mvx_saved_searches?.state === 'on'}
            shortlistOn={app?.flags.mvx_shortlist?.state === 'on'}
          />
        ) : list.length === 0 ? (
          v2 && activeFilterCount(filters) > 0 ? (
            <EmptyState icon="people" title="No professionals match these filters">
              Remove a filter to see more professionals.
              {relax}
            </EmptyState>
          ) : (
            <EmptyState icon="people" title="No professionals listed yet">
              Profiles appear here once a professional has passed Tatva&apos;s checks.
            </EmptyState>
          )
        ) : (
          <>
            {relax.length > 0 ? <div className={styles.relax}>{relax}</div> : null}
            <DirectoryCards list={list} badges={badges} firstPage={!cursor} />
          </>
        )}
        {!member && nextHref ? (
          <Link className={styles.more} href={nextHref}>
            More professionals
          </Link>
        ) : null}
      </section>
    </>
  );
}

/**
 * INT-01 FR-6: the city of the member's project, as the directory's filter. Null when the project
 * holds none or cannot be read: the list then starts as it always did.
 */
async function projectCity(projectId: string): Promise<string | null> {
  const read = await visitorRead(
    `/home-projects/${encodeURIComponent(projectId)}/context?for=self`,
    ProjectContext,
  );
  const city = read.kind === 'ok' ? read.data.place?.city : undefined;
  return city ? citySlug(city) : null;
}

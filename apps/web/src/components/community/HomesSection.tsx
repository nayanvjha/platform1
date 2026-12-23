import type { CityList, HomesPage, StyleList } from '@tatva/contracts';
import { ROOM_LABEL } from '@tatva/core';
import { buttonClass, EmptyState } from '@tatva/ui-web';
import { SelectField } from '@tatva/ui-web/ui/Field';
import Link from 'next/link';
import { cityWords, homesHref, type HomesFilters } from '@/lib/community-homes';
import styles from './community.module.css';
import { HomeStoryCard } from './HomeStoryCard';
import { HOMES } from './homes-copy';

/**
 * PT-09 FR-2 Homes on the web, drawn on the server: a plain form for city, room and style that
 * works without script, the stories newest first, and one link to the next page. `page` is null
 * when the homes could not be read.
 */
export function HomesSection({
  page,
  filters,
  cities,
  looks,
}: {
  page: HomesPage | null;
  filters: HomesFilters;
  cities: CityList['data'];
  looks: StyleList['data'];
}) {
  const { cursor, ...chosen } = filters;
  const filtered = Object.keys(chosen).length > 0;
  const cityList = [
    ...cities.map((c) => ({ slug: c.slug, name: c.name })),
    ...(chosen.city && !cities.some((c) => c.slug === chosen.city)
      ? [{ slug: chosen.city, name: cityWords(chosen.city) }]
      : []),
  ];
  return (
    <section id="homes" className={styles.section} aria-labelledby="c-homes">
      <h2 id="c-homes" className="t-title-2">
        {HOMES.homesTitle}
      </h2>
      <form
        // A new choice draws the form again with it, as a plain GET would.
        key={homesHref(chosen)}
        method="get"
        action="/community"
        className={styles.filters}
        aria-label={HOMES.filters}
      >
        {cityList.length > 1 || chosen.city ? (
          <SelectField label={HOMES.city} name="city" defaultValue={chosen.city ?? ''}>
            <option value="">{HOMES.allCities}</option>
            {cityList.map((c) => (
              <option key={c.slug} value={c.slug}>
                {c.name}
              </option>
            ))}
          </SelectField>
        ) : null}
        <SelectField label={HOMES.room} name="room" defaultValue={chosen.room ?? ''}>
          <option value="">{HOMES.allRooms}</option>
          {Object.entries(ROOM_LABEL).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </SelectField>
        {looks.length > 0 ? (
          <SelectField label={HOMES.style} name="style" defaultValue={chosen.style ?? ''}>
            <option value="">{HOMES.allStyles}</option>
            {looks.map((s) => (
              <option key={s.slug} value={s.slug}>
                {s.name}
              </option>
            ))}
          </SelectField>
        ) : null}
        <button type="submit" className={buttonClass('secondary', 'lg')}>
          {HOMES.apply}
        </button>
      </form>
      {page === null ? (
        <div role="alert" className={styles.section}>
          <h3 className="t-title-3">{HOMES.failedTitle}</h3>
          <p className={styles.muted}>{HOMES.failedBody}</p>
          <div className={styles.actions}>
            <a href={homesHref(filters)} className={buttonClass('secondary')}>
              {HOMES.retry}
            </a>
          </div>
        </div>
      ) : page.data.length === 0 ? (
        <EmptyState
          icon="gallery"
          title={filtered ? HOMES.noMatchTitle : HOMES.emptyTitle}
          action={
            filtered ? (
              <Link href="/community" className={buttonClass('secondary')}>
                {HOMES.clear}
              </Link>
            ) : undefined
          }
        >
          {filtered ? HOMES.noMatchBody : HOMES.emptyBody}
        </EmptyState>
      ) : (
        <>
          <ul className={styles.grid}>
            {page.data.map((s) => (
              <li key={s.project_id}>
                <HomeStoryCard story={s} />
              </li>
            ))}
          </ul>
          {page.next_cursor || cursor ? (
            <div className={styles.actions}>
              {page.next_cursor ? (
                <Link
                  href={homesHref({ ...chosen, cursor: page.next_cursor })}
                  className={buttonClass('secondary')}
                >
                  {HOMES.next}
                </Link>
              ) : null}
              {cursor ? (
                <Link href={homesHref(chosen)} className={styles.link}>
                  {HOMES.first}
                </Link>
              ) : null}
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}

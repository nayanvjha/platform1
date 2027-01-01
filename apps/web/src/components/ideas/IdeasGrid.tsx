import {
  INSPIRATION_LABEL,
  UUID_PATTERN,
  type CityItem,
  type Idea,
  type InspirationBudgetBand,
  type InspirationHomeType,
  type InspirationRoomSize,
  type PublishedConceptList,
  type TatvaAiConceptList,
} from '@tatva/contracts';
import Link from 'next/link';
import styles from './ideas.module.css';

/** EC-I-10 words, shared with the app's meaning (no prices, no product names). PROPOSED. */
export const WEB_IDEAS_COPY = {
  title: 'Ideas',
  lede: 'Real rooms by verified professionals. Save the ones you like.',
  sample: 'Sample',
  by: (name: string) => `By ${name}`,
  more: 'More ideas',
  empty: 'No ideas match these filters yet.',
  clear: 'Clear filters',
  failed: "We couldn't load ideas. Try again in a moment.",
  filters: 'Filter by home, budget and size',
  city: 'City',
  filtersCity: 'Filter by city, home, budget and size',
  retry: 'Try again',
  /** PT-02 FR-1: a member's own order changed (or they signed out) since this page was reached. */
  orderChanged: 'Your ideas have a new order now.',
  fromStart: 'Start from the first ideas',
  filtersHelp: 'Only projects the professional tagged are shown.',
  related: 'Related ideas',
  back: 'All ideas',
  professional: 'See the professional',
  /** PT-03 (FR-4): the detail page's room and style chips, and the maker's areas. */
  chips: 'Room and style',
  worksIn: 'Works in',
  /** PT-02 FR-6 (D-SMC-16): the filter that shows Tatva AI concepts, as on the phone. PROPOSED. */
  concepts: 'Made with Tatva AI',
  conceptsGroup: 'Kind of picture',
  conceptsNote:
    'Ideas drawn by Tatva AI and checked by our team. They are not finished homes or the work of a professional.',
  conceptsEmpty:
    'Nothing made with Tatva AI here yet. New ones show here once our team has checked them.',
  conceptsBack: 'Back to all ideas',
  conceptsAll: 'All made with Tatva AI',
  /** PT-08 (FR-5): concepts members published. PROPOSED. */
  conceptsMembers: 'Published by members',
  conceptsMembersMore: 'More published by members',
  conceptsMembersEmpty: 'Nothing published by members here now.',
  conceptsRelated: 'More made with Tatva AI',
  conceptNote:
    'Drawn by Tatva AI and checked by our team. It is not a finished home or the work of a professional.',
  /** PT-03 (FR-3): the maker and, when known, the project's area. */
  byAt: (name: string, place: string | null | undefined) =>
    place ? `By ${name}, ${place}` : `By ${name}`,
  /** PT-03 (FR-5): fewer than 4 ideas share the room. */
  relatedRelaxed:
    'Only a few ideas share this room so far. We also looked at the same style, trade and area.',
} as const;

export interface WebBands {
  home_type?: InspirationHomeType;
  budget?: InspirationBudgetBand;
  room_size?: InspirationRoomSize;
  /** SMC-07: one city slug, only ever one the server listed. */
  city?: string;
}

/**
 * The query string for the web feed: tag filters and a cursor only (no free text). `yours` marks a
 * cursor of the member's own order (PT-02 FR-1), which only that feed can continue. `project` is the
 * home project the member came from, so a save there proposes its board (PT-04 FR-1).
 */
export function ideasHref(
  bands: WebBands,
  cursor?: string | null,
  yours = false,
  project: string | null = null,
): string {
  const p = new URLSearchParams();
  if (bands.home_type) p.set('home_type', bands.home_type);
  if (bands.budget) p.set('budget', bands.budget);
  if (bands.room_size) p.set('room_size', bands.room_size);
  if (bands.city) p.set('city', bands.city);
  if (cursor && yours) p.set('order', 'yours');
  if (cursor) p.set('cursor', cursor);
  if (project) p.set('project', project);
  const q = p.toString();
  return q ? `/ideas?${q}` : '/ideas';
}

/** One idea's page, opened for a project when there is one. */
export const ideaHref = (id: string, project: string | null = null) =>
  `/ideas/${encodeURIComponent(id)}${project ? `?project=${encodeURIComponent(project)}` : ''}`;

/** The `?project=` of a page's address, or null when it is not an id. */
export const projectAsked = (v: string | string[] | undefined): string | null =>
  typeof v === 'string' && UUID_PATTERN.test(v) ? v : null;

/** Kept to itself: the tag filters mean "tagged by a professional", which no concept is. */
export function conceptsHref(cursor?: string | null, from?: 'members'): string {
  return `/ideas?made_with=tatva-ai${from ? `&from=${from}` : ''}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`;
}

/** One concept's page. */
export const conceptHref = (id: string) => `/ideas/tatva-ai/${encodeURIComponent(id)}`;

/** The filter itself: a plain link, picked again to go back to the feed. */
export function ConceptsLink({ on }: { on: boolean }) {
  return (
    <nav aria-label={WEB_IDEAS_COPY.conceptsGroup} className={styles.group}>
      <Link
        href={on ? '/ideas' : conceptsHref()}
        className={on ? `${styles.option} ${styles.optionOn}` : styles.option}
        aria-current={on ? 'true' : undefined}
      >
        {WEB_IDEAS_COPY.concepts}
      </Link>
    </nav>
  );
}

/** Each picture says what it is, names no maker and opens on its own page. */
export function ConceptsGrid({ concepts }: { concepts: TatvaAiConceptList['data'] }) {
  return (
    <ul className={styles.grid}>
      {concepts.map((d) => (
        <li key={d.id} className={styles.card}>
          <Link href={conceptHref(d.id)} className={styles.cardLink}>
            {/* eslint-disable-next-line @next/next/no-img-element -- immutable public image route */}
            <img
              src={d.image.w400 ?? d.image.display}
              alt={d.image.alt}
              width={d.image.width ?? undefined}
              height={d.image.height ?? undefined}
              loading="lazy"
              className={styles.image}
            />
            <span className={styles.meta}>
              <span className={`${styles.source} ${styles.sample}`}>
                <span>{WEB_IDEAS_COPY.concepts}</span>
                {d.is_seed ? <span>{WEB_IDEAS_COPY.sample}</span> : null}
              </span>
              <span className={styles.name}>{d.title}</span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** PT-08 FR-5: the same card for a concept a member published; it opens the page they published. */
export function MemberConceptsGrid({ concepts }: { concepts: PublishedConceptList['data'] }) {
  return (
    <ul className={styles.grid}>
      {concepts.map((c) => (
        <li key={c.id} className={styles.card}>
          <Link href={`/p/${c.id}`} className={styles.cardLink}>
            {/* eslint-disable-next-line @next/next/no-img-element -- short-lived address, read per request */}
            <img
              src={c.image.url}
              alt={c.title}
              width={c.image.width ?? undefined}
              height={c.image.height ?? undefined}
              loading="lazy"
              className={styles.image}
            />
            <span className={styles.meta}>
              <span className={`${styles.source} ${styles.sample}`}>
                <span>{c.label}</span>
              </span>
              <span className={styles.name}>{c.title}</span>
              <span>{WEB_IDEAS_COPY.by(c.display_name)}</span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export function IdeaCard({ idea, project = null }: { idea: Idea; project?: string | null }) {
  return (
    <li className={styles.card}>
      <Link href={ideaHref(idea.id, project)} className={styles.cardLink}>
        {/* eslint-disable-next-line @next/next/no-img-element -- immutable public image route */}
        <img
          src={idea.image.w400 ?? idea.image.display}
          alt={idea.image.alt}
          width={idea.image.width ?? undefined}
          height={idea.image.height ?? undefined}
          loading="lazy"
          className={styles.image}
        />
        {/* As on the phone: where it came from, the room's name, then who made it. */}
        <span className={styles.meta}>
          {idea.source || idea.is_sample ? (
            <span className={`${styles.source} ${styles.sample}`}>
              {/* PT-03: where the picture came from, while the server sends it. */}
              {idea.source ? <span data-testid="idea-source">{idea.source.label}</span> : null}
              {idea.is_sample ? <span>{WEB_IDEAS_COPY.sample}</span> : null}
            </span>
          ) : null}
          <span className={styles.name}>{idea.project_title}</span>
        </span>
      </Link>
      {/* PT-03 FR-3: the maker's name opens their profile; the rest of the card opens the idea. */}
      <p className={`${styles.meta} ${styles.byline}`}>
        <span>
          <Link
            href={`/professionals/${idea.professional.slug}`}
            prefetch={false}
            className={styles.makerLink}
          >
            {WEB_IDEAS_COPY.by(idea.professional.display_name)}
          </Link>
          {idea.place ? `, ${idea.place}` : ''}
        </span>
      </p>
    </li>
  );
}

export function IdeasGrid({
  ideas,
  project = null,
}: {
  ideas: readonly Idea[];
  project?: string | null;
}) {
  return (
    <ul className={styles.grid}>
      {ideas.map((i) => (
        <IdeaCard key={i.id} idea={i} project={project} />
      ))}
    </ul>
  );
}

/**
 * The three tag filters, and the city when there are two or more (SMC-07), as plain links (works
 * without script); one choice per group.
 */
export function BandLinks({
  bands,
  cities = [],
  project = null,
}: {
  bands: WebBands;
  cities?: readonly CityItem[];
  project?: string | null;
}) {
  const groups: readonly (readonly [keyof WebBands, string, Record<string, string>])[] = [
    ...(cities.length > 1
      ? [
          [
            'city',
            WEB_IDEAS_COPY.city,
            Object.fromEntries(cities.map((c) => [c.slug, c.name])),
          ] as const,
        ]
      : []),
    ['home_type', 'Home type', INSPIRATION_LABEL.home_type],
    ['budget', 'Budget', INSPIRATION_LABEL.budget],
    ['room_size', 'Room size', INSPIRATION_LABEL.room_size],
  ];
  return (
    <nav
      aria-label={cities.length > 1 ? WEB_IDEAS_COPY.filtersCity : WEB_IDEAS_COPY.filters}
      className={styles.filters}
    >
      <p className={`t-small ${styles.filtersHelp}`}>{WEB_IDEAS_COPY.filtersHelp}</p>
      {groups.map(([key, label, values]) => (
        <div key={key} className={styles.group} role="group" aria-label={label}>
          <span className={styles.groupLabel}>{label}</span>
          {Object.entries(values).map(([value, text]) => {
            const on = bands[key] === value;
            return (
              <Link
                key={value}
                href={ideasHref({ ...bands, [key]: on ? undefined : value }, null, false, project)}
                className={on ? `${styles.option} ${styles.optionOn}` : styles.option}
                aria-current={on ? 'true' : undefined}
              >
                {text}
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );
}

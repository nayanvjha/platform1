import {
  AI_PICTURE_LEVEL,
  OUTPUT_LEVEL_LABELS,
  type PublicItem,
  type PublicPublication,
} from '@tatva/contracts';
import { FollowBoard } from '../community/Follow';
import { ReportHere } from '../community/ReportHere';
import { PUBLICATION_COPY as C } from './publication-copy';
import styles from './publication.module.css';

const HEX = /^#[0-9a-fA-F]{6}$/;

function publishedDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  });
}

type Picture = Extract<PublicItem, { kind: 'picture' }>;

function Item({ item }: { item: Exclude<PublicItem, Picture> }) {
  if (item.kind === 'swatch') {
    // The member's own chosen colour, shown as it was published; anything else is not painted.
    const hex = HEX.test(item.hex) ? item.hex : null;
    return (
      <li className={styles.item} data-kind="swatch">
        <span
          className={styles.swatch}
          style={hex ? { backgroundColor: hex } : undefined}
          aria-hidden="true"
        />
        <span className={styles.kind}>{C.colour}</span>
        <span className={styles.text}>
          {item.name}
          {hex ? <span className={styles.hex}> {hex.toUpperCase()}</span> : null}
        </span>
      </li>
    );
  }
  return (
    <li className={styles.item} data-kind={item.kind}>
      <span className={styles.kind}>{item.kind === 'note' ? C.note : C.label}</span>
      <span className={styles.text}>{item.text}</span>
    </li>
  );
}

/** FR-5: the concept with its label always beside it, and what it is not. */
function Concept({ item, title }: { item: Picture; title: string }) {
  return (
    <figure className={styles.figure}>
      {/* eslint-disable-next-line @next/next/no-img-element -- short-lived address, read per request */}
      <img
        src={item.url}
        alt={title}
        width={item.width ?? undefined}
        height={item.height ?? undefined}
        className={styles.picture}
      />
      <figcaption className={styles.caption}>
        <strong data-testid="publication-label">{item.label}</strong>
        <span>{OUTPUT_LEVEL_LABELS[AI_PICTURE_LEVEL.output_level]}</span>
        <span>{C.concept_note}</span>
      </figcaption>
    </figure>
  );
}

/**
 * PT-08: the public page of a published board or Tatva AI concept. Only what the member ticked, their chosen display
 * name and the date; never a phone number, email, address or account id (the API never sends one).
 */
export function PublicationView({
  data,
  canFollow = false,
}: {
  data: PublicPublication;
  /** PT-09 FR-4: following is switched on. */
  canFollow?: boolean;
}) {
  const pictures = data.items.filter((i): i is Picture => i.kind === 'picture');
  const items = data.items.filter((i): i is Exclude<PublicItem, Picture> => i.kind !== 'picture');
  return (
    <article className={styles.page} data-testid="publication-view">
      <header className={styles.head}>
        <h1 className={styles.title}>{data.title}</h1>
        <p className={styles.byline}>
          {C.published_by(data.display_name)}
          <span aria-hidden="true"> · </span>
          {C.published_on(publishedDate(data.published_at))}
        </p>
        <p className={styles.note} role="note">
          {C.not_indexed}
        </p>
        {canFollow && data.kind === 'board' ? (
          <FollowBoard id={data.id} title={data.title} />
        ) : null}
      </header>
      {pictures.map((item) => (
        <Concept key={item.url} item={item} title={data.title} />
      ))}
      {items.length > 0 ? (
        <section aria-labelledby="publication-items">
          <h2 id="publication-items" className={styles.h2}>
            {C.items_heading}
            <span className={styles.count}> ({C.item_count(items.length)})</span>
          </h2>
          <ul className={styles.items}>
            {items.map((item, i) => (
              <Item key={i} item={item} />
            ))}
          </ul>
        </section>
      ) : null}
      {/* PT-10 FR-1: a signed-out reader is asked to sign in first. */}
      <ReportHere target={{ type: 'publication', id: data.id }} />
      <p className={styles.footer}>
        {pictures.length > 0 ? (
          <a className={styles.link} href="/ideas?made_with=tatva-ai">
            {C.concepts_all}
          </a>
        ) : null}
        <a className={styles.link} href="/">
          {C.make_own}
        </a>
      </p>
    </article>
  );
}

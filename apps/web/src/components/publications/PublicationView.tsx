import type { PublicItem, PublicPublication } from '@tatva/contracts';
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

function Item({ item }: { item: PublicItem }) {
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

/**
 * PT-08: the public page of a published board. Only what the member ticked, their chosen display
 * name and the date; never a phone number, email, address or account id (the API never sends one).
 */
export function PublicationView({ data }: { data: PublicPublication }) {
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
      </header>
      <section aria-labelledby="publication-items">
        <h2 id="publication-items" className={styles.h2}>
          {C.items_heading}
          <span className={styles.count}> ({C.item_count(data.items.length)})</span>
        </h2>
        <ul className={styles.items}>
          {data.items.map((item, i) => (
            <Item key={i} item={item} />
          ))}
        </ul>
      </section>
      <p className={styles.footer}>
        <a className={styles.link} href="/">
          {C.make_own}
        </a>
      </p>
    </article>
  );
}

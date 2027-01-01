import type { BoardLinkItem, BoardLinkView } from '@tatva/contracts';
import studio from '../plan-studio/studio.module.css';
import ideas from '../ideas/ideas.module.css';
import { BOARD_INVITE_COPY as INVITE, BOARD_LINK_COPY as C } from './share-copy';
import styles from './board-link.module.css';

/**
 * PT-05 FR-6 "Anyone with the link views": the board on the web without signing in, to look at only.
 * Every picture keeps its label and credit; what is private is named and never shown. Joining (to
 * comment) still happens in the app.
 */
export function BoardLinkPage({ token, board }: { token: string; board: BoardLinkView }) {
  return (
    <article className={styles.page} data-testid="board-link-view">
      <header className={styles.head}>
        <h1 className="t-title-1">{board.name}</h1>
        <p className={styles.quiet}>{C.lede(board.expires_at)}</p>
      </header>
      {board.items.length ? (
        <ul className={`${ideas.grid} ${styles.items}`}>
          {board.items.map((item, i) => (
            <li key={i} className={ideas.card}>
              <Item item={item} />
            </li>
          ))}
        </ul>
      ) : (
        <p className={styles.quiet}>{C.empty}</p>
      )}
      <footer className={styles.foot}>
        <p>{C.join}</p>
        <a
          className={`${studio.btnPrimary} ${studio.btnLg}`}
          href={`tatva://boards/join/${encodeURIComponent(token)}`}
        >
          {INVITE.open}
        </a>
        <p className={styles.quiet}>{INVITE.help}</p>
      </footer>
    </article>
  );
}

function Item({ item }: { item: BoardLinkItem }) {
  if (item.kind === 'picture' && item.image) {
    const { url, width, height, alt } = item.image;
    return (
      <figure className={styles.figure}>
        {/* eslint-disable-next-line @next/next/no-img-element -- Tatva's own public picture address */}
        <img
          className={ideas.image}
          src={url}
          alt={alt}
          width={width ?? undefined}
          height={height ?? undefined}
          loading="lazy"
        />
        <figcaption className={styles.words}>
          {item.label ? <span className={styles.label}>{C.label[item.label]}</span> : null}
          {item.title ? <span>{item.title}</span> : null}
          {item.by ? <span className={styles.quiet}>{C.by(item.by)}</span> : null}
          {item.credit ? <Credit credit={item.credit} /> : null}
        </figcaption>
      </figure>
    );
  }
  if (item.kind === 'note') {
    return (
      <div className={styles.words}>
        {item.label ? <span className={styles.label}>{C.label[item.label]}</span> : null}
        <p className={styles.note}>{item.note}</p>
      </div>
    );
  }
  if (item.kind === 'colour' && item.colour) {
    return (
      <div className={styles.words}>
        <span
          className={styles.swatch}
          style={{ backgroundColor: item.colour }}
          aria-hidden="true"
        />
        <span>{item.title}</span>
      </div>
    );
  }
  return (
    <p className={styles.note}>
      {item.title}
      {item.by ? <span className={styles.quiet}> {C.by(item.by)}</span> : null}
    </p>
  );
}

function Credit({ credit }: { credit: NonNullable<BoardLinkItem['credit']> }) {
  return credit.url ? (
    <a className={styles.credit} href={credit.url} rel="noreferrer noopener" target="_blank">
      {credit.text}
    </a>
  ) : (
    <span className={styles.quiet}>{credit.text}</span>
  );
}

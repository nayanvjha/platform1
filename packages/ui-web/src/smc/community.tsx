import { Icon } from '@tatva/icons/web';
import type { ReactNode } from 'react';
import styles from './smc.module.css';

/**
 * SMC-17 community parts (doc 19 S-18, S-19; ref-4 and ref-6). Compositions only: the screens,
 * routes and flags belong to the community hosts (A3, A18). Counts are shown only when the caller
 * passes one from data (R-4); there is no default count.
 */
export function QuestionCard({
  asker,
  question,
  media,
  tags = [],
  answerCount,
  onOpen,
  action,
}: {
  asker: string;
  question: string;
  /** The question's photo, drawn by the kit's ImageFrame at the caller (never a bare img). */
  media?: ReactNode;
  tags?: readonly string[];
  /** From data at or above the display threshold, or omitted. */
  answerCount?: number;
  onOpen?: () => void;
  action?: ReactNode;
}) {
  return (
    <article className={styles.card} aria-label={`Design question from ${asker}: ${question}`}>
      <p className={styles.cardMeta}>{asker}</p>
      <h3 className={styles.cardTitle}>
        {onOpen ? (
          <button type="button" className={styles.cardLink} onClick={onOpen}>
            {question}
          </button>
        ) : (
          question
        )}
      </h3>
      {media ? <div className={styles.cardPhoto}>{media}</div> : null}
      {tags.length ? (
        <ul className={styles.tagRow} aria-label="Rooms and topics">
          {tags.map((t) => (
            <li key={t} className={styles.tag}>
              {t}
            </li>
          ))}
        </ul>
      ) : null}
      <div className={styles.cardFoot}>
        {typeof answerCount === 'number' ? (
          <span className={styles.cardMeta}>
            {answerCount === 1 ? '1 answer' : `${answerCount} answers`}
          </span>
        ) : (
          <span />
        )}
        {action}
      </div>
    </article>
  );
}

/** Verified badge in words (reuses the verified roles of `VerificationRow`): "Verified". */
export function VerifiedMark() {
  return (
    <span className={styles.verified}>
      <Icon name="verified" size={16} aria-hidden="true" />
      <span>Verified</span>
    </span>
  );
}

/**
 * Expert answer card. Only a verified professional's answer uses this card; Tatva AI answers are
 * never shown here (doc 19 S-19: kept apart from human answers).
 */
export function ExpertAnswerCard({
  professional,
  practice,
  answer,
  media,
  onOpen,
}: {
  professional: string;
  practice?: string;
  answer: string;
  /** Up to three answer photos, drawn by the kit's ImageFrame at the caller. */
  media?: ReactNode;
  onOpen?: () => void;
}) {
  return (
    <article
      className={styles.card}
      aria-label={`Answer from ${professional}, verified professional`}
    >
      <p className={styles.cardMeta}>
        <span className={styles.cardStrong}>{professional}</span> <VerifiedMark />
      </p>
      {practice ? <p className={styles.cardMeta}>{practice}</p> : null}
      <p className={styles.cardBody}>{answer}</p>
      {media ? <div className={styles.photoRow}>{media}</div> : null}
      {onOpen ? (
        <button type="button" className={styles.textButton} onClick={onOpen}>
          View full answer
        </button>
      ) : null}
    </article>
  );
}

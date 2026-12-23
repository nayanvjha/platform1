import styles from './canvas.module.css';

/** MB-07 FR-7: a comment is up to this many letters, the same as on the phone. */
export const COMMENT_MAX = 1000;

/** How many letters are left; read out only near the end, not at every key. */
export function LettersLeft({ text }: { text: string }) {
  const left = COMMENT_MAX - text.length;
  return (
    <p className={styles.muted} aria-live={left <= 20 ? 'polite' : 'off'}>
      {left === 1 ? '1 character left' : `${left.toLocaleString('en-IN')} characters left`}
    </p>
  );
}

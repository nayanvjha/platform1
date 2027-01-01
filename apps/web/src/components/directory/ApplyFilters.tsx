'use client';

import { useEffect, useRef, useState } from 'react';
import { countFilters } from '@/app/site/professionals/actions';
import styles from '@/app/site/professionals/professionals.module.css';

const people = (n: number) => `${n} ${n === 1 ? 'professional' : 'professionals'}`;
export const APPLY_COPY = {
  plain: 'Show professionals',
  show: (n: number) => `Show ${people(n)}`,
  /** Pressing it still helps: the page then says which filter to remove. */
  none: 'No matches. See what to change',
  heard: (n: number) =>
    n === 0
      ? 'No professionals match these filters.'
      : `${people(n)} ${n === 1 ? 'matches' : 'match'}.`,
} as const;

/** Typing a pincode or ticking a few boxes asks once. */
const WAIT_MS = 400;

/**
 * HZ-06 section 6: the filter form's button with the live count of what the choices would show. The
 * count is asked as the choices change; while it is asked, or when it cannot be read, the button
 * says the plain words and works the same. Without script the form is unchanged.
 */
export function ApplyFilters({
  applied,
  initial,
}: {
  /** The filters the page shows, pincode included: new ones start the count again. */
  applied: string;
  initial: number | null;
}) {
  const button = useRef<HTMLButtonElement>(null);
  const [count, setCount] = useState(initial);
  const [heard, setHeard] = useState('');
  const [was, setWas] = useState(applied);
  // Not a `key`: the button that was pressed stays, and keeps the focus.
  if (was !== applied) {
    setWas(applied);
    setCount(initial);
    setHeard('');
  }

  useEffect(() => {
    const form = button.current?.form;
    if (!form) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // Only the newest choices count: an answer to older ones is dropped.
    let asked = 0;
    const changed = () => {
      clearTimeout(timer);
      const mine = ++asked;
      setCount(null);
      timer = setTimeout(() => {
        void countFilters(new FormData(form))
          .catch(() => null)
          .then((n) => {
            if (mine !== asked) return;
            setCount(n);
            setHeard(n === null ? '' : APPLY_COPY.heard(n));
          });
      }, WAIT_MS);
    };
    form.addEventListener('input', changed);
    return () => {
      asked++;
      clearTimeout(timer);
      form.removeEventListener('input', changed);
    };
  }, [applied]);

  return (
    <>
      <button ref={button} type="submit" className={styles.apply}>
        {count === null ? APPLY_COPY.plain : count === 0 ? APPLY_COPY.none : APPLY_COPY.show(count)}
      </button>
      <span role="status" className="visually-hidden">
        {heard}
      </span>
    </>
  );
}

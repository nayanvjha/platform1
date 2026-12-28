'use client';

import { type ComponentType, useEffect, useState } from 'react';
import styles from './studio.module.css';

/** What a person reads when the 3D code cannot be fetched. The plan itself is untouched. */
export const LOADED_LATER_COPY = {
  failed: '3D could not be loaded. Your plan is safe. Check your connection and try again.',
  retry: 'Try again',
  back: 'Back to plan',
} as const;

/**
 * A part of Plan Studio whose code is fetched only when it is shown (MVP-T52). Unlike
 * `next/dynamic`, a fetch that fails on a weak connection does not throw and take the whole editor
 * down (PS-01, section 6): it says so where the part would be, and "Try again" fetches once more.
 */
export function loadedLater<P extends { onBack?: () => void }>(
  load: () => Promise<ComponentType<P>>,
  words: string,
): ComponentType<P> {
  let ready: ComponentType<P> | null = null;
  return function LoadedLater(props: P) {
    const [Shown, setShown] = useState<ComponentType<P> | null>(() => ready);
    const [failed, setFailed] = useState(false);
    useEffect(() => {
      if (Shown || failed) return;
      let live = true;
      load().then(
        (part) => {
          ready = part;
          if (live) setShown(() => part);
        },
        () => {
          if (live) setFailed(true);
        },
      );
      return () => {
        live = false;
      };
    }, [Shown, failed]);
    if (Shown) return <Shown {...props} />;
    if (!failed)
      return (
        <p className={styles.muted} role="status">
          {words}
        </p>
      );
    return (
      <div className={styles.loadedLater}>
        <div className={styles.loadedLaterCard} role="alert">
          <p>{LOADED_LATER_COPY.failed}</p>
          <button type="button" className={styles.btn} onClick={() => setFailed(false)}>
            {LOADED_LATER_COPY.retry}
          </button>
          {props.onBack ? (
            <button type="button" className={styles.btn} onClick={props.onBack}>
              {LOADED_LATER_COPY.back}
            </button>
          ) : null}
        </div>
      </div>
    );
  };
}

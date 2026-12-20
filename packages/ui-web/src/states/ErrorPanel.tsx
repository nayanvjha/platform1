'use client';

import { STATE_COPY } from '@tatva/contracts';
import { Icon } from '@tatva/icons/web';
import { useEffect, useRef, type ReactNode } from 'react';
import { Button } from '../ui/Button';
import styles from './states.module.css';

/**
 * UX-03 FR-8: what failed in plain words, whether the member's work is safe, and one action. No
 * code is shown. Focus moves to the heading when the panel appears; `retrying` keeps the last
 * good content (`children`) on screen. `notCharged` is for a failed Tatva AI run that used no
 * allowance.
 */
export function ErrorPanel({
  onRetry,
  retrying = false,
  notCharged = false,
  title = STATE_COPY.error.title,
  line = STATE_COPY.error.line,
  children,
}: {
  onRetry?: () => void;
  retrying?: boolean;
  notCharged?: boolean;
  title?: string;
  line?: string;
  children?: ReactNode;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus();
  }, []);
  return (
    <>
      <section className={styles.state} aria-labelledby="error-panel-title" role="alert">
        <span className={`${styles.icon} ${styles.iconDanger}`} aria-hidden="true">
          <Icon name="status-attention" size={24} />
        </span>
        <h2 id="error-panel-title" ref={heading} tabIndex={-1} className="t-title-2">
          {title}
        </h2>
        <p className={styles.body}>
          {line}
          {notCharged ? ` ${STATE_COPY.error.notCharged}` : ''}
        </p>
        {onRetry ? (
          <Button loading={retrying} loadingLabel={STATE_COPY.error.retrying} onClick={onRetry}>
            {STATE_COPY.error.retry}
          </Button>
        ) : null}
      </section>
      {children}
    </>
  );
}

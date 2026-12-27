'use client';

import { Icon } from '@tatva/icons/web';
import { useEffect, useRef, type ReactNode } from 'react';
import { Button } from '../ui/Button';
import styles from './states.module.css';
import { t } from './t';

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
  title = t('states.error.title'),
  line = t('states.error.line'),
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
          {notCharged ? ` ${t('states.error.not_charged')}` : ''}
        </p>
        {onRetry ? (
          <Button loading={retrying} loadingLabel={t('states.error.retrying')} onClick={onRetry}>
            {t('states.error.retry')}
          </Button>
        ) : null}
      </section>
      {children}
    </>
  );
}

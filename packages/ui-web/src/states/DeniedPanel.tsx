import { STATE_COPY } from '@tatva/contracts';
import { Icon } from '@tatva/icons/web';
import type { ReactNode } from 'react';
import styles from './states.module.css';

/**
 * UX-03 FR-3: the denied state, beside `NotAvailable`. Says who can open it and how to ask, and
 * never whether the record exists beyond "ask the owner" (section 11). Back is always offered;
 * `request` (a button the caller wires) only where a record exists. Focus lands on the heading.
 */
export function DeniedPanel({
  back,
  request,
  title = STATE_COPY.denied.title,
  children = STATE_COPY.denied.line,
}: {
  back: ReactNode;
  request?: ReactNode;
  title?: string;
  children?: ReactNode;
}) {
  return (
    <section className={styles.state} aria-labelledby="denied-title">
      <span className={styles.icon} aria-hidden="true">
        <Icon name="locked" size={24} />
      </span>
      <h1 id="denied-title" className="t-title-2" tabIndex={-1}>
        {title}
      </h1>
      <p className={styles.body}>{children}</p>
      <div className={styles.actions}>
        {request}
        {back}
      </div>
    </section>
  );
}

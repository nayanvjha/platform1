'use client';

import { EmptyState } from '@tatva/ui-web/states/EmptyState';
import { ErrorPanel } from '@tatva/ui-web/states/ErrorPanel';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import type { MemberResult } from '@/lib/member-api';
import { signInFor } from '@/lib/member-shell';
import styles from '../quote.module.css';

/**
 * One read of a firm's page. `wait` is what to draw until `data` is there. An answer belongs to the
 * `read` that asked for it: on a page of another firm or job nothing of the last one is drawn, not
 * even while the new answer is on its way.
 */
export function useFirmRead<T>(
  read: () => Promise<MemberResult<T>>,
): { data: T; again: () => void; wait: null } | { data: null; again: () => void; wait: ReactNode } {
  const [answer, setAnswer] = useState<{
    of: typeof read;
    state: { data: T } | null | 'gone' | 'failed';
  } | null>(null);
  const state = answer?.of === read ? answer.state : null;
  const [tick, setTick] = useState(0);
  // What is on the page stays while it is read again.
  const again = useCallback(() => setTick((n) => n + 1), []);
  useEffect(() => {
    let live = true;
    void read().then((r) => {
      if (!live) return;
      if (r.status === 401) return window.location.assign(signInFor(window.location.pathname));
      setAnswer({
        of: read,
        state: r.ok ? { data: r.data } : r.status === 404 || r.status === 403 ? 'gone' : 'failed',
      });
    });
    return () => {
      live = false;
    };
  }, [read, tick]);
  if (state && typeof state === 'object') return { data: state.data, again, wait: null };
  return {
    data: null,
    again,
    wait:
      state === null ? (
        <p role="status" className={styles.muted}>
          Loading
        </p>
      ) : state === 'gone' ? (
        <EmptyState icon="project" title="This page is not available" headingLevel={1}>
          It may have been removed, or your role in the firm does not open it.
        </EmptyState>
      ) : (
        <ErrorPanel
          onRetry={() => {
            setAnswer(null);
            again();
          }}
        />
      ),
  };
}

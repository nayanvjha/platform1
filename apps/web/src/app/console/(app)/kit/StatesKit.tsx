'use client';

import { HONESTY_LABEL_KINDS, STATE_COPY, STATE_KINDS, type StateKind } from '@tatva/contracts';
import {
  Button,
  DeniedPanel,
  EmptyState,
  ErrorPanel,
  HonestyLabel,
  OfflineBanner,
  OfflineBannerView,
  SegmentedControl,
} from '@tatva/ui-web';
import { Skeleton } from '@tatva/ui-web/ui/Skeleton';
import { useState } from 'react';
import styles from './kit.module.css';

const STATE_NAMES: Record<StateKind, string> = {
  loading: 'Loading',
  empty: 'Empty',
  error: 'Error',
  offline: 'Offline',
  denied: 'Denied',
};

// A fixed sample time so the offline line reads the same on every run (local-only gallery).
const SAMPLE_SYNC = new Date(2026, 11, 19, 14, 5);

/**
 * UX-03 shared states on the web, one at a time (local and test only, like the rest of the kit).
 * One state shows at once, so the error panel's focus move happens only when it is chosen. The
 * live `OfflineBanner` below the picker appears only while the browser reports no connection.
 */
export function StatesKit() {
  const [state, setState] = useState<StateKind>('loading');
  const [retrying, setRetrying] = useState(false);
  return (
    <section
      className={styles.list}
      style={{ minWidth: 0 }}
      aria-labelledby="kit-states"
      data-testid="states-kit"
    >
      <h2 id="kit-states" className="t-title-3">
        Shared states (UX-03)
      </h2>
      <div className={styles.statesPicker}>
        <SegmentedControl
          label="State"
          options={STATE_KINDS.map((k) => ({ value: k, label: STATE_NAMES[k] }))}
          value={state}
          onChange={(k) => {
            setRetrying(false);
            setState(k);
          }}
        />
      </div>
      <OfflineBanner lastSync={SAMPLE_SYNC} />
      <div data-testid="states-kit-panel" data-state={state}>
        {state === 'loading' ? <Skeleton variant="card" label={STATE_COPY.loading.label} /> : null}
        {state === 'empty' ? (
          <EmptyState
            icon="project"
            title={STATE_COPY.empty.title}
            action={<Button>Start a project</Button>}
          >
            Your projects appear here once you start one.
          </EmptyState>
        ) : null}
        {state === 'error' ? (
          <ErrorPanel onRetry={() => setRetrying(true)} retrying={retrying} notCharged>
            <p className="t-small t-secondary">Last good content stays here.</p>
          </ErrorPanel>
        ) : null}
        {state === 'offline' ? <OfflineBannerView lastSync={SAMPLE_SYNC} /> : null}
        {state === 'denied' ? (
          <DeniedPanel
            back={<Button variant="secondary">{STATE_COPY.denied.back}</Button>}
            request={<Button>{STATE_COPY.denied.request}</Button>}
          />
        ) : null}
      </div>
      <div className={styles.wrapRow} aria-label="Honest labels" role="group">
        {HONESTY_LABEL_KINDS.map((k) => (
          <HonestyLabel key={k} kind={k} />
        ))}
      </div>
    </section>
  );
}

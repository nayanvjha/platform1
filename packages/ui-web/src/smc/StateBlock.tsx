import { Icon, type IconName } from '@tatva/icons/web';
import { Button } from '../ui/Button';
import { Skeleton } from '../ui/Skeleton';
import styles from './smc.module.css';

/**
 * SMC-17 state block (doc 19 S-25). Shown inside the region that failed, never as a full-page
 * block when one region fails. Every state is words first; retry is a real button; an error
 * carries a support reference the member can quote.
 */
export type StateKind = 'empty' | 'offline' | 'error' | 'not_set_up' | 'not_available';

const ICON: Record<StateKind, IconName> = {
  empty: 'search-empty',
  offline: 'offline',
  error: 'status-danger',
  not_set_up: 'settings',
  not_available: 'locked',
};

const TITLE: Record<StateKind, string> = {
  empty: 'Nothing here yet',
  offline: 'You are offline',
  error: 'This part did not load',
  not_set_up: 'Not set up yet',
  not_available: 'Not available',
};

export function StateBlock({
  kind,
  title,
  body,
  onRetry,
  supportRef,
  action,
}: {
  kind: StateKind;
  title?: string;
  /** One line. For "not set up" it says what is missing, in words. */
  body: string;
  onRetry?: () => void;
  /** Error only: the reference support can look up. */
  supportRef?: string;
  action?: { label: string; onPress: () => void };
}) {
  const role = kind === 'error' ? 'alert' : 'status';
  return (
    <section className={styles.state} data-state={kind} role={role}>
      <span className={styles.stateIcon} aria-hidden="true">
        <Icon name={ICON[kind]} size={24} />
      </span>
      <h2 className={styles.stateTitle}>{title ?? TITLE[kind]}</h2>
      <p className={styles.stateBody}>{body}</p>
      {kind === 'error' && supportRef ? (
        <p className={styles.stateRef}>Support reference: {supportRef}</p>
      ) : null}
      {(kind === 'offline' || kind === 'error') && onRetry ? (
        <Button variant="secondary" icon={<Icon name="refresh" size={16} />} onClick={onRetry}>
          Try again
        </Button>
      ) : null}
      {action ? (
        <Button variant="secondary" onClick={action.onPress}>
          {action.label}
        </Button>
      ) : null}
    </section>
  );
}

/**
 * Skeletons at real shapes (doc 19 section 2): masonry tiles at mixed ratios, list rows, a panel.
 * Static blocks in the sunken ground; there is no shimmer, so reduced motion needs no branch.
 */
export function SmcSkeleton({
  variant,
  count = 6,
  label = 'Loading',
}: {
  variant: 'masonry' | 'list' | 'panel';
  count?: number;
  label?: string;
}) {
  if (variant === 'list') {
    return (
      <div className={styles.skeletonList} aria-busy="true">
        <span className="visually-hidden">{label}</span>
        <div aria-hidden="true">
          {Array.from({ length: count }, (_, i) => (
            <Skeleton key={i} variant="row" label="" />
          ))}
        </div>
      </div>
    );
  }
  if (variant === 'panel') {
    return (
      <div className={styles.skeletonPanel} aria-busy="true">
        <span className="visually-hidden">{label}</span>
        <div aria-hidden="true">
          <Skeleton variant="image" label="" />
          <Skeleton variant="text" lines={4} label="" />
        </div>
      </div>
    );
  }
  // Masonry: tiles cycle through the three image ratios the feeds use (4:5, 1:1, 3:4).
  const ratios = ['portrait', 'square', 'tall'] as const;
  return (
    <div className={styles.skeletonMasonry} aria-busy="true">
      <span className="visually-hidden">{label}</span>
      <div className={styles.skeletonMasonryCols} aria-hidden="true">
        {Array.from({ length: count }, (_, i) => (
          <span key={i} className={styles.skeletonTile} data-ratio={ratios[i % ratios.length]} />
        ))}
      </div>
    </div>
  );
}

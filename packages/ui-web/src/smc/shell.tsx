import { Icon, type IconName } from '@tatva/icons/web';
import styles from './smc.module.css';

/**
 * SMC-17 visuals the navigation shell uses (doc 19 section 3a; SMC-16 builds the shell itself).
 * The Create disc is the bronze action role (`semantic.action.primary`) at the control radius;
 * a Create tile is one item of the Create menu or sheet; a rail item is one tablet or web rail row.
 */
export function CreateDisc({ onPress, label = 'Create' }: { onPress: () => void; label?: string }) {
  return (
    <button type="button" className={styles.createDisc} onClick={onPress} aria-label={label}>
      <Icon name="add" size={20} aria-hidden="true" />
    </button>
  );
}

export function CreateTile({
  icon,
  label,
  line,
  onPress,
}: {
  icon: IconName;
  label: string;
  line: string;
  onPress: () => void;
}) {
  return (
    <button type="button" className={styles.createTile} onClick={onPress}>
      <span className={styles.createTileIcon} aria-hidden="true">
        <Icon name={icon} size={20} />
      </span>
      <span className={styles.createTileLabel}>{label}</span>
      <span className={styles.createTileLine}>{line}</span>
    </button>
  );
}

export function RailItem({
  icon,
  label,
  href,
  current = false,
  badge,
}: {
  icon: IconName;
  label: string;
  href: string;
  current?: boolean;
  /** From data, for example unread messages. Read out as "{n} unread". */
  badge?: number;
}) {
  return (
    <a
      href={href}
      className={styles.railItem}
      aria-current={current ? 'page' : undefined}
      aria-label={badge ? `${label}, ${badge} unread` : undefined}
    >
      <Icon name={icon} size={20} aria-hidden="true" />
      <span>{label}</span>
      {badge ? (
        <span className={styles.railBadge} aria-hidden="true">
          {badge}
        </span>
      ) : null}
    </a>
  );
}

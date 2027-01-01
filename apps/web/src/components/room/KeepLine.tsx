import { Button } from '@tatva/ui-web/ui/Button';
import type { Kept } from './kept-room';
import styles from './room.module.css';

const SAYS = {
  saving: 'Keeping your room',
  saved: 'Kept in your projects.',
  'not-saved': 'Your last change is not kept yet.',
  'signed-out': 'You are signed out, so your last change is not kept yet.',
  elsewhere: 'This room was changed on another device. Your last change here is not kept.',
  locked: 'This project or a part of its plan is locked, so your last change is not kept.',
  gone: 'This room is no longer in your projects.',
} as const;

/** One line under the price: where the room is kept, and the one thing to do about it. */
export function KeepLine({
  kept,
  here,
  account,
  signedIn,
  failed,
  busy,
  wait,
  onKeep,
  onOpen,
  onNew,
}: {
  kept: Kept;
  /** Whether this browser took the room. */
  here: boolean;
  /** Whether rooms can be kept in an account at all. */
  account: boolean;
  signedIn: boolean;
  /** The first try to keep it in the account did not work. */
  failed: boolean;
  busy: boolean;
  /** A step is being worked out, so there may be a newer room in a moment. */
  wait: boolean;
  onKeep: () => void;
  onOpen: () => void;
  onNew: () => void;
}) {
  const retry = kept.in === 'account' && kept.state === 'not-saved';
  return (
    <div className={styles.keep}>
      {account && signedIn && kept.in === 'here' ? (
        <Button
          variant="secondary"
          size="sm"
          loading={busy}
          disabled={wait}
          loadingLabel="Keeping"
          onClick={onKeep}
        >
          Keep in my projects
        </Button>
      ) : null}
      <p className={styles.quiet} role="status">
        {kept.in === 'account'
          ? SAYS[kept.state]
          : failed
            ? 'Your room could not be kept in your projects just now. It is still in this browser.'
            : here
              ? 'Kept in this browser only.'
              : 'This browser would not keep the room. It is lost when you close the page.'}
      </p>
      <p className={styles.quiet}>
        {account && !signedIn && kept.in === 'here' ? (
          <a className={styles.link} href="/sign-in?next=/studio/room">
            Sign in to keep it in your projects
          </a>
        ) : null}
        {kept.in === 'account' && kept.state === 'saved' ? (
          <a className={styles.link} href={`/projects/${kept.project_id}`}>
            Open the project
          </a>
        ) : null}
        {retry ? (
          <button type="button" className={styles.link} onClick={onKeep}>
            Keep it now
          </button>
        ) : null}
        {kept.in === 'account' && kept.state === 'signed-out' ? (
          <a className={styles.link} href="/sign-in" target="_blank" rel="noopener">
            Sign in in a new tab
          </a>
        ) : null}
        {kept.in === 'account' && kept.state === 'signed-out' ? (
          <button type="button" className={styles.link} onClick={onKeep}>
            Keep it now
          </button>
        ) : null}
        {kept.in === 'account' && kept.state === 'elsewhere' ? (
          <button type="button" className={styles.link} onClick={onOpen}>
            Open the newer room
          </button>
        ) : null}
        <button type="button" className={styles.link} onClick={onNew}>
          Start a new room
        </button>
      </p>
    </div>
  );
}

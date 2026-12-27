import { buttonClass } from '@tatva/ui-web';
import { Button } from '@tatva/ui-web/ui/Button';
import styles from './room.module.css';

const SHUT = {
  'signed-out': ['Sign in to open your room', 'It is kept in your Tatva projects.'],
  gone: [
    'This room is not here',
    'It may have been deleted, or kept from another account. Your projects show what you have.',
  ],
  away: ['Your room could not be opened', 'It is safe in your projects. Try again in a moment.'],
} as const;
export type Shut = keyof typeof SHUT;

/** Why a kept room is not on the page, and the one thing to do about it. */
export function RoomShut({
  why,
  next,
  onAgain,
}: {
  why: Shut;
  /** Where to come back to after signing in. */
  next: string;
  onAgain: () => void;
}) {
  return (
    <div className={styles.shut}>
      <h1 className="t-title-1">{SHUT[why][0]}</h1>
      <p>{SHUT[why][1]}</p>
      {why === 'signed-out' ? (
        <a
          className={buttonClass('primary', 'md')}
          href={`/sign-in?next=${encodeURIComponent(next)}`}
        >
          Sign in
        </a>
      ) : why === 'away' ? (
        <Button onClick={onAgain}>Try again</Button>
      ) : (
        <a className={buttonClass('primary', 'md')} href="/projects">
          Open my projects
        </a>
      )}
    </div>
  );
}

import styles from '../plan-studio/studio.module.css';
import { BOARD_INVITE_COPY as C } from './share-copy';

/** PT-05: "someone shared a moodboard with you", with the one step that opens it in the app. */
export function BoardInvitePage({ token }: { token: string }) {
  return (
    <main className={styles.accountPage} data-testid="board-invite">
      <h1 className={styles.display}>{C.title}</h1>
      <p>{C.body}</p>
      <p>
        <a
          className={`${styles.btnPrimary} ${styles.btnLg}`}
          href={`tatva://boards/join/${encodeURIComponent(token)}`}
        >
          {C.open}
        </a>
      </p>
      <p className={styles.muted}>{C.help}</p>
    </main>
  );
}

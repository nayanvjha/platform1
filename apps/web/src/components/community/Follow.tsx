'use client';

import { buttonClass } from '@tatva/ui-web';
import type { FollowKind } from '@tatva/contracts';
import { useEffect, useRef, useState } from 'react';
import { communityApi, goSignIn, hasSession } from './community-client';
import styles from './community.module.css';
import { HOMES, refusalWords } from './homes-copy';

/**
 * PT-09 FR-4: follow a professional or a public board. The button changes at once and goes back, with the reason,
 * when the server refuses. A visitor signs in first and comes back here. No number of followers is
 * ever shown and nobody is told.
 */
export function FollowButton({
  target,
  kind = 'professional',
  following,
  onChange,
}: {
  /** The professional, or the published board with its title as the name. */
  target: { id: string; display_name: string };
  kind?: FollowKind;
  following: boolean;
  onChange?: (following: boolean) => void;
}) {
  const [on, setOn] = useState(following);
  const [problem, setProblem] = useState<string | null>(null);
  const busy = useRef(false);

  async function press() {
    if (!hasSession()) return goSignIn();
    if (busy.current) return;
    busy.current = true;
    const to = !on;
    setOn(to);
    setProblem(null);
    const res = await (to
      ? communityApi.follow(target.id, kind)
      : communityApi.unfollow(target.id, kind));
    busy.current = false;
    if (res.ok) return onChange?.(to);
    if (res.status === 401) return goSignIn();
    setOn(!to);
    setProblem(refusalWords(res, to ? HOMES.followFailed : HOMES.unfollowFailed));
  }
  return (
    <>
      <button
        type="button"
        className={buttonClass(on ? 'secondary' : 'primary')}
        aria-label={(on ? HOMES.unfollowName : HOMES.followName)(target.display_name)}
        onClick={() => void press()}
      >
        {on ? HOMES.followingState : HOMES.follow}
      </button>
      {problem ? (
        <p role="alert" className={`${styles.problem} ${styles.rowProblem}`}>
          {problem}
        </p>
      ) : null}
    </>
  );
}

/**
 * Follow on a published board's own page (`/p/{id}`), shown only while following is switched on. A
 * member's page first asks whether they follow it already, and never offers it on their own board;
 * if that cannot be read, Follow still works, and following twice changes nothing.
 */
export function FollowBoard({ id, title }: { id: string; title: string }) {
  const [state, setState] = useState<'reading' | 'mine' | 'following' | 'open'>('reading');
  useEffect(() => {
    let live = true;
    const read = async () => {
      if (!hasSession()) return 'open' as const;
      const [following, own] = await Promise.all([
        communityApi.following(),
        communityApi.ownPublications(),
      ]);
      if (own.ok && own.data.data.some((p) => p.id === id)) return 'mine' as const;
      return following.ok && following.data.boards.some((b) => b.id === id)
        ? ('following' as const)
        : ('open' as const);
    };
    void read().then((next) => {
      if (live) setState(next);
    });
    return () => {
      live = false;
    };
  }, [id]);
  if (state === 'mine') return null;
  return (
    <div className={styles.followBoard} data-testid="follow-board" aria-busy={state === 'reading'}>
      {state === 'reading' ? null : (
        <>
          <FollowButton
            kind="board"
            target={{ id, display_name: title }}
            following={state === 'following'}
          />
          <p className={styles.followNote}>{HOMES.followPrivate}</p>
        </>
      )}
    </div>
  );
}

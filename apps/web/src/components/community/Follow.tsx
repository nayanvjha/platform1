'use client';

import { buttonClass } from '@tatva/ui-web';
import { useRef, useState } from 'react';
import { communityApi, goSignIn, hasSession } from './community-client';
import styles from './community.module.css';
import { HOMES, refusalWords } from './homes-copy';

/**
 * PT-09 FR-4: follow a professional. The button changes at once and goes back, with the reason,
 * when the server refuses. A visitor signs in first and comes back here. No number of followers is
 * ever shown and the professional is not told.
 */
export function FollowButton({
  professional,
  following,
  onChange,
}: {
  professional: { id: string; display_name: string };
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
      ? communityApi.follow(professional.id)
      : communityApi.unfollow(professional.id));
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
        aria-label={(on ? HOMES.unfollowName : HOMES.followName)(professional.display_name)}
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

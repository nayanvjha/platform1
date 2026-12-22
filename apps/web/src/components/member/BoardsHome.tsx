'use client';

import {
  BoardInvitations,
  BoardList,
  BoardMembers,
  SharedWithMe,
  type BoardCard,
} from '@tatva/contracts';
import { buttonClass } from '@tatva/ui-web';
import { EmptyState } from '@tatva/ui-web/states/EmptyState';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { memberFetch } from '@/lib/member-api';
import { signInFor } from '@/lib/member-shell';
import { ROLE_WORDS } from '@/lib/board-collab';
import styles from './spine.module.css';

type Data = { mine: BoardCard[]; inv: BoardInvitations['data']; shared: SharedWithMe['data'] };

/**
 * PT-05 (`mvx_board_collab`): `/boards` on the web. My boards, the invitations waiting with
 * Accept, and the boards shared with me. Opening a board goes to `/boards/{id}`. TODO(UX-03).
 */
export function BoardsHome({ embedded = false }: { embedded?: boolean } = {}) {
  const [data, setData] = useState<Data | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [said, setSaid] = useState('');

  const [tick, setTick] = useState(0);
  const load = () => setTick((t) => t + 1);
  useEffect(() => {
    let active = true;
    void (async () => {
      const [mine, inv, shared] = await Promise.all([
        memberFetch('/boards?limit=50', BoardList),
        memberFetch('/boards/invitations', BoardInvitations),
        memberFetch('/boards/shared-with-me', SharedWithMe),
      ]);
      if (!active) return;
      if ([mine, inv, shared].some((r) => r.status === 401)) {
        return window.location.assign(signInFor('/boards'));
      }
      if (!mine.ok || !inv.ok || !shared.ok) return setFailed(true);
      setFailed(false);
      setData({ mine: mine.data.data, inv: inv.data.data, shared: shared.data.data });
    })();
    return () => {
      active = false;
    };
  }, [tick]);

  async function accept(boardId: string, name: string) {
    setBusy(boardId);
    const r = await memberFetch(`/boards/invitations/${boardId}/accept`, BoardMembers, {
      method: 'POST',
    });
    setBusy(null);
    setSaid(r.ok ? `You joined ${name}.` : "Couldn't accept the invitation. Try again.");
    if (r.ok) load();
  }

  if (failed) {
    return (
      <EmptyState icon="saved" title="We couldn't load your boards" headingLevel={embedded ? 2 : 1}>
        <button type="button" className={buttonClass('secondary')} onClick={load}>
          Try again
        </button>
      </EmptyState>
    );
  }
  return (
    <section className={styles.page} aria-label="Boards">
      {embedded ? null : <h1 className="t-title-1">Boards</h1>}
      <p role="status" className={said ? styles.muted : 'visually-hidden'}>
        {said}
      </p>
      {!data ? (
        <p className={styles.muted}>Loading your boards.</p>
      ) : (
        <>
          {data.inv.length > 0 ? (
            <div className={styles.section}>
              <h2 className="t-title-3">Invitations</h2>
              <ul className={styles.people}>
                {data.inv.map((i) => (
                  <li key={i.board_id} className={styles.person}>
                    <span>
                      {i.board_name}
                      <span className={styles.muted}>
                        {' '}
                        From {i.owner_name}. You {ROLE_WORDS[i.role].toLowerCase()}.
                      </span>
                    </span>
                    <button
                      type="button"
                      className={buttonClass('primary')}
                      disabled={busy === i.board_id}
                      onClick={() => void accept(i.board_id, i.board_name)}
                    >
                      Accept
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          <div className={styles.section}>
            <h2 className="t-title-3">Shared with you</h2>
            {data.shared.length === 0 ? (
              <p className={styles.muted}>
                When family or a designer invites you to a board, it shows here.
              </p>
            ) : (
              <ul className={styles.people}>
                {data.shared.map((b) => (
                  <li key={b.board_id} className={styles.person}>
                    <Link href={`/boards/${b.board_id}`}>{b.name}</Link>
                    <span className={styles.muted}>
                      {b.owner_name}, {ROLE_WORDS[b.role]}, {b.item_count}{' '}
                      {b.item_count === 1 ? 'item' : 'items'}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className={styles.section}>
            <h2 className="t-title-3">Your boards</h2>
            {data.mine.length === 0 ? (
              <p className={styles.muted}>Save ideas in the Tatva app to start a board.</p>
            ) : (
              <ul className={styles.people}>
                {data.mine.map((b) => (
                  <li key={b.id} className={styles.person}>
                    <Link href={`/boards/${b.id}`}>{b.name}</Link>
                    <span className={styles.muted}>
                      {b.item_count} {b.item_count === 1 ? 'item' : 'items'}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}
    </section>
  );
}

'use client';

import {
  BoardInvitations,
  BoardList,
  BoardMembers,
  Me,
  SharedWithMe,
  type BoardCard,
} from '@tatva/contracts';
import { Icon } from '@tatva/icons/web';
import { buttonClass, ImageFrame, Menu, type MenuItemDef } from '@tatva/ui-web';
import { EmptyState } from '@tatva/ui-web/states/EmptyState';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { memberFetch } from '@/lib/member-api';
import { signInFor } from '@/lib/member-shell';
import { ROLE_WORDS } from '@/lib/board-collab';
import cards from './projects.module.css';
import extra from './board-collab.module.css';
import { SAVED_COPY, useSavedToProject } from './SavedToProject';
import saved from './saved-to-project.module.css';
import styles from './spine.module.css';

const NONE: readonly BoardCard[] = [];
type Data = { mine: BoardCard[]; inv: BoardInvitations['data']; shared: SharedWithMe['data'] };

/**
 * PT-05 (`mvx_board_collab`): `/boards` on the web. My boards, the invitations waiting with
 * Accept or Decline, and the boards shared with me. Opening a board goes to `/boards/{id}`. UX-06:
 * with `toProject`, my boards also say which project they are in and can be turned into one.
 * TODO(UX-03).
 */
export function BoardsHome({
  embedded = false,
  toProject = false,
  ideasOn = false,
}: {
  embedded?: boolean;
  /** Ideas are on the web and can be saved to a board from there. */
  ideasOn?: boolean;
  /** `smc_journey` and the project record are both on. */
  toProject?: boolean;
} = {}) {
  const [data, setData] = useState<Data | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [said, setSaid] = useState('');

  const [tick, setTick] = useState(0);
  const load = () => setTick((t) => t + 1);
  const status = useRef<HTMLParagraphElement>(null);
  const [moved, setMoved] = useState(0);
  // The control that was pressed may be gone with its result, so the result takes the focus.
  useEffect(() => {
    if (moved > 0) status.current?.focus();
  }, [moved]);
  const project = useSavedToProject(data?.mine ?? NONE, toProject, (text, gone) => {
    setSaid(text);
    if (gone) setMoved((n) => n + 1);
  });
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

  async function decline(boardId: string, name: string) {
    setBusy(boardId);
    const who = await memberFetch('/me', Me);
    const r = who.ok
      ? await memberFetch(`/boards/${boardId}/members/${who.data.id}`, null, { method: 'DELETE' })
      : who;
    setBusy(null);
    setSaid(r.ok ? `You declined ${name}.` : "Couldn't decline the invitation. Try again.");
    if (r.ok) load();
  }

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
      <p
        ref={status}
        role="status"
        tabIndex={-1}
        className={said ? styles.muted : 'visually-hidden'}
      >
        {said}
      </p>
      {!data ? (
        <p className={styles.muted}>Loading your boards.</p>
      ) : (
        <>
          {data.inv.length > 0 ? (
            <div className={styles.section}>
              <h2 className="t-title-2">Invitations</h2>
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
                    <span className={extra.row}>
                      <button
                        type="button"
                        className={buttonClass('primary')}
                        aria-label={`Accept ${i.board_name}`}
                        disabled={busy === i.board_id}
                        onClick={() => void accept(i.board_id, i.board_name)}
                      >
                        Accept
                      </button>
                      <button
                        type="button"
                        className={buttonClass('tertiary')}
                        aria-label={`Decline ${i.board_name}`}
                        disabled={busy === i.board_id}
                        onClick={() => void decline(i.board_id, i.board_name)}
                      >
                        Decline
                      </button>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {data.shared.length > 0 ? <SharedBoards shared={data.shared} /> : null}
          <div className={styles.section}>
            <h2 className="t-title-2">Your boards</h2>
            {project.card}
            {data.mine.length === 0 ? (
              <p className={styles.muted}>
                {ideasOn ? (
                  <>
                    <Link href="/ideas">Open Ideas</Link> and save one to start a board.
                  </>
                ) : (
                  'Save ideas in the Tatva app to start a board.'
                )}
              </p>
            ) : (
              <ul className={cards.grid} data-testid="board-tiles">
                {data.mine.map((b) => (
                  <BoardTile
                    key={b.id}
                    board={b}
                    chip={project.chip(b.id)}
                    menu={project.menu(b)}
                  />
                ))}
              </ul>
            )}
          </div>
          {data.shared.length === 0 ? <SharedBoards shared={data.shared} /> : null}
          {project.sheet}
        </>
      )}
    </section>
  );
}

/** A board's cover photo with its name and count underneath; its first letter while it has none. */
function BoardTile({
  board,
  chip,
  menu,
}: {
  board: BoardCard;
  /** Which project it is in. */
  chip?: string;
  menu: MenuItemDef[];
}) {
  const image = board.cover ?? board.thumbs[0];
  const letter = (
    <span className={cards.letter}>{[...board.name.trim()][0]?.toLocaleUpperCase() ?? ''}</span>
  );
  return (
    <li className={saved.tile}>
      <Link href={`/boards/${board.id}`} className={`${cards.link} ${cards.small}`}>
        {image ? (
          <ImageFrame
            className={cards.cover}
            src={image.url}
            alt=""
            ratio="landscape"
            sizes="(min-width: 768px) 33vw, 50vw"
            missingIcon={letter}
          />
        ) : (
          <span className={cards.blank} aria-hidden="true">
            {letter}
          </span>
        )}
        <span className={cards.words}>
          <span className={`t-title-3 ${cards.name}`}>{board.name}</span>
          <span className={cards.muted}>
            {board.item_count} {board.item_count === 1 ? 'item' : 'items'}
          </span>
          {chip ? <span className={`t-small ${cards.muted}`}>{chip}</span> : null}
        </span>
      </Link>
      {menu.length > 0 ? (
        <Menu
          label={SAVED_COPY.options(board.name)}
          items={menu}
          trigger={<Icon name="more" size={20} />}
          triggerClassName={saved.more}
        />
      ) : null}
    </li>
  );
}

function SharedBoards({ shared }: { shared: SharedWithMe['data'] }) {
  return (
    <div className={styles.section}>
      <h2 className="t-title-2">Shared with you</h2>
      {shared.length === 0 ? (
        <p className={styles.muted}>
          When family or a designer invites you to a board, it shows here.
        </p>
      ) : (
        <ul className={styles.people}>
          {shared.map((b) => (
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
  );
}

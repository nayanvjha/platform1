'use client';

import {
  BoardActivity,
  BoardAddedBy,
  BoardDetail,
  BoardMembers,
  BoardPrivacyState,
  boardRoleAtLeast,
  BoardSections,
  CLIENT_FEATURE,
  HEADER,
  InvitationSent,
  Me,
  type AddBoardItem,
  type BoardItem,
  type BoardMemberRole,
  type BoardPrivacy,
} from '@tatva/contracts';
import { tokens } from '@tatva/tokens';
import { buttonClass } from '@tatva/ui-web';
import { ActionToast } from '@tatva/ui-web/kit/ActionToast';
import { Sheet } from '@tatva/ui-web/kit/Sheet';
import { EmptyState } from '@tatva/ui-web/states/EmptyState';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { SiteImage } from '@/components/images/SiteImage';
import {
  activityLine,
  groupBySection,
  MANAGE_WORDS,
  PRIVACY_WORDS,
  ROLE_WORDS,
  roleLine,
  SECTION_WORDS as S,
} from '@/lib/board-collab';
import { memberFetch } from '@/lib/member-api';
import { signInFor } from '@/lib/member-shell';
import extra from './board-collab.module.css';
import { BoardComments, boardItemName } from './BoardComments';
import { BoardProject } from './BoardProject';
import { ManageSections } from './ManageSections';
import styles from './spine.module.css';

type Tab = 'board' | 'comments' | 'recent' | 'people';
type Load =
  | { kind: 'loading' }
  | { kind: 'gone' }
  | { kind: 'failed' }
  | {
      kind: 'ready';
      board: BoardDetail;
      members: BoardMembers;
      added: Map<string, BoardAddedBy['items'][number]>;
      /** Null: sections are off, or this member cannot read them; the items are one grid. */
      sections: BoardSections | null;
    };
/** A move that can be undone: where the item stood before. */
type Moved = { itemId: string; from: string | null; before: string | undefined; name: string };

const SIZES = '(min-width: 1280px) 25vw, (min-width: 768px) 33vw, 50vw';
/** A professional is asked for their view, so theirs starts at `commenter` (the server's rule). */
const FAMILY_ROLES: readonly BoardMemberRole[] = ['viewer', 'commenter', 'editor'];
const TAB_WORDS: Record<Tab, string> = {
  board: 'Board',
  comments: 'Comments',
  recent: 'Recent',
  people: 'People',
};
const PRO_ROLES: readonly BoardMemberRole[] = ['commenter', 'editor'];
const key = () => crypto.randomUUID();

/**
 * PT-05 FR-9 (`mvx_board_collab`): one board on the web, for the owner and for collaborators.
 * Items under their sections with "Added by", Recent, People. An editor adds a note or a colour (and
 * an idea from Ideas), and moves and removes what they added; the owner does so with any item, and
 * also changes roles, removes people, invites by phone number and sets who can see the
 * board (a view-only link is made in the Tatva app). A member below the needed role sees no
 * control. The owner and an editor add, rename, order and remove
 * sections (FR-7). A removed member reads a neutral line with no board name. TODO(UX-03).
 */
export function BoardPage({
  boardId,
  lookOn = false,
  sectionsOn = false,
  ideasOn = false,
  projectOn = false,
}: {
  boardId: string;
  lookOn?: boolean;
  /** `smc_board_sections`: the items stand under their sections. */
  sectionsOn?: boolean;
  /** Ideas are on the web and can be saved to a board from there. */
  ideasOn?: boolean;
  /** `mvx_project_context` and the project record are on: the board names its project. */
  projectOn?: boolean;
}) {
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [tab, setTab] = useState<Tab>('board');
  /** The item the next comment is about; null for the whole board. */
  const [about, setAbout] = useState<string | null>(null);
  const [said, setSaid] = useState('');
  const [tick, setTick] = useState(0);
  const reload = () => setTick((t) => t + 1);
  const [managing, setManaging] = useState(false);
  const [moving, setMoving] = useState<BoardItem | null>(null);
  const [moved, setMoved] = useState<{ name: string; key: number; undo: Moved } | null>(null);

  useEffect(() => {
    let active = true;
    void (async () => {
      const [board, members, by, sections] = await Promise.all([
        memberFetch(`/boards/${boardId}/as-member`, BoardDetail),
        memberFetch(`/boards/${boardId}/members`, BoardMembers),
        memberFetch(`/boards/${boardId}/added-by`, BoardAddedBy),
        sectionsOn ? memberFetch(`/boards/${boardId}/sections`, BoardSections) : null,
      ]);
      if (!active) return;
      if (board.status === 401) return window.location.assign(signInFor(`/boards/${boardId}`));
      if (!board.ok || !members.ok) {
        return setLoad({ kind: board.ok || board.status !== 404 ? 'failed' : 'gone' });
      }
      setLoad({
        kind: 'ready',
        board: board.data,
        members: members.data,
        added: new Map((by.ok ? by.data.items : []).map((i) => [i.item_id, i])),
        sections: sections?.ok ? sections.data : null,
      });
    })();
    return () => {
      active = false;
    };
  }, [boardId, sectionsOn, tick]);

  // A moved item is drawn again under its new section, so its own button takes the focus back.
  const movedItem = moved?.undo.itemId;
  useEffect(() => {
    if (movedItem) document.querySelector<HTMLElement>(`[data-move="${movedItem}"]`)?.focus();
  }, [movedItem]);

  if (load.kind === 'loading') return <p className={styles.muted}>Loading the board.</p>;
  if (load.kind === 'gone') {
    return (
      <EmptyState icon="locked" title="This board is no longer shared with you" headingLevel={1}>
        <Link href="/boards" className={buttonClass('secondary')}>
          Back to boards
        </Link>
      </EmptyState>
    );
  }
  if (load.kind === 'failed') {
    return (
      <EmptyState icon="saved" title="We couldn't open this board" headingLevel={1}>
        <button type="button" className={buttonClass('secondary')} onClick={reload}>
          Try again
        </button>
      </EmptyState>
    );
  }

  const { board, members, added, sections } = load;
  const role = members.viewer_role;
  const owner = members.members.find((m) => m.role === 'owner')?.name ?? 'The owner';
  const isOwner = role === 'owner';
  const canEdit = boardRoleAtLeast(role, 'editor');
  const canComment = boardRoleAtLeast(role, 'commenter');
  const items = board.items.filter((i) => i.state === 'ok');
  const groups = groupBySection(items, sections);
  const mayChange = (item: BoardItem) => isOwner || (canEdit && added.get(item.id)?.mine === true);

  /** Puts an item in a section; the server answers the whole list, which is what is then shown. */
  async function place(itemId: string, to: string | null, before?: string) {
    const r = await memberFetch(`/boards/${boardId}/items/move`, BoardSections, {
      method: 'POST',
      body: { item_ids: [itemId], section_id: to, ...(before ? { before_item_id: before } : {}) },
    });
    if (r.ok) {
      setLoad((cur) => (cur.kind === 'ready' ? { ...cur, sections: r.data } : cur));
      return 'moved' as const;
    }
    if (r.status === 401) window.location.assign(signInFor(`/boards/${boardId}`));
    // The item, the section or the role went away meanwhile: show the board as it is now.
    if (r.status === 403 || r.status === 404) {
      setSaid(S.changed);
      reload();
      return 'changed' as const;
    }
    return 'failed' as const;
  }
  async function undoMove(m: Moved) {
    const r = await place(m.itemId, m.from, m.before);
    if (r === 'moved') setSaid(S.moved(m.name));
    if (r === 'failed') setSaid(S.failed);
  }
  const placeOf = (itemId: string): Pick<Moved, 'from' | 'before' | 'name'> => {
    const at = sections?.sections.find((s) => s.item_ids.includes(itemId));
    const ids = at?.item_ids ?? sections?.unsorted_item_ids ?? [];
    return {
      from: at?.id ?? null,
      before: ids[ids.indexOf(itemId) + 1],
      name: at?.name ?? S.unsorted,
    };
  };
  const grid = (list: readonly BoardItem[]) => (
    <ul className={styles.grid}>
      {list.map((item) => (
        <ItemCard
          key={item.id}
          item={item}
          by={added.get(item.id)}
          onComment={
            canComment
              ? () => {
                  setAbout(item.id);
                  setTab('comments');
                }
              : undefined
          }
          onMove={groups && mayChange(item) ? () => setMoving(item) : undefined}
          canRemove={mayChange(item)}
          onRemove={async () => {
            const r = await memberFetch(
              isOwner
                ? `/boards/${boardId}/items/${item.id}`
                : `/boards/${boardId}/member-items/${item.id}`,
              null,
              { method: 'DELETE' },
            );
            setSaid(r.ok ? 'Removed from the board.' : "Couldn't remove it. Try again.");
            if (r.ok) reload();
          }}
        />
      ))}
    </ul>
  );

  return (
    <section className={styles.page} aria-labelledby="board-title">
      <div className={styles.head}>
        <div>
          <p className={styles.muted}>Shared board</p>
          <h1 id="board-title" className="t-title-1">
            {board.name}
          </h1>
          <p className={styles.muted} data-testid="board-role-line">
            {roleLine(owner, role)}
          </p>
          {projectOn ? <BoardProject boardId={boardId} owner={isOwner} onSaid={setSaid} /> : null}
        </div>
        {lookOn ? (
          <Link href={`/professionals/look?board=${boardId}`} className={buttonClass('tertiary')}>
            Find professionals for this look
          </Link>
        ) : null}
        <Link href="/boards" className={buttonClass('tertiary')}>
          All boards
        </Link>
      </div>
      <p role="status" className={styles.muted}>
        {said}
      </p>
      <ul className={styles.chips} aria-label="Parts of this board">
        {(['board', 'comments', 'recent', 'people'] as const).map((t) => (
          <li key={t}>
            <button
              type="button"
              className={styles.chip}
              aria-pressed={tab === t}
              onClick={() => {
                setAbout(null);
                setTab(t);
              }}
            >
              {TAB_WORDS[t]}
            </button>
          </li>
        ))}
      </ul>
      {tab === 'board' ? (
        <>
          {canEdit && sections ? (
            <div>
              <button
                type="button"
                className={buttonClass('tertiary')}
                onClick={() => setManaging(true)}
              >
                {MANAGE_WORDS.manage}
              </button>
            </div>
          ) : null}
          {canEdit ? (
            <AddToBoard
              boardId={boardId}
              isOwner={isOwner}
              ideasOn={ideasOn}
              onDone={(m, read) => {
                setSaid(m);
                if (read) reload();
              }}
            />
          ) : canComment ? null : (
            <p className={extra.banner}>You can view this board.</p>
          )}
          {items.length === 0 ? (
            <p className={styles.muted}>Nothing on this board yet.</p>
          ) : groups ? (
            groups.map((g) => (
              <section
                key={g.id ?? 'unsorted'}
                className={styles.section}
                aria-labelledby={`section-${g.id ?? 'unsorted'}`}
              >
                <h2
                  id={`section-${g.id ?? 'unsorted'}`}
                  className={`t-title-2 ${extra.sectionHead}`}
                >
                  {g.name}{' '}
                  <span className={`t-small ${styles.muted}`}>{S.count(g.items.length)}</span>
                </h2>
                {grid(g.items)}
              </section>
            ))
          ) : (
            grid(items)
          )}
        </>
      ) : tab === 'comments' ? (
        <BoardComments
          boardId={boardId}
          items={items}
          about={about}
          onAbout={setAbout}
          onSaid={setSaid}
          onGone={() => setLoad({ kind: 'gone' })}
        />
      ) : tab === 'recent' ? (
        <Recent boardId={boardId} />
      ) : (
        <People
          boardId={boardId}
          members={members}
          onChange={(m) => {
            setSaid(m);
            reload();
          }}
        />
      )}
      <div className={extra.toastSlot}>
        <ActionToast
          message={moved ? S.moved(moved.name) : null}
          messageKey={moved?.key ?? null}
          actionLabel={S.undo}
          onAction={() => moved && void undoMove(moved.undo)}
          onDone={() => setMoved(null)}
          testId="board-move-toast"
        />
      </div>
      {managing && canEdit && sections ? (
        <ManageSections
          boardId={boardId}
          sections={sections}
          onChange={(next) =>
            setLoad((cur) => (cur.kind === 'ready' ? { ...cur, sections: next } : cur))
          }
          onStale={() => {
            setManaging(false);
            setSaid(S.changed);
            reload();
          }}
          onClose={() => setManaging(false)}
        />
      ) : null}
      {moving && sections ? (
        <MoveSheet
          sections={sections}
          at={placeOf(moving.id).from}
          onClose={() => setMoving(null)}
          onMove={async (to, name) => {
            const before = placeOf(moving.id);
            const r = await place(moving.id, to);
            if (r === 'failed') return S.failed;
            setMoving(null);
            if (r === 'moved') {
              setSaid('');
              setMoved({ name, key: Date.now(), undo: { itemId: moving.id, ...before } });
            }
            return null;
          }}
        />
      ) : null}
      {!isOwner ? (
        <div>
          <LeaveButton boardId={boardId} />
        </div>
      ) : null}
    </section>
  );
}

function ItemCard({
  item,
  by,
  canRemove,
  onRemove,
  onComment,
  onMove,
}: {
  item: BoardItem;
  by: BoardAddedBy['items'][number] | undefined;
  canRemove: boolean;
  onRemove: () => Promise<void>;
  onComment: (() => void) | undefined;
  onMove: (() => void) | undefined;
}) {
  return (
    <li className={styles.card}>
      {item.idea ? (
        <SiteImage
          fileId={item.idea.image.file_id}
          alt={item.idea.image.alt}
          ratio="landscape"
          sizes={SIZES}
        />
      ) : item.swatch ? (
        <div
          className={extra.swatch}
          style={{ background: item.swatch.hex }}
          role="img"
          aria-label={`Colour ${item.swatch.name}`}
        />
      ) : (
        <div className={extra.note}>{item.note_text}</div>
      )}
      <p className={styles.muted}>
        {by ? `Added by ${by.name}` : ''}
        {item.swatch ? ` ${item.swatch.name}` : ''}
      </p>
      {onComment ? (
        <button
          type="button"
          className={buttonClass('tertiary')}
          aria-label={`Comment on ${boardItemName(item)}`}
          onClick={onComment}
        >
          Comment
        </button>
      ) : null}
      {onMove ? (
        <button
          type="button"
          className={buttonClass('tertiary')}
          aria-label={S.moveItem(boardItemName(item))}
          data-move={item.id}
          onClick={onMove}
        >
          {S.move}
        </button>
      ) : null}
      {canRemove ? (
        <button type="button" className={buttonClass('tertiary')} onClick={() => void onRemove()}>
          {by?.mine ? 'Remove your item' : 'Remove'}
        </button>
      ) : null}
    </li>
  );
}

/** PT-04 FR-4: "Move to a section" for one item; where it is now cannot be picked. */
function MoveSheet({
  sections,
  at,
  onClose,
  onMove,
}: {
  sections: BoardSections;
  at: string | null;
  onClose: () => void;
  /** Answers what went wrong, or null when the sheet is done. */
  onMove: (to: string | null, name: string) => Promise<string | null>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const places: { id: string | null; name: string }[] = [
    ...sections.sections.map((s) => ({ id: s.id, name: s.name })),
    { id: null, name: S.unsorted },
  ];
  return (
    <Sheet open title={S.title} onClose={onClose}>
      <p className={styles.muted}>{S.body}</p>
      {error ? <p role="alert">{error}</p> : null}
      <ul className={styles.people}>
        {places.map((p) => (
          <li key={p.id ?? 'unsorted'}>
            <button
              type="button"
              className={extra.place}
              disabled={busy || p.id === at}
              aria-current={p.id === at ? 'true' : undefined}
              onClick={() => {
                setBusy(true);
                setError(null);
                void onMove(p.id, p.name).then((problem) => {
                  setBusy(false);
                  setError(problem);
                });
              }}
            >
              {p.name}
              {p.id === at ? <span className={styles.muted}>{S.here}</span> : null}
            </button>
          </li>
        ))}
      </ul>
    </Sheet>
  );
}

/** What an editor or the owner can put on the board here; an idea is saved from Ideas. */
function AddToBoard({
  boardId,
  isOwner,
  ideasOn,
  onDone,
}: {
  boardId: string;
  isOwner: boolean;
  ideasOn: boolean;
  /** `read`: the board changed, so it is read again. */
  onDone: (said: string, read: boolean) => void;
}) {
  const [text, setText] = useState('');
  const [hex, setHex] = useState<string>(tokens.color.brand);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  async function add(item: AddBoardItem, done: string, failed: string) {
    setBusy(true);
    const r = await memberFetch(
      isOwner ? `/boards/${boardId}/items` : `/boards/${boardId}/member-items`,
      null,
      { method: 'POST', body: item, headers: { 'Idempotency-Key': key() } },
    );
    setBusy(false);
    onDone(
      r.ok
        ? done
        : r.status === 403
          ? 'You can view this board.'
          : r.code === 'BOARD_ITEM_LIMIT_REACHED' || r.code === 'BOARD_NOTE_LIMIT_REACHED'
            ? 'This board is full. Remove some items first.'
            : failed,
      // A failed add leaves the page alone: reading again offline would take away what was typed.
      r.ok || r.status === 403 || r.status === 404,
    );
    return r.ok;
  }
  return (
    <div className={extra.add}>
      <form
        className={extra.form}
        onSubmit={(e) => {
          e.preventDefault();
          const note = text.trim();
          if (!note) return;
          void add(
            { kind: 'note', note_text: note },
            'Note added to the board.',
            "Couldn't add the note. Try again.",
          ).then((ok) => ok && setText(''));
        }}
      >
        <label className={extra.field}>
          Add a note for the family
          <textarea
            value={text}
            maxLength={500}
            rows={2}
            onChange={(e) => setText(e.target.value)}
            disabled={busy}
          />
        </label>
        <button type="submit" className={buttonClass('secondary')} disabled={busy || !text.trim()}>
          Add note
        </button>
      </form>
      <details>
        <summary className={extra.summary}>Add a colour</summary>
        <form
          className={extra.form}
          onSubmit={(e) => {
            e.preventDefault();
            void add(
              {
                kind: 'colour_swatch',
                swatch: { hex: hex.toLowerCase(), name: name.trim() || hex.toUpperCase() },
              },
              'Colour added to the board.',
              "Couldn't add the colour. Try again.",
            ).then((ok) => ok && setName(''));
          }}
        >
          <label className={extra.field}>
            Colour
            <input
              type="color"
              value={hex.toLowerCase()}
              onChange={(e) => setHex(e.target.value)}
              disabled={busy}
            />
          </label>
          <label className={extra.field}>
            Its name, if you like
            <input
              type="text"
              value={name}
              maxLength={40}
              onChange={(e) => setName(e.target.value)}
              disabled={busy}
            />
          </label>
          <button type="submit" className={buttonClass('secondary')} disabled={busy}>
            Add colour
          </button>
        </form>
      </details>
      {ideasOn ? (
        <p className={styles.muted}>
          To add an idea, <Link href="/ideas">open Ideas</Link>, save one and pick this board.
        </p>
      ) : null}
    </div>
  );
}

function Recent({ boardId }: { boardId: string }) {
  const [data, setData] = useState<BoardActivity | 'failed' | null>(null);
  useEffect(() => {
    let active = true;
    // FR-8: the server names the section only for a page that says it can read it.
    void memberFetch(`/boards/${boardId}/activity`, BoardActivity, {
      headers: { [HEADER.clientFeatures]: CLIENT_FEATURE.boardActivity },
    }).then((r) => {
      if (active) setData(r.ok ? r.data : 'failed');
    });
    return () => {
      active = false;
    };
  }, [boardId]);
  if (data === null) return <p className={styles.muted}>Loading.</p>;
  if (data === 'failed')
    return <p className={extra.banner}>We couldn&apos;t load what happened.</p>;
  if (data.data.length === 0)
    return <p className={styles.muted}>Nothing has happened on this board yet.</p>;
  return (
    <ul className={styles.people}>
      {data.data.map((a) => (
        <li key={a.id} className={styles.person}>
          <span>{activityLine(a)}</span>
          <time className={styles.muted} dateTime={a.created_at}>
            {new Date(a.created_at).toLocaleDateString('en-IN', {
              day: 'numeric',
              month: 'short',
            })}
          </time>
        </li>
      ))}
    </ul>
  );
}

function People({
  boardId,
  members,
  onChange,
}: {
  boardId: string;
  members: BoardMembers;
  onChange: (said: string) => void;
}) {
  const owner = members.viewer_role === 'owner';
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState<BoardMemberRole>('editor');
  const [error, setError] = useState('');

  async function invite() {
    setError('');
    const r = await memberFetch(`/boards/${boardId}/members`, InvitationSent, {
      method: 'POST',
      body: { phone: phone.trim(), role },
    });
    if (r.ok) {
      setPhone('');
      return onChange('Invitation sent. They will see it when they open Tatva.');
    }
    setError(
      r.status === 409
        ? 'A board can have 8 people, including you.'
        : r.status === 400 || r.status === 422
          ? 'Check the phone number.'
          : "Couldn't send the invitation.",
    );
  }
  async function change(userId: string, next: BoardMemberRole) {
    const r = await memberFetch(`/boards/${boardId}/members/${userId}`, BoardMembers, {
      method: 'PATCH',
      body: { role: next },
    });
    onChange(r.ok ? 'Role changed.' : "Couldn't change the role.");
  }
  async function remove(userId: string, name: string) {
    const r = await memberFetch(`/boards/${boardId}/members/${userId}`, null, {
      method: 'DELETE',
    });
    onChange(r.ok ? `${name} was removed from this board.` : "Couldn't remove them.");
  }

  return (
    <div className={styles.section}>
      <ul className={styles.people} aria-label="People on this board">
        {members.members.map((m) => (
          <li key={m.user_id} className={styles.person}>
            <span>
              {m.name}
              <span className={styles.muted}>
                {', '}
                {[
                  ROLE_WORDS[m.role],
                  m.status === 'invited' ? 'Invited' : null,
                  m.is_professional ? 'Professional' : null,
                ]
                  .filter(Boolean)
                  .join(', ')}
              </span>
            </span>
            {owner && m.role !== 'owner' ? (
              <span className={extra.row}>
                <select
                  aria-label={`Role for ${m.name}`}
                  value={m.role}
                  onChange={(e) => void change(m.user_id, e.target.value as BoardMemberRole)}
                >
                  {(m.is_professional ? PRO_ROLES : FAMILY_ROLES).map((r) => (
                    <option key={r} value={r}>
                      {ROLE_WORDS[r]}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className={buttonClass('tertiary')}
                  onClick={() => void remove(m.user_id, m.name)}
                >
                  {`Remove ${m.name}`}
                </button>
              </span>
            ) : null}
          </li>
        ))}
      </ul>
      {owner ? (
        <>
          <form
            className={extra.form}
            onSubmit={(e) => {
              e.preventDefault();
              void invite();
            }}
          >
            <h2 className="t-title-3">Invite family</h2>
            <label className={extra.field}>
              Their phone number
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                autoComplete="off"
              />
            </label>
            <label className={extra.field}>
              What they can do
              <select value={role} onChange={(e) => setRole(e.target.value as BoardMemberRole)}>
                {FAMILY_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {ROLE_WORDS[r]}
                  </option>
                ))}
              </select>
            </label>
            {error ? <p role="alert">{error}</p> : null}
            <button
              type="submit"
              className={buttonClass('primary')}
              disabled={phone.trim().length < 6}
            >
              Send invitation
            </button>
          </form>
          {/* Read again when someone is invited, declines or is removed. */}
          <Privacy key={members.members.length} boardId={boardId} onChange={onChange} />
        </>
      ) : null}
    </div>
  );
}

function Privacy({ boardId, onChange }: { boardId: string; onChange: (said: string) => void }) {
  const [state, setState] = useState<BoardPrivacyState | null>(null);
  useEffect(() => {
    let active = true;
    void memberFetch(`/boards/${boardId}/privacy`, BoardPrivacyState).then((r) => {
      if (active && r.ok) setState(r.data);
    });
    return () => {
      active = false;
    };
  }, [boardId]);
  if (!state) return null;
  async function choose(next: BoardPrivacy) {
    const r = await memberFetch(`/boards/${boardId}/privacy`, BoardPrivacyState, {
      method: 'PUT',
      body: { privacy: next },
    });
    if (r.ok) {
      setState(r.data);
      return onChange(
        next === 'private' && r.data.privacy !== 'private'
          ? 'Remove the people on it first. Then only you can see it.'
          : `This board is now: ${PRIVACY_WORDS[r.data.privacy].label}.`,
      );
    }
    onChange(r.status === 422 ? 'Publishing opens soon.' : "Couldn't change who can see it.");
  }
  // A link is made in the Tatva app (its token is shown once, to the person sharing it).
  const choices: BoardPrivacy[] = ['private', 'collaborative', 'public'];
  return (
    <div className={styles.section}>
      <h2 className="t-title-3">Who can see this board</h2>
      <ul className={styles.chips}>
        {choices.map((p) => (
          <li key={p}>
            <button
              type="button"
              className={styles.chip}
              aria-pressed={state.privacy === p}
              onClick={() => void choose(p)}
            >
              {PRIVACY_WORDS[p].label}
            </button>
          </li>
        ))}
      </ul>
      <p className={styles.muted}>{PRIVACY_WORDS[state.privacy].hint}</p>
    </div>
  );
}

function LeaveButton({ boardId }: { boardId: string }) {
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const [failed, setFailed] = useState(false);
  async function leave() {
    const who = await memberFetch('/me', Me);
    if (!who.ok) return setFailed(true);
    const r = await memberFetch(`/boards/${boardId}/members/${who.data.id}`, null, {
      method: 'DELETE',
    });
    if (r.ok) router.push('/boards');
    else setFailed(true);
  }
  return asking ? (
    <div className={extra.banner} role="alertdialog" aria-label="Leave this board?">
      <p>It will disappear from your list. The owner can invite you again.</p>
      {failed ? <p role="alert">Couldn&apos;t leave the board. Try again.</p> : null}
      <div className={extra.row}>
        <button type="button" className={buttonClass('primary')} onClick={() => void leave()}>
          Leave
        </button>
        <button type="button" className={buttonClass('tertiary')} onClick={() => setAsking(false)}>
          Cancel
        </button>
      </div>
    </div>
  ) : (
    <button type="button" className={buttonClass('tertiary')} onClick={() => setAsking(true)}>
      Leave this board
    </button>
  );
}

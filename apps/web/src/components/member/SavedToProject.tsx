'use client';

import {
  FROM_BOARDS_DEFAULT_NAME,
  FROM_BOARDS_MAX,
  type BoardCard,
  type HomeProjectFromBoards,
  type SpineProject,
} from '@tatva/contracts';
import { uuidV4 } from '@tatva/core';
import { Icon } from '@tatva/icons/web';
import { buttonClass, type MenuItemDef } from '@tatva/ui-web';
import { Sheet } from '@tatva/ui-web/kit/Sheet';
import { CheckboxField, Field } from '@tatva/ui-web/ui/Field';
import { useOnline } from '@tatva/ui-web/ui/useOnline';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  loadSavedLinks,
  makeProjectFromBoards,
  unlinkBoard,
  type BoardLink,
  type SavedLinks,
} from '@/lib/from-boards';
import { signInFor } from '@/lib/member-shell';
import { leaveProjectNotice } from '@/lib/project-notice';
import styles from './saved-to-project.module.css';

const boardsWord = (n: number) => (n === 1 ? '1 board' : `${n} boards`);

/** UX-06: the phone's words (`apps/mobile/src/components/saved/copy.ts`). */
export const SAVED_COPY = {
  turnInto: 'Turn these into a project',
  turnIntoLine: 'Keep your saves together, ready to design and share.',
  addTo: 'Add to project',
  addToLine: (n: number) => `${boardsWord(n)} not in a project yet.`,
  offline: "You're offline. Connect to add boards to a project.",
  options: (board: string) => `Options for ${board}`,

  newTitle: 'Make a project from your saves',
  existingTitle: 'Add to an existing project',
  boards: 'Boards',
  board: (name: string, items: number) => `${name}, ${items === 1 ? '1 item' : `${items} items`}`,
  linkLine:
    "Your boards stay in Saved. People on the project see each board's name and cover, but cannot open it unless you share the board with them.",
  pickOne: 'Choose at least one board.',
  max: (n: number) => `Up to ${n} boards at a time.`,
  name: 'Project name',
  create: 'Create project',
  creating: 'Creating',
  adding: 'Adding',
  toExisting: 'Add to an existing project',
  toNew: 'Make a new project',
  pickProject: 'Choose a project',
  addInto: (project: string) => `Add to ${project}`,

  created: (n: number) => `Project created with ${boardsWord(n)}.`,
  added: (n: number, project: string) => `Added ${boardsWord(n)} to ${project}.`,
  already: 'Already in this project.',
  failed: 'That did not work. Try again.',
  limit: (n: number) =>
    `You have ${n} home projects, the most allowed for now. Archive or delete one to start another.`,

  inProject: (links: readonly BoardLink[]) =>
    links.length === 1
      ? `In project: ${links[0]!.projectName}`
      : `In project: ${links[0]!.projectName} and ${links.length - 1} more`,
  unlink: (project: string) => `Unlink from ${project}`,
  unlinked: (project: string) => `Taken out of ${project}. The board itself is kept.`,
} as const;
const C = SAVED_COPY;

/** FR-3: the step to a project is offered once this many things are saved. */
export const CONVERT_AT = 5;

/**
 * UX-06 on the web (the phone's `useSavedToProject`): what the member's boards list adds while
 * `smc_journey` and the project record are on: the header step, the chip on each board, the rows of
 * a board's menu, and the sheet. With either off it reads nothing and draws nothing; the same when
 * the links cannot be read, because a missing chip is better than a wrong one.
 */
export function useSavedToProject(
  boards: readonly BoardCard[],
  on: boolean,
  /** Says a result on the page; `moved` when the control that was pressed may be gone. */
  onSaid: (text: string, moved?: boolean) => void,
): {
  card: ReactNode;
  chip: (boardId: string) => string | undefined;
  menu: (board: BoardCard) => MenuItemDef[];
  sheet: ReactNode;
} {
  const online = useOnline();
  const [read, setRead] = useState<SavedLinks | null>(null);
  const [sheet, setSheet] = useState<{ ids: string[]; startIn: 'new' | 'existing' } | null>(null);
  const seq = useRef(0);
  const unlinking = useRef(false);
  const links = on ? read : null;

  const reload = useCallback(() => {
    if (!on) return;
    const mine = ++seq.current;
    void loadSavedLinks().then((l) => {
      if (l && mine === seq.current) setRead(l);
    });
  }, [on]);
  useEffect(() => {
    reload();
    return () => {
      seq.current += 1;
    };
  }, [reload]);

  const startIn = links && links.editable.length > 0 ? 'existing' : 'new';
  const loose = links ? boards.filter((b) => !links.byBoard.has(b.id)) : [];
  const saves = boards.reduce((n, b) => n + b.item_count, 0);
  const show = links !== null && saves >= CONVERT_AT && loose.length > 0;

  async function unlink(l: BoardLink) {
    if (unlinking.current) return;
    unlinking.current = true;
    const r = await unlinkBoard(l.projectId, l.assetId);
    unlinking.current = false;
    // Someone else took it out first: it is out, which is what was asked.
    onSaid(r.ok || r.status === 404 ? C.unlinked(l.projectName) : C.failed);
    reload();
  }

  return {
    card: show ? (
      <div className={styles.step}>
        <div className={styles.words}>
          <h3 className="t-title-3">{startIn === 'new' ? C.turnInto : C.addTo}</h3>
          <p className={styles.muted}>
            {!online ? C.offline : startIn === 'new' ? C.turnIntoLine : C.addToLine(loose.length)}
          </p>
        </div>
        <button
          type="button"
          className={buttonClass('secondary')}
          disabled={!online}
          onClick={() => setSheet({ ids: loose.map((b) => b.id), startIn })}
        >
          {startIn === 'new' ? C.create : C.addTo}
        </button>
      </div>
    ) : null,
    chip: (id) => {
      const mine = links?.byBoard.get(id);
      return mine ? C.inProject(mine) : undefined;
    },
    menu: (board) =>
      links
        ? [
            {
              id: 'add',
              label: C.addTo,
              icon: 'project',
              disabled: !online,
              onSelect: () => setSheet({ ids: [board.id], startIn }),
            },
            ...(links.byBoard.get(board.id) ?? [])
              .filter((l) => l.canUnlink)
              .map((l): MenuItemDef => ({
                id: `unlink-${l.assetId}`,
                label: C.unlink(l.projectName),
                icon: 'close',
                disabled: !online,
                onSelect: () => void unlink(l),
              })),
          ]
        : [],
    sheet:
      sheet && links ? (
        <ConvertSheet
          boards={boards}
          links={links}
          preselected={sheet.ids}
          startIn={sheet.startIn}
          online={online}
          onClose={() => setSheet(null)}
          onAdded={(text) => {
            onSaid(text, true);
            reload();
          }}
        />
      ) : null,
  };
}

/**
 * "Make a project from your saves": a checklist of the member's boards, then either a name and
 * "Create project", or one of their projects to add the boards to. A retry of the same request
 * carries the same key, so one press never makes two projects.
 */
function ConvertSheet({
  boards,
  links,
  preselected,
  startIn,
  online,
  onClose,
  onAdded,
}: {
  boards: readonly BoardCard[];
  links: SavedLinks;
  preselected: readonly string[];
  startIn: 'new' | 'existing';
  online: boolean;
  onClose: () => void;
  onAdded: (text: string) => void;
}) {
  const router = useRouter();
  const [mode, setMode] = useState(startIn);
  const [picked, setPicked] = useState(() => preselected.slice(0, FROM_BOARDS_MAX));
  const [name, setName] = useState<string>(FROM_BOARDS_DEFAULT_NAME);
  /** 'new', or the project being added to. */
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const attempt = useRef({ body: '', key: '' });

  const full = picked.length >= FROM_BOARDS_MAX;
  const reason = !online ? C.offline : picked.length === 0 ? C.pickOne : null;
  const blocked = busy !== null || reason !== null;

  async function send(project: SpineProject | null) {
    if (blocked) return;
    const title = name.trim();
    const body: HomeProjectFromBoards = {
      board_ids: picked,
      ...(project ? { project_id: project.id } : title ? { name: title } : {}),
    };
    // The key belongs to one request: a changed choice is a new request.
    const text = JSON.stringify(body);
    if (attempt.current.body !== text) attempt.current = { body: text, key: uuidV4() };
    setBusy(project?.id ?? 'new');
    setError(null);
    const r = await makeProjectFromBoards(body, attempt.current.key);
    if (r.status === 401) return window.location.assign(signInFor('/library'));
    if (!r.ok) {
      setBusy(null);
      return setError(
        r.code === 'DESIGN_LIMIT_REACHED'
          ? C.limit(Number(r.details.limit ?? 20))
          : r.status === 0
            ? C.offline
            : C.failed,
      );
    }
    onClose();
    if (project) {
      return onAdded(r.data.linked === 0 ? C.already : C.added(r.data.linked, project.name));
    }
    leaveProjectNotice(r.data.project_id, C.created(r.data.linked));
    router.push(`/projects/${r.data.project_id}`);
  }

  return (
    <Sheet
      open
      title={mode === 'new' ? C.newTitle : C.existingTitle}
      onClose={() => {
        if (busy === null) onClose();
      }}
    >
      <form
        className={styles.form}
        onSubmit={(e) => {
          e.preventDefault();
          if (mode === 'new') void send(null);
        }}
      >
        <p className={styles.muted}>{C.linkLine}</p>
        <fieldset className={styles.boards}>
          <legend className="t-label">{C.boards}</legend>
          {boards.map((b) => {
            const checked = picked.includes(b.id);
            const inProjects = links.byBoard.get(b.id);
            return (
              <CheckboxField
                key={b.id}
                label={C.board(b.name, b.item_count)}
                helper={inProjects ? C.inProject(inProjects) : undefined}
                checked={checked}
                disabled={busy !== null || (!checked && full)}
                onChange={(e) => {
                  const next = e.target.checked;
                  setPicked((l) => (next ? [...l, b.id] : l.filter((id) => id !== b.id)));
                }}
              />
            );
          })}
        </fieldset>
        {full && boards.length > FROM_BOARDS_MAX ? (
          <p className={styles.muted}>{C.max(FROM_BOARDS_MAX)}</p>
        ) : null}
        {error ? <p role="alert">{error}</p> : null}
        {mode === 'new' ? (
          <Field
            label={C.name}
            value={name}
            maxLength={80}
            disabled={busy !== null}
            onChange={(e) => setName(e.target.value)}
          />
        ) : null}
        {reason ? (
          <p role="status" className={styles.muted}>
            {reason}
          </p>
        ) : null}
        {mode === 'new' ? (
          <button type="submit" className={buttonClass('primary')} disabled={blocked}>
            {busy ? C.creating : C.create}
          </button>
        ) : (
          <div className={styles.projects}>
            <p className="t-label">{C.pickProject}</p>
            <ul>
              {links.editable.map((p) => (
                <li key={p.id}>
                  <button
                    type="button"
                    className={styles.project}
                    aria-label={C.addInto(p.name)}
                    disabled={blocked}
                    onClick={() => void send(p)}
                  >
                    <span>{busy === p.id ? C.adding : p.name}</span>
                    <Icon name="add" size={20} />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        {links.editable.length > 0 ? (
          <button
            type="button"
            className={buttonClass('tertiary')}
            disabled={busy !== null}
            onClick={() => {
              setError(null);
              setMode(mode === 'new' ? 'existing' : 'new');
            }}
          >
            {mode === 'new' ? C.toExisting : C.toNew}
          </button>
        ) : null}
      </form>
    </Sheet>
  );
}

'use client';

import { BOARD_SECTIONS_MAX, BoardSections, type BoardSectionPatch } from '@tatva/contracts';
import { Icon } from '@tatva/icons/web';
import { IconButton } from '@tatva/ui-web/kit/IconButton';
import { Sheet } from '@tatva/ui-web/kit/Sheet';
import { Button } from '@tatva/ui-web/ui/Button';
import { Field } from '@tatva/ui-web/ui/Field';
import { useOnline } from '@tatva/ui-web/ui/useOnline';
import { useEffect, useRef, useState } from 'react';
import { MANAGE_WORDS as M, sectionProblem, SECTION_WORDS as S } from '@/lib/board-collab';
import { memberFetch } from '@/lib/member-api';
import { signInFor } from '@/lib/member-shell';
import styles from './manage-sections.module.css';

const NAME_MAX = 60;

/**
 * PT-05 FR-7 (`smc_board_sections`): "Manage sections" for the owner and an editor, as on the phone:
 * add, rename, order (Move up, Move down) and remove. The server answers each change with the whole
 * list, handed on through `onChange`. A refusal is said here and what was typed stays; a board that
 * changed meanwhile goes back to the page through `onStale`.
 */
export function ManageSections({
  boardId,
  sections,
  onChange,
  onStale,
  onClose,
}: {
  boardId: string;
  sections: BoardSections;
  onChange: (next: BoardSections) => void;
  onStale: () => void;
  onClose: () => void;
}) {
  const online = useOnline();
  const [open, setOpen] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const [name, setName] = useState('');
  const [added, setAdded] = useState('');
  const [error, setError] = useState('');
  const [said, setSaid] = useState('');
  const [busy, setBusy] = useState(false);
  const working = useRef(false);

  const list = sections.sections;
  const chosen = list.find((s) => s.id === open) ?? null;
  const off = busy || !online;
  const offReason = online ? undefined : M.offline;

  // Each step replaces the last, so the focus is moved to it and never falls out of the sheet.
  const view = chosen ? (removing ? 'remove' : 'edit') : 'list';
  const shown = useRef(view);
  const cameFrom = useRef<string | null>(null);
  const nameField = useRef<HTMLInputElement>(null);
  const question = useRef<HTMLParagraphElement>(null);
  const all = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (shown.current === view) return;
    shown.current = view;
    if (view === 'edit') nameField.current?.focus();
    else if (view === 'remove') question.current?.focus();
    else {
      const row = all.current?.querySelector<HTMLElement>(`[data-section="${cameFrom.current}"]`);
      (row ?? all.current)?.focus();
    }
  }, [view]);

  const toList = () => {
    setOpen(null);
    setRemoving(false);
    setError('');
  };

  async function run(
    path: string,
    init: { method: string; body?: BoardSectionPatch },
    done: string,
    after?: () => void,
  ) {
    if (working.current || !online) return;
    working.current = true;
    setBusy(true);
    setError('');
    setSaid('');
    const r = await memberFetch(`/boards/${boardId}/sections${path}`, BoardSections, init);
    working.current = false;
    setBusy(false);
    if (r.ok) {
      onChange(r.data);
      setSaid(done);
      after?.();
      return;
    }
    if (r.status === 401) return window.location.assign(signInFor(`/boards/${boardId}`));
    // The section, the board or the role went away meanwhile: the page shows the board as it is now.
    if (r.status === 403 || r.status === 404) return onStale();
    setError(sectionProblem(r));
  }
  const order = (id: string, sectionName: string, position: number) =>
    void run(
      `/${id}`,
      { method: 'PATCH', body: { position } },
      M.ordered(sectionName, position + 1, list.length),
    );

  const problem = error ? <p role="alert">{error}</p> : null;
  return (
    <Sheet
      open
      title={chosen ? chosen.name : M.manage}
      onClose={() => {
        // A change on its way is answered first, so a refusal is never missed.
        if (!busy) onClose();
      }}
    >
      <div className={styles.sheet}>
        {online ? null : <p className={styles.muted}>{M.offline}</p>}
        {chosen && removing ? (
          <>
            <p ref={question} tabIndex={-1} className="t-label">
              {M.removeTitle(chosen.name)}
            </p>
            <p className={styles.muted}>{M.removeBody(chosen.item_ids.length)}</p>
            {problem}
            <Button
              variant="destructive-confirm"
              loading={busy}
              disabled={!online}
              onClick={() =>
                void run(`/${chosen.id}`, { method: 'DELETE' }, M.removed(chosen.name), toList)
              }
            >
              {M.removeConfirm}
            </Button>
            <Button
              variant="tertiary"
              disabled={busy}
              onClick={() => {
                setError('');
                setRemoving(false);
              }}
            >
              {M.keep}
            </Button>
          </>
        ) : chosen ? (
          <form
            className={styles.sheet}
            onSubmit={(e) => {
              e.preventDefault();
              const next = name.trim();
              if (!next || next === chosen.name) return;
              void run(
                `/${chosen.id}`,
                { method: 'PATCH', body: { name: next } },
                M.renamed(next),
                toList,
              );
            }}
          >
            <Field
              ref={nameField}
              label={M.nameLabel}
              value={name}
              maxLength={NAME_MAX}
              autoComplete="off"
              readOnly={off}
              onChange={(e) => setName(e.target.value)}
            />
            {problem}
            <Button
              type="submit"
              loading={busy}
              disabled={!online || !name.trim() || name.trim() === chosen.name}
            >
              {M.rename}
            </Button>
            <Button
              variant="tertiary"
              disabled={off}
              onClick={() => {
                setError('');
                setRemoving(true);
              }}
            >
              {M.remove}
            </Button>
            <Button variant="tertiary" disabled={busy} onClick={toList}>
              {M.back}
            </Button>
          </form>
        ) : (
          <div ref={all} tabIndex={-1} className={styles.sheet}>
            {list.length === 0 ? (
              <p className={styles.muted}>{M.none}</p>
            ) : (
              <ol className={styles.list} aria-label={M.list}>
                {list.map((s, i) => (
                  <li key={s.id} className={styles.row}>
                    <button
                      type="button"
                      className={styles.name}
                      data-section={s.id}
                      aria-label={`${M.edit(s.name)}, ${S.count(s.item_ids.length)}`}
                      aria-disabled={off || undefined}
                      onClick={() => {
                        if (off) return;
                        cameFrom.current = s.id;
                        setName(s.name);
                        setError('');
                        setSaid('');
                        setOpen(s.id);
                      }}
                    >
                      <span className={styles.words}>
                        {s.name}
                        <span className={`t-small ${styles.muted}`}>
                          {S.count(s.item_ids.length)}
                        </span>
                      </span>
                      <Icon name="edit" size={20} />
                    </button>
                    <IconButton
                      icon="arrow-up"
                      label={M.up(s.name)}
                      disabled={off || i === 0}
                      disabledReason={offReason}
                      onClick={() => order(s.id, s.name, i - 1)}
                    />
                    <IconButton
                      icon="arrow-down"
                      label={M.down(s.name)}
                      disabled={off || i === list.length - 1}
                      disabledReason={offReason}
                      onClick={() => order(s.id, s.name, i + 1)}
                    />
                  </li>
                ))}
              </ol>
            )}
            {/* Beside the form it is about: the alert is read out wherever it stands. */}
            {problem}
            {list.length >= BOARD_SECTIONS_MAX ? (
              <p className={styles.muted}>{M.full}</p>
            ) : (
              <form
                className={styles.sheet}
                onSubmit={(e) => {
                  e.preventDefault();
                  const next = added.trim();
                  if (!next) return;
                  void run('', { method: 'POST', body: { name: next } }, M.added(next), () =>
                    setAdded(''),
                  );
                }}
              >
                <Field
                  label={M.addLabel}
                  helper={M.addHint}
                  value={added}
                  maxLength={NAME_MAX}
                  autoComplete="off"
                  readOnly={off}
                  onChange={(e) => setAdded(e.target.value)}
                />
                <Button
                  type="submit"
                  variant="secondary"
                  loading={busy}
                  disabled={!online || !added.trim()}
                >
                  {M.add}
                </Button>
              </form>
            )}
          </div>
        )}
        <p role="status" className={`t-small ${styles.muted}`}>
          {said}
        </p>
      </div>
    </Sheet>
  );
}

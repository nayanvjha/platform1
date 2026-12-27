'use client';

import type { CanvasSlotFillResult, CanvasTemplate } from '@tatva/contracts';
import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/Button';
import { fillFromBoard } from '../canvas-client';
import { TemplateGallery } from './TemplateGallery';
import { useBoards } from './use-boards';
import canvas from '../canvas.module.css';
import { TEMPLATE_COPY as C } from './template-copy';
import styles from './templates.module.css';

/**
 * SMC-02 (S-09, S-11): the editor's Templates panel. Filling the places of this canvas from a board
 * comes first when it has places: say what would go where, fill, then Keep or Undo (one undo step).
 * Below it, the gallery; using a template makes a new canvas and leaves this one as it is.
 */
export function TemplatesPanel({
  docId,
  projectId,
  places,
  saved,
  live,
  onFilled,
  undoable,
  onUndo,
  use,
  onClose,
  children,
}: {
  docId: string;
  projectId: string | null;
  /** This canvas has places to fill. */
  places: boolean;
  /** Everything here is on the server, which is what the fill works from. */
  saved: boolean;
  /** G-16: live editing is set up here, even if paused: what the server places never reaches it. */
  live: boolean;
  onFilled: (r: CanvasSlotFillResult) => void;
  /** The fill is still the last change, so one undo takes back exactly that. */
  undoable: boolean;
  onUndo: () => void;
  use: (t: CanvasTemplate) => Promise<string | null>;
  onClose: () => void;
  /** The page size of the selected frame; below 1024 px this panel is the only place it shows. */
  children?: ReactNode;
}) {
  const boards = useBoards();
  return (
    <aside className={styles.panel} aria-label={C.panel} data-testid="templates-panel">
      <div className={canvas.panelHead}>
        <h2 className={canvas.panelTitle}>{C.panel}</h2>
        <button type="button" className={canvas.textButton} onClick={onClose}>
          {C.close}
        </button>
      </div>
      {children}
      {places ? (
        <Fill
          docId={docId}
          boards={boards}
          saved={saved}
          live={live}
          onFilled={onFilled}
          undoable={undoable}
          onUndo={onUndo}
        />
      ) : null}
      <Link
        className={styles.browse}
        href={`/canvas/templates${projectId ? `?project=${projectId}` : ''}`}
      >
        {C.browse}
      </Link>
      <TemplateGallery compact boards={[]} board={null} onBoard={() => undefined} use={use} />
    </aside>
  );
}

function Fill({
  docId,
  boards,
  saved,
  live,
  onFilled,
  undoable,
  onUndo,
}: {
  docId: string;
  boards: ReturnType<typeof useBoards>;
  saved: boolean;
  live: boolean;
  onFilled: (r: CanvasSlotFillResult) => void;
  undoable: boolean;
  onUndo: () => void;
}) {
  const [board, setBoard] = useState('');
  const [plan, setPlan] = useState<CanvasSlotFillResult | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');

  const ask = async (id: string, apply: boolean) => {
    setBusy(true);
    setNote('');
    const r = await fillFromBoard(docId, id, apply);
    setBusy(false);
    if (!r.ok) {
      setPlan(null);
      return setNote(r.code === 'CANVAS_VERSION_CONFLICT' ? C.fillChanged : C.fillFailed);
    }
    if (!apply) return setPlan(r.data);
    setPlan(null);
    if (!r.data.result) return setNote(C.fillNone);
    onFilled(r.data);
    setDone(true);
  };

  return (
    <section className={styles.fill} aria-label={C.fill}>
      <h3 className={styles.cardTitle}>{C.fill}</h3>
      {live ? (
        <p className={canvas.muted}>{C.fillLive}</p>
      ) : done && undoable ? (
        <div role="status">
          <p>{C.filled}</p>
          <div className={styles.actions}>
            <Button onClick={() => setDone(false)}>{C.keep}</Button>
            <Button
              variant="secondary"
              onClick={() => {
                onUndo();
                setDone(false);
                setBoard('');
              }}
            >
              {C.undo}
            </Button>
          </div>
        </div>
      ) : boards?.length === 0 ? (
        <p className={canvas.muted}>{C.noBoards}</p>
      ) : (
        <>
          <label className={styles.field}>
            <span>{C.board}</span>
            <select
              value={board}
              disabled={!boards || busy || !saved}
              onChange={(e) => {
                setBoard(e.target.value);
                setPlan(null);
                if (e.target.value) void ask(e.target.value, false);
              }}
            >
              <option value="">{C.chooseBoard}</option>
              {(boards ?? []).map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </label>
          {!saved ? <p className={canvas.muted}>{C.savingFirst}</p> : null}
          <div role="status">
            {plan ? (
              <p>
                {plan.assignments.length
                  ? C.willFill(plan.assignments.length, plan.slots_left)
                  : C.fillNone}
              </p>
            ) : null}
            {note ? <p>{note}</p> : null}
          </div>
          {plan?.assignments.length ? (
            <Button disabled={busy || !saved} onClick={() => void ask(board, true)}>
              {C.fillDo}
            </Button>
          ) : null}
        </>
      )}
    </section>
  );
}

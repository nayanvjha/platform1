'use client';

import type { CanvasSlotFillResult, CanvasTemplate } from '@tatva/contracts';
import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/Button';
import { fillFromBoard } from '../canvas-client';
import { TemplateGallery } from './TemplateGallery';
import { useBoards } from './use-boards';
import canvas from '../canvas.module.css';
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
    <aside className={styles.panel} aria-label="Templates" data-testid="templates-panel">
      <div className={canvas.panelHead}>
        <h2 className={canvas.panelTitle}>Templates</h2>
        <button type="button" className={canvas.textButton} onClick={onClose}>
          Close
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
        Browse all templates
      </Link>
      <TemplateGallery compact boards={[]} board={null} onBoard={() => undefined} use={use} />
    </aside>
  );
}

const items = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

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
      return setNote(
        r.code === 'CANVAS_VERSION_CONFLICT'
          ? 'This canvas changed while you were choosing. Pick the board again.'
          : 'That did not work. Your canvas is as it was. Try again.',
      );
    }
    if (!apply) return setPlan(r.data);
    setPlan(null);
    if (!r.data.result) return setNote('Nothing on that board fits an empty place.');
    onFilled(r.data);
    setDone(true);
  };

  return (
    <section className={styles.fill} aria-label="Fill from a board">
      <h3 className={styles.cardTitle}>Fill from a board</h3>
      {live ? (
        <p className={canvas.muted}>
          Filling is not available where live editing is on. Use Add instead.
        </p>
      ) : done && undoable ? (
        <div role="status">
          <p>Filled from your board.</p>
          <div className={styles.actions}>
            <Button onClick={() => setDone(false)}>Keep</Button>
            <Button
              variant="secondary"
              onClick={() => {
                onUndo();
                setDone(false);
                setBoard('');
              }}
            >
              Undo
            </Button>
          </div>
        </div>
      ) : boards?.length === 0 ? (
        <p className={canvas.muted}>You have no boards yet.</p>
      ) : (
        <>
          <label className={styles.field}>
            <span>Board</span>
            <select
              value={board}
              disabled={!boards || busy || !saved}
              onChange={(e) => {
                setBoard(e.target.value);
                setPlan(null);
                if (e.target.value) void ask(e.target.value, false);
              }}
            >
              <option value="">Choose a board</option>
              {(boards ?? []).map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </label>
          {!saved ? <p className={canvas.muted}>Saving your changes first.</p> : null}
          <div role="status">
            {plan ? (
              <p>
                {plan.assignments.length
                  ? `${items(plan.assignments.length, 'place', 'places')} will be filled${
                      plan.slots_left
                        ? ` and ${plan.slots_left} will stay ${plan.slots_left === 1 ? 'as it is' : 'as they are'}`
                        : ''
                    }. Nothing has changed yet.`
                  : 'Nothing on that board fits an empty place.'}
              </p>
            ) : null}
            {note ? <p>{note}</p> : null}
          </div>
          {plan?.assignments.length ? (
            <Button disabled={busy || !saved} onClick={() => void ask(board, true)}>
              Fill from board
            </Button>
          ) : null}
        </>
      )}
    </section>
  );
}

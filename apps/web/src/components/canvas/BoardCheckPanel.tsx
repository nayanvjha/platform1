'use client';

import {
  BOARD_CHECK_WORDS as WORDS,
  boardCheckedLine,
  boardFindingText,
  boardGroups,
  boardNotCountedLine,
  RoomType,
  type BoardCheckResult,
} from '@tatva/contracts';
import { ROOM_LABEL } from '@tatva/core';
import { useCallback, useEffect, useRef, useState } from 'react';
import { checkBoard } from './canvas-client';
import styles from './canvas.module.css';

type State =
  | { phase: 'checking' }
  | { phase: 'failed'; offline: boolean }
  | { phase: 'done'; result: BoardCheckResult };

/**
 * SMC-09: Check this board. The findings come from code on the server; this panel only lists them.
 * Choosing one selects its items on the canvas. Nothing here moves, changes or scores anything.
 */
export function BoardCheckPanel({
  docId,
  onSelect,
  onClose,
  onReplace,
}: {
  docId: string;
  onSelect: (ids: string[]) => void;
  onClose: () => void;
  /** Opens the catalogue tab of the add panel; absent for someone who cannot add. */
  onReplace?: () => void;
}) {
  const [state, setState] = useState<State>({ phase: 'checking' });
  const [room, setRoom] = useState<RoomType | ''>('');
  // Only the latest check may answer: choosing a room while one runs starts another.
  const turn = useRef(0);

  const load = useCallback(
    async (chosen: RoomType | '') => {
      const mine = ++turn.current;
      const r = await checkBoard(docId, chosen ? { room_type: chosen } : {});
      if (mine !== turn.current) return;
      setState(
        r.ok ? { phase: 'done', result: r.data } : { phase: 'failed', offline: !navigator.onLine },
      );
    },
    [docId],
  );
  useEffect(() => {
    // The first check runs when the panel opens; every state change lands after the answer.
    void load('');
    return () => {
      turn.current += 1;
    };
  }, [load]);

  const run = (chosen: RoomType | '') => {
    setState({ phase: 'checking' });
    void load(chosen);
  };
  const result = state.phase === 'done' ? state.result : null;
  const groups = result ? boardGroups(result.findings) : [];
  const notCounted =
    result?.checked.includes('essentials') === true
      ? boardNotCountedLine(result.not_counted)
      : null;

  return (
    <aside
      className={`${styles.outline} ${styles.checkPanel}`}
      aria-label={WORDS.title}
      aria-busy={state.phase === 'checking'}
      data-testid="check-panel"
    >
      <div className={styles.panelHead}>
        <h2 className={styles.panelTitle}>{WORDS.title}</h2>
        <button type="button" className={styles.textButton} onClick={onClose}>
          Close
        </button>
      </div>
      <p className={styles.muted}>{WORDS.intro}</p>
      <div className={styles.checkForm}>
        <label className={styles.checkRoom}>
          {WORDS.room}
          <select
            value={room || (result?.room_type ?? '')}
            onChange={(e) => {
              const next = RoomType.safeParse(e.currentTarget.value);
              if (!next.success) return;
              setRoom(next.data);
              run(next.data);
            }}
            data-testid="check-room"
          >
            <option value="" disabled>
              {WORDS.chooseRoom}
            </option>
            {RoomType.options.map((r) => (
              <option key={r} value={r}>
                {ROOM_LABEL[r]}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          className={styles.textButton}
          onClick={() => run(room)}
          disabled={state.phase === 'checking'}
          data-testid="check-again"
        >
          {WORDS.again}
        </button>
      </div>
      <div aria-live="polite" data-testid="check-status">
        {state.phase === 'checking' ? <p className={styles.muted}>{WORDS.checking}</p> : null}
        {state.phase === 'failed' ? (
          <p className={styles.muted}>{state.offline ? WORDS.offline : WORDS.failed}</p>
        ) : null}
        {result && !groups.length ? <p>{WORDS.none}</p> : null}
        {result ? <p className={styles.muted}>{boardCheckedLine(result.checked)}</p> : null}
      </div>
      {result && !result.room_type ? <p className={styles.muted}>{WORDS.chooseRoom}</p> : null}
      {groups.map((g) => (
        <section key={g.kind} className={styles.checkGroup} data-kind={g.kind}>
          <h3>{g.title}</h3>
          <ul className={styles.outlineList}>
            {g.items.map((f) => (
              <li key={f.id}>
                {f.element_ids.length ? (
                  <button
                    type="button"
                    className={styles.outlineItem}
                    onClick={() => onSelect(f.element_ids)}
                  >
                    {boardFindingText(f)}
                  </button>
                ) : (
                  <p className={styles.checkPlain}>{boardFindingText(f)}</p>
                )}
              </li>
            ))}
          </ul>
          {g.kind === 'product_unavailable' && onReplace ? (
            <button
              type="button"
              className={`${styles.textButton} ${styles.checkReplace}`}
              onClick={onReplace}
            >
              {WORDS.replace}
            </button>
          ) : null}
        </section>
      ))}
      {result?.left_out ? <p className={styles.muted}>{WORDS.leftOut(result.left_out)}</p> : null}
      {notCounted ? <p className={styles.muted}>{notCounted}</p> : null}
      {result?.palette_source === 'images' && result.checked.includes('colours') ? (
        <p className={styles.muted}>{WORDS.stricter}</p>
      ) : null}
    </aside>
  );
}

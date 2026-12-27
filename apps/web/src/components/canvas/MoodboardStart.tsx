'use client';

import {
  HomeProjectDetail,
  type MoodboardBoardStub,
  type MoodboardFromBoardResult,
  type SpineProject,
} from '@tatva/contracts';
import type { IconName } from '@tatva/icons';
import { Icon } from '@tatva/icons/web';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { memberFetch } from '@/lib/member-api';
import { createDocument, moodboardFromBoard } from './canvas-client';
import styles from './moodboard-start.module.css';

type Skipped = MoodboardFromBoardResult['skipped'];

/** The words of "New moodboard" on the web; the same as the phone's (MB-01 FR-6). */
export const START = {
  title: 'New moodboard',
  close: 'Close',
  savingTo: 'Saving to',
  blank: 'Blank',
  blankLine: 'An empty page to fill with photos, colours and notes.',
  template: 'From a template',
  templateLine: 'Start from a laid-out page for your room and look.',
  board: 'From a board',
  boardLine: 'Lay out the ideas you saved on a board.',
  withAi: 'With Tatva AI',
  withAiLine: 'Tell Tatva AI the room and pick some saves. It suggests, you choose.',
  helper: 'You can change everything later.',
  making: 'Making your moodboard',
  preparing: 'Preparing your moodboard',
  failed: 'The moodboard was not made. Try again.',
  back: 'Back',
  noBoards: 'Every board is already a moodboard. Save ideas to a new board first.',
  noProject: 'A moodboard is kept with the home it is for. Give that home a name to begin.',
  homeName: 'Name of the home',
  homeDefault: 'My home',
  homeContinue: 'Continue',
  homeFailed: 'The home was not saved. Try again.',
  kindsTitle: 'What is the difference?',
  kinds: [
    ['Board', 'a list of ideas you saved.'],
    ['Moodboard', 'a page where you lay out pictures, colours and notes for a room.'],
    ['Template', 'a page already laid out, with places for your own pictures.'],
  ],
} as const;

const items = (n: number) => `${n} item${n === 1 ? '' : 's'}`;

/** MB-01 FR-4: how many items of the board were left behind, and which. */
export function LeftBehind({ skipped, onOpen }: { skipped: Skipped; onOpen: () => void }) {
  const why = { item_gone: 'removed from the board earlier', unavailable: 'no longer available' };
  return (
    <div className={styles.body} data-testid="moodboard-left-behind">
      <p role="status">{`${items(skipped.length)} could not be carried over`}</p>
      <details>
        <summary>See which</summary>
        <ul>
          {skipped.map((s) => (
            <li key={s.placement_id}>{`${s.title ?? 'An item with no name'}: ${why[s.reason]}`}</li>
          ))}
        </ul>
      </details>
      <button type="button" className={styles.main} onClick={onOpen}>
        Open it
      </button>
    </div>
  );
}

/**
 * MB-01 SCR-20 on the web: where the moodboard will be saved, then Blank, From a template (only when
 * templates are on), From a board and With Tatva AI (MB-08, only while it is on). A member with no home project names one here first (W0.03). The
 * browser's own dialog keeps the focus inside, closes on Escape and gives the focus back.
 */
export function MoodboardStart({
  projects,
  chosen,
  setChosen,
  boards,
  templates,
  assist = false,
  onClose,
}: {
  projects: SpineProject[] | null;
  chosen: string | null;
  setChosen: (id: string) => void;
  boards: readonly MoodboardBoardStub[];
  templates: boolean;
  /** MB-08: `mvx_moodboard_assist` is on. */
  assist?: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const box = useRef<HTMLDialogElement>(null);
  const [step, setStep] = useState<'start' | 'board'>('start');
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [name, setName] = useState<string>(START.homeDefault);
  const [home, setHome] = useState<string | null>(null);
  const [left, setLeft] = useState<{ id: string; skipped: Skipped } | null>(null);
  useEffect(() => {
    const d = box.current;
    if (d && !d.open) d.showModal();
  }, []);
  const target = chosen ?? home;
  const go = (id: string) => router.push(`/canvas/${id}`);

  /** `ai`: the same new page, opened on the Tatva AI brief. Nothing is asked of Tatva AI yet. */
  const blank = async (ai = false) => {
    if (!target || busy) return;
    setBusy(ai ? 'assist' : 'blank');
    setProblem(null);
    const r = await createDocument('Untitled moodboard', target);
    setBusy(null);
    if (r.ok) router.push(`/canvas/${r.data.id}${ai ? '?do=assist' : ''}`);
    else setProblem(START.failed);
  };
  const fromBoard = async (id: string) => {
    if (busy) return;
    setBusy(id);
    setProblem(null);
    const r = await moodboardFromBoard(id);
    setBusy(null);
    if (!r.ok) setProblem(START.failed);
    else if (r.data.skipped.length) setLeft({ id: r.data.document_id, skipped: r.data.skipped });
    else go(r.data.document_id);
  };
  const nameHome = async () => {
    if (!name.trim() || busy) return;
    setBusy('home');
    setProblem(null);
    const r = await memberFetch('/home-projects', HomeProjectDetail, {
      method: 'POST',
      body: { name: name.trim() },
    });
    setBusy(null);
    if (r.ok) setHome(r.data.id);
    else setProblem(START.homeFailed);
  };

  const row = (icon: IconName, label: string, line: string, onPick: () => void, off = false) => (
    <button type="button" className={styles.row} disabled={off} onClick={onPick}>
      <Icon name={icon} size={24} />
      <span>
        <strong>{label}</strong>
        <span className={styles.line}>{line}</span>
      </span>
    </button>
  );

  return (
    <dialog
      ref={box}
      className={styles.sheet}
      aria-labelledby="moodboard-start-title"
      data-testid="moodboard-start"
      onClose={onClose}
    >
      <div className={styles.head}>
        <h2 id="moodboard-start-title">{START.title}</h2>
        <button type="button" className={styles.quiet} onClick={() => box.current?.close()}>
          {START.close}
        </button>
      </div>
      {problem ? <p role="alert">{problem}</p> : null}
      {left ? (
        <LeftBehind skipped={left.skipped} onOpen={() => go(left.id)} />
      ) : step === 'board' ? (
        <div className={styles.body}>
          {boards.length === 0 ? <p className={styles.line}>{START.noBoards}</p> : null}
          {boards.map((b) => (
            <div key={b.board_id}>
              {row(
                'dashboard',
                busy === b.board_id ? START.preparing : b.title,
                items(b.item_count),
                () => void fromBoard(b.board_id),
                busy !== null,
              )}
            </div>
          ))}
          <button type="button" className={styles.quiet} onClick={() => setStep('start')}>
            {START.back}
          </button>
        </div>
      ) : projects === null ? (
        <p role="status" className={styles.line}>
          Loading projects
        </p>
      ) : (
        <div className={styles.body}>
          {projects.length === 0 && !home ? (
            <form
              className={styles.body}
              onSubmit={(e) => {
                e.preventDefault();
                void nameHome();
              }}
            >
              <p>{START.noProject}</p>
              <label htmlFor="moodboard-home">{START.homeName}</label>
              <input
                id="moodboard-home"
                className={styles.input}
                value={name}
                maxLength={80}
                onChange={(e) => setName(e.target.value)}
              />
              <button
                type="submit"
                className={styles.main}
                disabled={!name.trim() || busy !== null}
              >
                {START.homeContinue}
              </button>
            </form>
          ) : (
            <>
              {projects.length === 0 ? (
                <p>{`${START.savingTo}: ${name.trim()}`}</p>
              ) : (
                <label className={styles.saving}>
                  {`${START.savingTo}:`}
                  <select
                    className={styles.input}
                    value={chosen ?? ''}
                    onChange={(e) => setChosen(e.currentTarget.value)}
                  >
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {row(
                'add',
                busy === 'blank' ? START.making : START.blank,
                START.blankLine,
                () => void blank(),
                busy !== null,
              )}
              {templates
                ? row('view-grid', START.template, START.templateLine, () =>
                    router.push(`/canvas/templates${target ? `?project=${target}` : ''}`),
                  )
                : null}
            </>
          )}
          {/* A board's moodboard needs no project: it goes where its board is. */}
          {row('dashboard', START.board, START.boardLine, () => setStep('board'), busy !== null)}
          {assist && target
            ? row(
                'ai',
                busy === 'assist' ? START.making : START.withAi,
                START.withAiLine,
                () => void blank(true),
                busy !== null,
              )
            : null}
          <p className={styles.line}>{START.helper}</p>
          <details>
            <summary>{START.kindsTitle}</summary>
            <ul>
              {START.kinds.map(([kind, line]) => (
                <li key={kind}>
                  <strong>{kind}</strong>: {line}
                </li>
              ))}
            </ul>
          </details>
        </div>
      )}
    </dialog>
  );
}

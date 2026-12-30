'use client';

/*
 * Stage indicator (02-SCREEN-SPECS 4.1, 05-DESIGN-SYSTEM 9): one line over the canvas, driven only by
 * `WorkspaceRun.stage`, `concept` and `of` (for example "Making concept 2 of 3"), announced politely.
 * No percentage, no timer, no time-based animation: the line changes only when the server's stage
 * does. The dot row is static: one dot per concept asked, filled for each concept that arrived.
 */

import { AI_USAGE_COPY, type WorkspaceRun } from '@tatva/contracts';
import { useState } from 'react';
import {
  askedConcepts,
  isActiveRun,
  madeConcepts,
  runView,
  stageLine,
  tryingAgain,
} from './workspace-model';
import styles from './workspace.module.css';

/** AI-10 (`mvx_ai_allowance`): the plain stage words, the usual time and Cancel. */
export interface StageProgress {
  /** Null until the server has enough runs to say. */
  typicalSeconds: number | null;
  /** Asks the server to stop the run; true when it agreed. */
  onCancel: (() => Promise<boolean>) | null;
}

/** FR-8: one plain line for each stage; a run of several keeps "Making concept 2 of 3". */
export function progressLine(run: WorkspaceRun): string {
  const v = runView(run);
  if (tryingAgain(run) || (v === 'generating' && run.of && run.of > 1)) return stageLine(run);
  return v in AI_USAGE_COPY.stages
    ? AI_USAGE_COPY.stages[v as keyof typeof AI_USAGE_COPY.stages]
    : stageLine(run);
}
/** Cancel works until the picture is being saved. */
export const canCancelRun = (run: WorkspaceRun) =>
  ['queued', 'preparing_brief', 'generating', 'checking', 'partial'].includes(runView(run));

function CancelRun({ onCancel }: { onCancel: () => Promise<boolean> }) {
  const [state, setState] = useState<'idle' | 'asking' | 'asked' | 'failed'>('idle');
  const busy = state === 'asking' || state === 'asked';
  return (
    <>
      <button
        type="button"
        className={styles.iconButton}
        disabled={busy}
        data-stage-cancel=""
        onClick={() => {
          setState('asking');
          void onCancel().then((ok) => setState(ok ? 'asked' : 'failed'));
        }}
      >
        {busy ? AI_USAGE_COPY.cancelling : AI_USAGE_COPY.cancel}
      </button>
      {state === 'failed' ? <p className={styles.meta}>{AI_USAGE_COPY.cancelFailed}</p> : null}
    </>
  );
}

export function StageIndicator({
  run,
  note,
  progress,
}: {
  run: WorkspaceRun;
  note?: string | null;
  /** Absent while `mvx_ai_allowance` is off. */
  progress?: StageProgress;
}) {
  const made = madeConcepts(run).length;
  const asked = askedConcepts(run);
  return (
    <div className={styles.stagePanel} role="status" aria-live="polite" data-stage={run.stage}>
      <p>{progress ? progressLine(run) : stageLine(run)}</p>
      {progress?.typicalSeconds && isActiveRun(run) ? (
        <p className={styles.meta}>{AI_USAGE_COPY.typical(progress.typicalSeconds)}</p>
      ) : null}
      {note ? <p className={styles.meta}>{note}</p> : null}
      {asked > 1 ? (
        <ul className={styles.dots} aria-hidden="true">
          {Array.from({ length: asked }, (_, i) => (
            <li key={i} className={`${styles.dot} ${i < made ? styles.dotDone : ''}`} />
          ))}
        </ul>
      ) : null}
      {progress?.onCancel && isActiveRun(run) && canCancelRun(run) ? (
        <CancelRun key={run.run_id} onCancel={progress.onCancel} />
      ) : null}
    </div>
  );
}

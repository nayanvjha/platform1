'use client';

/*
 * AI-02 FR-6: a run whose designs were all held back because they changed the room. It says what
 * changed and that nothing was used, then what to do next. "Why was this not shown?" opens two
 * plain lines about the check. The picture itself is never shown.
 */

import { AI_GATE_COPY, heldLine, type WorkspaceRun } from '@tatva/contracts';
import { Icon } from '@tatva/icons/web';
import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { t } from './workspace-copy';
import styles from './workspace.module.css';

export function HeldDesign({
  run,
  disabled,
  onTryAgain,
  onChangeStays,
}: {
  run: Pick<WorkspaceRun, 'held_count' | 'held_reason' | 'use_returned'>;
  /** Making a design is not possible now (offline, none left): the Generate footer says why. */
  disabled: boolean;
  onTryAgain: () => void;
  onChangeStays: () => void;
}) {
  const [why, setWhy] = useState(false);
  return (
    <div className={styles.stagePanel} data-stage="held">
      <p className={styles.heldLine} role="alert">
        <Icon name="status-attention" px={20} />
        <span>{heldLine(run)}</span>
      </p>
      <div className={styles.heldActions}>
        <Button disabled={disabled} onClick={onTryAgain}>
          {AI_GATE_COPY.tryAgain}
        </Button>
        <Button variant="secondary" onClick={onChangeStays}>
          {AI_GATE_COPY.changeStays}
        </Button>
        <button type="button" className={styles.linkButton} onClick={() => setWhy(true)}>
          {AI_GATE_COPY.why}
        </button>
      </div>
      <Dialog
        open={why}
        title={AI_GATE_COPY.why}
        body={AI_GATE_COPY.whyHow}
        confirmLabel={t('ws.refs.note_ok')}
        onConfirm={() => setWhy(false)}
        onClose={() => setWhy(false)}
      >
        <p>{AI_GATE_COPY.whyWhat[run.held_reason ?? 'layout_changed']}</p>
      </Dialog>
    </div>
  );
}

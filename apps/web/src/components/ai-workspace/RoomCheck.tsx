/*
 * AI-02 FR-7: whether a design kept the room, in words with an icon and never a score. A small chip
 * on each picture of the strip, and a few lines for the chosen one. Nothing renders when the server
 * says nothing (the check is off).
 */

import { AI_GATE_COPY, type ConceptPreservation, type GateVerdict } from '@tatva/contracts';
import { Icon, type IconName } from '@tatva/icons/web';
import styles from './workspace.module.css';

const ICON: Record<GateVerdict, IconName> = {
  kept: 'status-success',
  drifted: 'status-attention',
  unreadable: 'status-info',
};

export function RoomChip({ verdict }: { verdict: GateVerdict }) {
  return (
    <span className={styles.badge} data-room={verdict}>
      <Icon name={ICON[verdict]} px={14} />
      {AI_GATE_COPY.chip[verdict]}
    </span>
  );
}

/**
 * The chosen design: what was found and what was compared. Only a drifted design that is shown can say
 * the check hid nothing: beside one not checked, another design may have been held.
 */
export function RoomVerdict({ check }: { check: ConceptPreservation | null | undefined }) {
  if (!check) return null;
  const names = check.checked.map((k) => AI_GATE_COPY.checkNames[k]).join(', ');
  return (
    <div className={styles.roomCheck} data-room-verdict={check.verdict}>
      <p>
        <Icon name={ICON[check.verdict]} px={16} />
        {AI_GATE_COPY.panel[check.verdict]}
      </p>
      {names ? <p className={styles.meta}>{AI_GATE_COPY.compared(names)}</p> : null}
      {check.verdict === 'drifted' ? (
        <p className={styles.meta}>{AI_GATE_COPY.reportOnly}</p>
      ) : null}
    </div>
  );
}

'use client';

/*
 * AI-03 (FR-3, FR-6, FR-7; `mvx_ai_looks`): colour mood, budget feel and Vastu guidance on the Look
 * step of "Redesign my room", the phone's three one-line rows. Each opens in place with the same
 * choices as the settings of a design. A budget feel is a word, never an amount, and the wall's
 * direction is asked, never guessed.
 */

import {
  budgetFeelWord,
  LOOK_OPTION_COPY as COPY,
  moodWord,
  vastuWord,
  VASTU_INTERPRETATIONS_NOTE,
  type WorkspaceBudgetBand,
  type WorkspaceSettings,
  type WorkspaceVastu,
} from '@tatva/contracts';
import { useEffect, useRef, type ReactNode } from 'react';
import { VastuSection } from './FineTuneMemory';
import { BudgetFeel, VastuFacing, type RoomOptionsControl } from './Looks';
import { RadioGroup } from './RadioGroup';
import { MOOD } from './SettingsPanel';
import styles from './workspace.module.css';

type Band = WorkspaceBudgetBand | null;

/**
 * The saved budget feel is read after the steps are drawn. What a room preset (or a guest's choice)
 * asks for waits for that answer, so a feel saved earlier is never written over.
 */
export function useBandWhenRead(control: RoomOptionsControl | null) {
  const want = useRef<((current: Band) => Band) | null>(null);
  const settle = () => {
    if (!control?.options || control.saving || !want.current) return;
    const next = want.current(control.options.budget_band);
    want.current = null;
    if (next) control.setBand(next);
  };
  useEffect(settle);
  return (pick: (current: Band) => Band) => {
    want.current = pick;
    settle();
  };
}

/** A guest's budget feel, held in this tab: the same control, with nothing to save it to yet. */
export const guestRoomOptions = (
  band: Band,
  setBand: (band: Band) => void,
): RoomOptionsControl => ({
  options: { budget_band: band, wall_facing: null, vastu: null },
  saving: false,
  failed: false,
  setBand,
  setFacing: () => undefined,
});

function Row({
  id,
  label,
  value,
  children,
}: {
  id: string;
  label: string;
  value: string;
  children: ReactNode;
}) {
  return (
    <details className={styles.lookOption} data-look-option={id}>
      <summary>
        <span className={styles.label}>{label}</span>
        <span className={styles.help}>{value}</span>
      </summary>
      <div className={styles.lookOptionBody}>{children}</div>
    </details>
  );
}

export function LookOptions({
  draft,
  onChange,
  disabled,
  room,
  guest,
  vastu,
}: {
  draft: WorkspaceSettings;
  onChange: (next: WorkspaceSettings) => void;
  disabled: boolean;
  /** The design's budget feel and wall direction; the budget row waits until they are read. */
  room: RoomOptionsControl | null;
  /** Signed out there is no design yet, so no direction and no guidance lines. */
  guest: boolean;
  /** `project.vastu`; null while it is being saved. */
  vastu: WorkspaceVastu | null;
}) {
  const on = draft.vastu === 'on';
  return (
    <div data-look-options="">
      <Row id="mood" label={COPY.mood} value={moodWord(draft)}>
        <RadioGroup
          label={COPY.mood}
          choices={MOOD}
          value={draft.colour_mood ?? 'auto'}
          onChange={(colour_mood) => onChange({ ...draft, colour_mood })}
          disabled={disabled}
        />
      </Row>
      {room?.options ? (
        <Row id="budget" label={COPY.budget} value={budgetFeelWord(room.options.budget_band)}>
          <BudgetFeel control={room} disabled={disabled} />
        </Row>
      ) : null}
      <Row id="vastu" label={COPY.vastu} value={vastuWord(draft)}>
        <VastuSection
          on={on}
          vastu={vastu}
          onChange={(next) => onChange({ ...draft, vastu: next ? 'on' : 'off' })}
          disabled={disabled}
          panel={!guest}
          guided={room?.options?.vastu}
          facing={room?.options ? <VastuFacing control={room} disabled={disabled} /> : null}
        />
        {on && guest ? <p className={styles.help}>{COPY.vastuLater}</p> : null}
        {on && !guest && vastu && room?.options ? null : (
          <p className={styles.meta} data-vastu-note="">
            {VASTU_INTERPRETATIONS_NOTE}
          </p>
        )}
      </Row>
    </div>
  );
}

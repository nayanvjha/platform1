'use client';

import type { PlanScene } from '@tatva/contracts';
import { type CaptureRequirementKey, type CaptureState, captureRequirements } from '@tatva/design';
import styles from './spatial-index.module.css';

/**
 * SI-003 (client): the confirm-geometry checklist for an uploaded plan. It lists what the plan needs
 * before it can be scored (`captureRequirements`), with the four user confirmations as toggles. Two
 * requirements are read from the plan itself and cannot be ticked here: whether it has rooms, and
 * whether north is set (set north with the plan tools). When every requirement is met, the Spatial
 * section scores the plan. Nothing is scored until then (D-SI-05): an uploaded plan has no reliable
 * measurement, and a guessed score would be dishonest.
 */

const TOGGLE_KEY: Partial<Record<CaptureRequirementKey, keyof CaptureState>> = {
  scale_set: 'scaleSet',
  boundaries_confirmed: 'boundariesConfirmed',
  room_types_confirmed: 'roomTypesConfirmed',
  entrance_confirmed: 'entranceConfirmed',
};

export function SpatialCaptureConfirm({
  scene,
  state,
  onChange,
  scaleGate = false,
  onSetScale,
}: {
  scene: PlanScene;
  state: CaptureState;
  onChange: (next: CaptureState) => void;
  /** PS-02: the scale comes from a typed length only, so its row is words, never a checkbox. */
  scaleGate?: boolean;
  /** PS-02: opens the calibrate tool. */
  onSetScale?: () => void;
}) {
  const requirements = captureRequirements(scene, state, { scaleGate });
  const remaining = requirements.filter((r) => !r.met).length;
  return (
    <section className={styles.panel} aria-label="Confirm the uploaded plan">
      <div>
        <h3 className={styles.sectionTitle}>Confirm the plan before scoring</h3>
        <p className={styles.lead}>
          This plan was read from your upload. Confirm a few things so the score is honest, not a
          guess. {remaining > 0 ? `${remaining} left.` : 'All set. The score is below.'}
        </p>
      </div>
      <ul className={styles.list}>
        {requirements.map((r) => {
          const toggle = TOGGLE_KEY[r.key];
          if (scaleGate && r.key === 'scale_set')
            return (
              <li key={r.key} className={styles.compactPillar} data-testid="si-capture-req">
                <span className={styles.where} data-testid="si-scale-row">
                  {!r.met
                    ? 'Not scaled yet'
                    : scene.levels.some((l) => l.underlay)
                      ? 'Scale set from a length you typed'
                      : 'Drawn to size, no picture to scale'}
                </span>
                {!r.met && onSetScale ? (
                  <button type="button" className={styles.showBtn} onClick={onSetScale}>
                    Set the scale
                  </button>
                ) : null}
              </li>
            );
          return (
            <li key={r.key} className={styles.compactPillar} data-testid="si-capture-req">
              {toggle ? (
                <label className={styles.where}>
                  <input
                    type="checkbox"
                    checked={r.met}
                    onChange={(e) => onChange({ ...state, [toggle]: e.target.checked })}
                  />
                  {r.label}
                </label>
              ) : (
                <span className={styles.where}>
                  {r.met ? '✓' : '•'} {r.label}
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

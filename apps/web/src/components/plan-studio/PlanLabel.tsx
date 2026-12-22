'use client';

import { planLabel, type PlanScene } from '@tatva/contracts';
import { scaleKnown } from '@tatva/design';
import styles from './studio.module.css';

/**
 * PS-05 (FR-8): the honest label of one plan version: the level words, their one line, the version
 * and what Tatva checks do not cover. Read from the stored scene, whatever the scale gate says.
 */
export function PlanLabel({
  scene,
  status,
  version,
}: {
  scene: PlanScene;
  status: string;
  version?: number | null;
}) {
  const l = planLabel({ planStatus: status, scaleKnown: scaleKnown(scene), version });
  return (
    <div data-testid="plan-label" data-output-level={l.output_level}>
      <p>
        <span className={styles.badge}>{l.label}</span>
      </p>
      <p className={styles.caption}>{l.hint}</p>
      {l.sizes ? <p className={styles.caption}>{l.sizes}</p> : null}
      <p className={styles.caption}>{[l.version, l.notChecked].filter(Boolean).join(' ')}</p>
    </div>
  );
}

'use client';

import { PLAN_GATE_COPY, type PlanGateRefusal } from '@tatva/contracts';
import styles from '../studio.module.css';

/**
 * PS-05 (FR-5, section 6): what a refused step says when the plan version has an error: at most 5
 * blockers in the findings' own words, how many more, where to fix them and what Tatva checks do
 * not cover. Shown in words, never as a disabled button that hides the reason.
 */
export function GateRefusal({ refusal }: { refusal: PlanGateRefusal }) {
  return (
    <div className={styles.notice} role="alert" data-testid="gate-refusal">
      <strong>{PLAN_GATE_COPY.title}</strong>
      <p>{PLAN_GATE_COPY.intro(refusal.version)}</p>
      <ul>
        {refusal.blockers.slice(0, 5).map((b) => (
          <li key={`${b.rule_id}:${b.element_ids.join(',')}`}>{b.message}</li>
        ))}
      </ul>
      {refusal.more > 0 ? <p>{PLAN_GATE_COPY.more(refusal.more)}</p> : null}
      <p>{PLAN_GATE_COPY.next}</p>
      <p>{PLAN_GATE_COPY.scope}</p>
    </div>
  );
}

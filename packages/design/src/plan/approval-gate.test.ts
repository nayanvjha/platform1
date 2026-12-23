import type { PlanFinding } from '@tatva/contracts';
import { describe, expect, it } from 'vitest';
import { PLAN_GATE_MAX_BLOCKERS, planGate, planGateRefusal } from './approval-gate';
import { goldenPlanFixtures } from './baseline/plan-fixtures';
import { BENCHMARK_HOME } from './benchmark-home';
import { gridPlanOf } from './robustness/arbitraries';
import { validatePlan } from './validate';

/** PS-05 (FR-2, FR-5, PS-Q4): a plan with an error finding cannot move forward, 100%. */
const f = (
  rule_id: string,
  severity: PlanFinding['severity'],
  ids: string[] = ['w1'],
): PlanFinding => ({
  rule_id,
  severity,
  basis: 'geometric',
  message: `${rule_id} message`,
  element_ids: ids,
  source: null,
});

describe('planGate (PS-05)', () => {
  it('open with no findings, and with warnings and notes only', () => {
    expect(planGate([]).open).toBe(true);
    expect(planGate([f('PL-A', 'warning'), f('PL-B', 'info')]).open).toBe(true);
    expect(planGateRefusal(planGate([f('PL-A', 'warning')]))).toBeNull();
  });

  it('closed by any error; blockers are the errors only, sorted by rule id then key', () => {
    const g = planGate([
      f('PL-Z', 'error'),
      f('PL-A', 'warning'),
      f('PL-B', 'error', ['w2']),
      f('PL-B', 'error', ['w1']),
    ]);
    expect(g.open).toBe(false);
    expect(g.blockers.map((b) => `${b.rule_id}:${b.element_ids[0]}`)).toEqual([
      'PL-B:w1',
      'PL-B:w2',
      'PL-Z:w1',
    ]);
    expect(g.more).toBe(0);
    expect(g.basis_note).toContain('do not cover structure, plumbing or electrical');
  });

  it('caps the list and counts the rest', () => {
    const many = Array.from({ length: PLAN_GATE_MAX_BLOCKERS + 7 }, (_, i) =>
      f(`PL-${String(i).padStart(3, '0')}`, 'error'),
    );
    const g = planGate(many);
    expect(g.blockers).toHaveLength(PLAN_GATE_MAX_BLOCKERS);
    expect(g.more).toBe(7);
  });

  it('the refusal names the first blocker in plain words', () => {
    expect(planGateRefusal(planGate([f('PL-GEO-01', 'error')]))).toBe(
      'This plan has an error to fix first: PL-GEO-01 message. Fix it in Checks, save, then try again.',
    );
  });

  it('is the same answer whatever order the findings come in (deterministic)', () => {
    const list = [f('PL-C', 'error', ['b']), f('PL-A', 'error', ['z']), f('PL-A', 'error', ['a'])];
    expect(planGate(list)).toEqual(planGate([...list].reverse()));
  });

  it('agrees with the benchmark home: open exactly when the engine finds no error', () => {
    const findings = validatePlan(BENCHMARK_HOME);
    expect(planGate(findings).open).toBe(!findings.some((x) => x.severity === 'error'));
  });

  it('AC-2: the golden and floor plans, 20 and more: only one with an error is refused', () => {
    const plans = [
      ...goldenPlanFixtures().map((g) => g.scene),
      ...Array.from({ length: 10 }, (_, i) =>
        gridPlanOf({
          widths: Array.from({ length: 1 + (i % 4) }, () => 3_000 + i * 100),
          heights: [3_500, 4_000],
          longLines: false,
          origin: [0, 0],
        }),
      ),
    ];
    expect(plans.length).toBeGreaterThanOrEqual(20);
    let clean = 0;
    for (const p of plans) {
      const findings = validatePlan(p, undefined, { extended: true });
      const errors = findings.filter((x) => x.severity === 'error').length;
      expect(planGate(findings).open).toBe(errors === 0);
      if (errors === 0) clean++;
    }
    expect(clean).toBeGreaterThan(10);
  });
});

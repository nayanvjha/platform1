import type { PlanFinding } from '@tatva/contracts';

/**
 * PS-05 (FR-2): the one answer to "may this plan version move forward?" (ready, approved, issued
 * for construction, sent to a professional). Closed when any finding is an error. Pure: the API
 * recomputes the findings from the stored scene and passes them here, never trusting a stored or
 * client-sent count. A refusal never blocks saving, stepping back, declining or withdrawing.
 */
export interface PlanGateBlocker {
  rule_id: string;
  message: string;
  element_ids: string[];
}

export interface PlanGate {
  open: boolean;
  /** At most `PLAN_GATE_MAX_BLOCKERS`, by rule id then finding key. */
  blockers: PlanGateBlocker[];
  /** Errors beyond the listed blockers. */
  more: number;
  /** What the gate is based on, for the member and the audit line. */
  basis_note: string;
}

export const PLAN_GATE_MAX_BLOCKERS = 20;

export const PLAN_GATE_BASIS =
  "Tatva's own checks, recomputed on this version. Tatva checks do not cover structure, plumbing or electrical.";

const findingKey = (f: PlanFinding) =>
  `${f.rule_id}|${[...f.element_ids].sort().join(',')}|${f.level_id ?? ''}|${f.message}`;

export function planGate(findings: readonly PlanFinding[]): PlanGate {
  const errors = findings
    .filter((f) => f.severity === 'error')
    .map((f) => ({ f, key: findingKey(f) }))
    .sort((a, b) =>
      a.f.rule_id === b.f.rule_id
        ? a.key < b.key
          ? -1
          : a.key > b.key
            ? 1
            : 0
        : a.f.rule_id < b.f.rule_id
          ? -1
          : 1,
    );
  const listed = errors.slice(0, PLAN_GATE_MAX_BLOCKERS);
  return {
    open: errors.length === 0,
    blockers: listed.map(({ f }) => ({
      rule_id: f.rule_id,
      message: f.message,
      element_ids: [...f.element_ids],
    })),
    more: errors.length - listed.length,
    basis_note: PLAN_GATE_BASIS,
  };
}

/** PS-05 (FR-5): the member's words for a refused step, naming the first blocker. */
export function planGateRefusal(gate: PlanGate): string | null {
  const first = gate.blockers[0];
  if (gate.open || !first) return null;
  const said = first.message.trim().replace(/[.!?]?$/, '.');
  return `This plan has an error to fix first: ${said} Fix it in Checks, save, then try again.`;
}

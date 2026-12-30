import {
  CLIENT_FEATURE,
  GateReason,
  WORKSPACE_MAX_CONCEPTS,
  conceptPreservation,
  type ConceptPreservation,
  type WorkspaceRun,
} from '@tatva/contracts';
import { clientHasFeature } from '../../common/request-context';

/**
 * AI-02: what a client reads of the check that a new design kept its room. Installed builds parse a
 * run, a concept and a run code strictly, so all of it goes only to a client that says `ai_gate`;
 * the others read exactly what they read before. The numbers stay with staff for everyone.
 */
const reads = () => clientHasFeature(CLIENT_FEATURE.aiGate);

/** `IMAGE_GATE_HELD` is `CHECK_FAILED` to a client that does not know it. */
export function gateErrorCode<T extends string | null>(code: T): T | 'CHECK_FAILED' {
  return code === 'IMAGE_GATE_HELD' && !reads() ? 'CHECK_FAILED' : code;
}

type Rec = Record<string, unknown>;

/** A run's stored progress and output as `GET /ai/runs/{id}` answers them. */
export function gateRunFields(
  progress: Rec | null,
  output: Rec | null,
): { progress: Rec | null; output: Rec | null } {
  if (reads()) return { progress, output };
  const without = (v: Rec | null, key: string) =>
    v && key in v ? Object.fromEntries(Object.entries(v).filter(([k]) => k !== key)) : v;
  return { progress: without(progress, 'again'), output: without(output, 'held') };
}

/** The extra fields of one workspace run. */
export function gateWorkspaceRun(
  progress: Rec,
  output: Rec,
): Pick<WorkspaceRun, 'held_count' | 'held_reason' | 'trying_again'> {
  if (!reads()) return {};
  const held = (output.held ?? {}) as { count?: unknown; reason?: unknown };
  const count = Number.isInteger(held.count) ? Number(held.count) : 0;
  const reason = GateReason.safeParse(held.reason);
  return {
    ...(count > 0
      ? {
          held_count: Math.min(count, WORKSPACE_MAX_CONCEPTS),
          ...(reason.success ? { held_reason: reason.data } : {}),
        }
      : {}),
    ...(progress.again === true ? { trying_again: true as const } : {}),
  };
}

/** The words of one concept's stored verdict. */
export function gateConcept(stored: unknown): { preservation?: ConceptPreservation } {
  const p = reads() ? conceptPreservation(stored) : null;
  return p ? { preservation: p } : {};
}

import type { PartProposalResult } from '@tatva/contracts';

/**
 * AHS-P11.3: the Sentry signal of one `part_model` turn that ended badly. Signals only (prompt
 * section 10): the capability, the repair count (0, 1, 2), the failure class of R/20 section 6,
 * the model id and the stop reason. Never the person's words, the prompt, the spec or a question.
 *
 * Classes: `geometry` when the plan checks found geometry-class errors; `model` when the provider
 * failed or answered nothing usable; `prompt` when the answer broke the schema or the part rules;
 * `retrieval` when it named the wrong piece. A normal question (`ask_user`, `missing` and the
 * rest), a route, a proposal without geometry findings, and an operational stop (kill switch,
 * pause, budget) are not failures and send nothing; the stops already have their own events.
 */
export type PartModelFailureClass = 'geometry' | 'model' | 'prompt' | 'retrieval';

export interface PartModelSignalInput {
  result: PartProposalResult | null;
  /** The first call itself failed or was refused (no answer to check). */
  firstCallFailed: boolean;
  /**
   * Why the first call failed (`PlanAiService.call`): a policy block is the answer breaking a
   * business rule (`prompt`); anything else is the provider (`model`).
   */
  refusal?: 'blocked_policy' | 'unavailable' | null;
  /** The stored run's error code when the first call failed (`TIMED_OUT` and the like). */
  errorCode?: string | null;
  repairs: number;
  stop: string | null;
  geometryFindings: number;
  modelId: string | null;
}

export interface PartModelSignal {
  message: string;
  tags: Record<string, string>;
}

const OPERATIONAL_STOPS = new Set(['kill_switch', 'paused', 'budget']);

export function partModelFailureClass(i: PartModelSignalInput): PartModelFailureClass | null {
  if (i.stop && OPERATIONAL_STOPS.has(i.stop)) return null;
  if (i.geometryFindings > 0) return 'geometry';
  if (i.firstCallFailed) return i.refusal === 'blocked_policy' ? 'prompt' : 'model';
  const r = i.result;
  if (!r || r.kind !== 'question') return null;
  switch (r.reason) {
    case 'unavailable':
      return 'model';
    case 'validation_failed':
    case 'checks_failed':
      return 'prompt';
    case 'unknown_object':
    case 'object_mismatch':
      return 'retrieval';
    default:
      return null;
  }
}

export function partModelSignal(i: PartModelSignalInput): PartModelSignal | null {
  const cls = partModelFailureClass(i);
  if (!cls) return null;
  const repairs = Math.max(0, Math.min(2, Math.trunc(i.repairs)));
  const model = i.modelId && /^[\w.:@/-]{1,80}$/.test(i.modelId) ? i.modelId : 'unknown';
  return {
    message: `part_model turn failed: ${cls}`,
    tags: {
      capability: 'part_model',
      failure_class: cls,
      repair_count: String(repairs),
      model_id: model,
      stop: i.stop ?? 'none',
      reason: i.result?.kind === 'question' ? i.result.reason : (i.result?.kind ?? 'none'),
      error_code: i.errorCode && /^[A-Z0-9_]{1,60}$/.test(i.errorCode) ? i.errorCode : 'none',
    },
  };
}

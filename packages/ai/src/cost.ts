import type {
  AiOperation,
  AiProvider,
  StructuredRequest,
  StructuredResult,
} from '@tatva/contracts';

/**
 * The paise to record for a text or reading call that was answered: what the provider's own token
 * counts came to, or the adapter's upper estimate when it reported none. Before a call, and for a
 * call that failed without counts, use `provider.estimate()`: a cap must hold the most it can cost.
 */
export function answeredCallPaise(
  provider: AiProvider,
  op: AiOperation,
  req: StructuredRequest,
  result: StructuredResult,
): number {
  return Math.max(0, result.billed_paise ?? provider.estimate(op, req).paise);
}

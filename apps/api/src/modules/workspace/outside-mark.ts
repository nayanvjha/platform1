import { PreservationChecks, type WorkspaceEdit } from '@tatva/contracts';

/**
 * AHS-P06.7: the member's worded preservation result of an edit, read from the staff-only
 * `ai_run_outputs.checks.preservation` block; empty when there is none or it does not parse.
 */
export function outsideMark(raw: unknown): Pick<WorkspaceEdit, 'outside_mark'> {
  let c: unknown = raw;
  if (typeof raw === 'string') {
    try {
      c = JSON.parse(raw);
    } catch {
      return {};
    }
  }
  if (!c || typeof c !== 'object') return {};
  const p = PreservationChecks.safeParse((c as Record<string, unknown>).preservation);
  return p.success && p.data.outside_mark ? { outside_mark: p.data.outside_mark } : {};
}

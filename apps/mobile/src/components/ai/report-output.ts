import type { BlockReportRequest } from '@/components/safety/useBlockReport';
import { markAiRunReported } from '@/lib/ai';

/**
 * PT-10 FR-1: what the shared Report sheet needs to report one Tatva AI picture. There is nobody to
 * block and nobody to keep the report from, so both are left out. "What is wrong?" beside it only
 * says how good a design is; this goes to our team, and My Tatva AI designs then says so.
 */
export const reportAiOutput = (
  runId: string,
  outputId: string,
  title: string,
): BlockReportRequest => ({
  target: { kind: 'ai_output', first: '', title },
  report: { target_type: 'ai_output', target_id: outputId },
  promise: null,
  onDone: () => markAiRunReported(runId),
});

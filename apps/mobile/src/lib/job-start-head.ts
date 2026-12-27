/**
 * What the homeowner has just agreed, kept for the "Your job has started" page while its own read is
 * on the way (INT-06): the amount came back with the acceptance, so the page need not wait to say it.
 * Only the last acceptance, only in memory, and used once the job's id matches.
 */
export type JobStartHead = { quoteNumber: string | null; version: number; total: string };

let kept: { jobId: string; head: JobStartHead } | null = null;

export const jobStartHead = {
  keep: (jobId: string, head: JobStartHead) => {
    kept = { jobId, head };
  },
  of: (jobId: string): JobStartHead | null => (kept?.jobId === jobId ? kept.head : null),
  clear: () => {
    kept = null;
  },
};

import { z } from './zod';

const count = z.number().int().min(0);

/**
 * SMC-26 (S-17, switch `smc_journey`): how many records a home project holds, for the five-step
 * journey card. Each number is what the linked list shows this caller, under that list's own switch
 * and access rule: null when the list is not available to them (the row is hidden), 0 when there is
 * nothing yet (the row offers the first step). Counts and two ids to open, never a price, a band, a
 * percentage or a stage. Nothing is stored.
 */
export const ProjectProgress = z
  .object({
    project_id: z.uuid(),
    /** Designs saved from Collections, the Studio and the library (`project_assets`). */
    designs: count,
    /** Boards added to the project. */
    boards: count,
    /** Canvases filed under the project. */
    canvases: count,
    plans: count.nullable(),
    /** Estimates sent on the project's jobs where the caller holds a seat. Drafts are not counted. */
    estimates: count.nullable(),
    /** Null until a quotation screen for a home project exists (Decorics DQ). */
    quotations: count.nullable(),
    /** Rows of the approvals record. */
    approvals: count,
    /** The plan to open: the most recently updated one. */
    plan_id: z.uuid().nullable(),
    /** The job to open: the most recently updated one with a sent estimate. */
    job_id: z.uuid().nullable(),
  })
  .strict();
export type ProjectProgress = z.infer<typeof ProjectProgress>;

export type JourneyCountKey =
  'designs' | 'boards' | 'canvases' | 'plans' | 'estimates' | 'quotations' | 'approvals';
export type JourneyStepKey = 'discover' | 'create' | 'design' | 'specify' | 'execute';

/** The five steps in order, and the records each one counts (design sheet 19, S-17). */
export const JOURNEY_STEPS: readonly {
  key: JourneyStepKey;
  title: string;
  counts: readonly JourneyCountKey[];
}[] = [
  { key: 'discover', title: 'Discover', counts: ['designs'] },
  { key: 'create', title: 'Create', counts: ['boards', 'canvases'] },
  { key: 'design', title: 'Design', counts: ['plans'] },
  { key: 'specify', title: 'Specify and estimate', counts: ['estimates', 'quotations'] },
  { key: 'execute', title: 'Execute', counts: ['approvals'] },
];

const WORDS: Record<JourneyCountKey, readonly [one: string, many: string]> = {
  designs: ['saved design', 'saved designs'],
  boards: ['board', 'boards'],
  canvases: ['canvas', 'canvases'],
  plans: ['plan', 'plans'],
  estimates: ['estimate', 'estimates'],
  quotations: ['quotation', 'quotations'],
  approvals: ['decision recorded', 'decisions recorded'],
};

/** "1 board", "3 decisions recorded". */
export const journeyCount = (key: JourneyCountKey, n: number): string =>
  `${n} ${WORDS[key][n === 1 ? 0 : 1]}`;

export interface JourneyStep {
  key: JourneyStepKey;
  title: string;
  /** The counts above zero, each a link to its list. Empty: the step has not started. */
  counts: { key: JourneyCountKey; label: string }[];
}

/** The steps to draw. A step whose every list is unavailable to the caller is left out. */
export function journeySteps(p: ProjectProgress): JourneyStep[] {
  return JOURNEY_STEPS.filter((s) => s.counts.some((k) => p[k] !== null)).map((s) => ({
    key: s.key,
    title: s.title,
    counts: s.counts.flatMap((k) => {
      const n = p[k];
      return n ? [{ key: k, label: journeyCount(k, n) }] : [];
    }),
  }));
}

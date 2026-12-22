import {
  journeySteps,
  type HomeProjectJob,
  type JourneyStep,
  type ProjectAssetList,
} from '@tatva/contracts';

/** What the project page has read. `null`: not read, or not this person's to read. */
export interface StageRecords {
  counts: ProjectAssetList['counts'] | null;
  plans: number | null;
  jobs: Pick<HomeProjectJob, 'accepted_estimate_version' | 'status'>[] | null;
  approvals: number | null;
}

/** Fewer known stages than this says more about what was not read than about the home. */
const ENOUGH = 3;

/**
 * The project's stages from the records the page already shows, by the same rule as the server's
 * `GET /home-projects/{id}/progress` (`journeySteps`). A stage nobody could read is left out, never
 * drawn as empty. A job's list says only whether an estimate was accepted, so with jobs and none
 * accepted the estimate stage is unknown (one may have been sent) and is left out too.
 */
export function stagesOf(r: StageRecords): JourneyStep[] {
  const jobs = r.jobs?.filter((j) => j.status !== 'cancelled') ?? null;
  const accepted = jobs?.filter((j) => j.accepted_estimate_version !== null).length ?? 0;
  const held = (kind: keyof ProjectAssetList['counts']) =>
    r.counts ? (r.counts[kind] ?? 0) : null;
  const steps = journeySteps({
    project_id: '',
    designs: r.counts ? (held('studio_design') ?? 0) + (held('library_asset') ?? 0) : null,
    boards: held('board'),
    canvases: held('canvas_document'),
    plans: r.plans,
    estimates: jobs === null || (jobs.length > 0 && accepted === 0) ? null : accepted,
    quotations: null,
    approvals: r.approvals,
    plan_id: null,
    job_id: null,
  } as Parameters<typeof journeySteps>[0]);
  return steps.length >= ENOUGH ? steps : [];
}

import { describe, expect, it } from 'vitest';
import { journeyCount, journeySteps, ProjectProgress } from './project-progress';

const ID = '00000000-0000-4000-8000-000000000001';
const NONE: ProjectProgress = {
  project_id: ID,
  designs: 0,
  boards: 0,
  canvases: 0,
  plans: 0,
  estimates: 0,
  quotations: null,
  approvals: 0,
  plan_id: null,
  job_id: null,
};

describe('project progress (SMC-26)', () => {
  it('has counts and two ids only: nothing that could carry a price or a band', () => {
    expect(Object.keys(ProjectProgress.shape).sort()).toEqual([
      'approvals',
      'boards',
      'canvases',
      'designs',
      'estimates',
      'job_id',
      'plan_id',
      'plans',
      'project_id',
      'quotations',
    ]);
    expect(ProjectProgress.safeParse({ ...NONE, total_paise: 1 }).success).toBe(false);
    expect(ProjectProgress.safeParse({ ...NONE, boards: 1.5 }).success).toBe(false);
    expect(ProjectProgress.safeParse({ ...NONE, boards: -1 }).success).toBe(false);
  });

  it('draws the five steps in order, with nothing counted on a new home', () => {
    expect(journeySteps(NONE)).toEqual([
      { key: 'discover', title: 'Discover', counts: [] },
      { key: 'create', title: 'Create', counts: [] },
      { key: 'design', title: 'Design', counts: [] },
      { key: 'specify', title: 'Specify and estimate', counts: [] },
      { key: 'execute', title: 'Execute', counts: [] },
    ]);
  });

  it('says each count in words and leaves out a step nobody can open', () => {
    const steps = journeySteps({ ...NONE, boards: 1, canvases: 2, plans: null, approvals: 3 });
    expect(steps.map((s) => s.key)).toEqual(['discover', 'create', 'specify', 'execute']);
    expect(steps[1]!.counts).toEqual([
      { key: 'boards', label: '1 board' },
      { key: 'canvases', label: '2 canvases' },
    ]);
    expect(steps[3]!.counts[0]!.label).toBe('3 decisions recorded');
    expect(journeyCount('estimates', 1)).toBe('1 estimate');
  });
});

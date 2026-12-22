import type { MeHome } from '@tatva/contracts';
import { createChoices, latestJobFrom } from './nav-v3';

// UX-02 FR-3: a professional's Create sheet ends with "Continue a job" when the Home read has one.
const on = { state: 'on' as const, missing: [] };
const FEATURES = { plan_generation: on, plan_app_viewer: on };
const job = (id: string, title: string, updated_at: string) => ({
  id,
  title,
  status: 'active' as const,
  client_first_name: null,
  next: null,
  updated_at,
});
const proHome = (items: ReturnType<typeof job>[]) =>
  ({
    face: 'professional',
    jobs: { status: 'ok', items, total: items.length },
  }) as unknown as MeHome;

describe('Continue a job (UX-02)', () => {
  it('picks the most recently updated job', () => {
    const home = proHome([
      job('j1', 'Kitchen, Flat 2A', '2026-12-10T10:00:00.000Z'),
      job('j2', 'Bedroom, Villa 7', '2026-12-18T10:00:00.000Z'),
    ]);
    expect(latestJobFrom(home)).toEqual({ id: 'j2', title: 'Bedroom, Villa 7' });
  });

  it('is null for a homeowner, a failed block or no jobs', () => {
    expect(latestJobFrom(null)).toBeNull();
    expect(latestJobFrom(proHome([]))).toBeNull();
    expect(
      latestJobFrom({ face: 'professional', jobs: { status: 'failed' } } as unknown as MeHome),
    ).toBeNull();
    expect(latestJobFrom({ face: 'homeowner' } as unknown as MeHome)).toBeNull();
  });

  it('adds the row last, opening the job record; absent without a job', () => {
    const withJob = createChoices(FEATURES, true, 'professional', {
      latestJob: { id: 'j2', title: 'Bedroom, Villa 7' },
    });
    const last = withJob[withJob.length - 1]!;
    expect(last).toMatchObject({
      id: 'continue_job',
      title: 'Continue a job',
      body: 'Bedroom, Villa 7',
    });
    expect(last.route).toEqual({ pathname: '/record/[id]', params: { id: 'j2' } });
    const without = createChoices(FEATURES, true, 'professional', {});
    expect(without.map((c) => c.id)).not.toContain('continue_job');
  });
});

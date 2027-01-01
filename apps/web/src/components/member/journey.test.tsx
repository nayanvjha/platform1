// @vitest-environment jsdom
import type { ProjectProgress, SpineProject as SpineProjectRow } from '@tatva/contracts';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as SiteFeaturesModule from '@/lib/site-features';

/** SMC-26: the home journey card on the web. Every name and figure is a TEST FIXTURE. */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Reply = { ok: boolean; status: number; data?: unknown };
const memberFetch = vi.fn<(path: string) => Promise<Reply>>();
vi.mock('@/lib/member-api', () => ({ memberFetch: (path: string) => memberFetch(path) }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
  notFound: () => {
    throw new Error('not found');
  },
}));
const flags = vi.hoisted(() => ({ on: [] as string[], plans: 'on' }));
vi.mock('@/lib/site-features', async (real) => {
  const actual = await real<typeof SiteFeaturesModule>();
  return {
    ...actual,
    siteFeatures: () =>
      Promise.resolve(
        actual.siteFeaturesFrom(
          {
            flags: Object.fromEntries(flags.on.map((k) => [k, { state: 'on', missing: [] }])),
          },
          { PLAN_STUDIO: flags.plans },
        ),
      ),
  };
});

const { default: ProjectPage } = await import('@/app/site/(member)/projects/[id]/page');
const { JourneyCard } = await import('./JourneyCard');

const PID = '00000000-0000-4000-8000-0000000000a1';
const PLAN = '00000000-0000-4000-8000-0000000000b1';
const JOB = '00000000-0000-4000-8000-0000000000c1';
const TOOLS = { ideas: true, collections: false, canvas: true, plan: true };
const NONE: ProjectProgress = {
  project_id: PID,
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
const FULL: ProjectProgress = {
  ...NONE,
  designs: 4,
  boards: 2,
  canvases: 1,
  plans: 1,
  estimates: 2,
  approvals: 3,
  plan_id: PLAN,
  job_id: JOB,
};
const row = (o: Partial<SpineProjectRow> = {}): SpineProjectRow => ({
  id: PID,
  name: 'Our flat',
  role: 'owner',
  invite_id: null,
  cover_file_id: null,
  asset_count: 2,
  last_activity_at: '2026-11-25T06:00:00.000Z',
  owner_first_name: 'Asha',
  ...o,
});

let root: Root;
let host: HTMLDivElement;
beforeEach(() => {
  flags.on = ['project_spine', 'smc_journey', 'canvas_web', 'inspiration_feed'];
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});
const serve = (progress: ProjectProgress | null, project = row()) =>
  memberFetch.mockReset().mockImplementation((path) =>
    Promise.resolve(
      path.endsWith('/progress')
        ? progress
          ? { ok: true, status: 200, data: progress }
          : { ok: false, status: 404 }
        : path === '/me/projects'
          ? { ok: true, status: 200, data: { data: [project] } }
          : path.includes('/assets')
            ? {
                ok: true,
                status: 200,
                data: { data: [], next_cursor: null, counts: {}, viewer_role: project.role },
              }
            : { ok: false, status: 404 },
    ),
  );
const render = async (el: React.ReactElement) => {
  act(() => root.render(el));
  await act(() => new Promise((r) => setTimeout(r, 0)));
};
const card = (p: Partial<Parameters<typeof JourneyCard>[0]> = {}) => (
  <JourneyCard id={PID} owner canEdit tools={TOOLS} onShow={vi.fn()} {...p} />
);
const links = () =>
  [...host.querySelectorAll<HTMLAnchorElement>('[data-testid="journey"] a')].map((a) => [
    a.textContent,
    a.getAttribute('href'),
  ]);
const page = async () => render(await ProjectPage({ params: Promise.resolve({ id: PID }) }));

describe('the home journey card', () => {
  it('five steps in order, every count a link to its own list', async () => {
    serve(FULL);
    await render(card());
    expect([...host.querySelectorAll('ol h3')].map((x) => x.textContent)).toEqual([
      'Discover',
      'Create',
      'Design',
      'Specify and estimate',
      'Execute',
    ]);
    expect(links()).toEqual([
      ['4 saved designs', '#assets-title'],
      ['2 boards', '#assets-title'],
      ['1 moodboard', '#assets-title'],
      ['1 plan', `/studio/plan?plan=${PLAN}`],
      ['2 quotes', `/projects/${PID}/jobs/${JOB}`],
      ['3 decisions recorded', '#approvals-title'],
    ]);
    // No percentage, no stage and no price (AC-02, S-17).
    expect(host.textContent).not.toMatch(/%|₹|Rs|current|stage/i);
  });

  it('a count of boards or canvases filters the list below', async () => {
    serve(FULL);
    const onShow = vi.fn();
    await render(card({ onShow }));
    const press = (name: string) =>
      act(() => [...host.querySelectorAll('a')].find((a) => a.textContent === name)!.click());
    press('2 boards');
    press('1 moodboard');
    press('4 saved designs');
    expect(onShow.mock.calls).toEqual([['board'], ['canvas_document'], [undefined]]);
  });

  it('several plans open the owner’s plans page; anyone else opens the current plan', async () => {
    serve({ ...FULL, plans: 3 });
    await render(card());
    expect(links()[3]).toEqual(['3 plans', '/studio/plan/projects']);
    await render(card({ owner: false }));
    expect(links()[3]).toEqual(['3 plans', `/studio/plan?plan=${PLAN}`]);
  });

  it('a new home offers one way to begin each step', async () => {
    serve(NONE);
    await render(card());
    expect(links()).toEqual([
      ['Start with ideas', `/ideas?project=${PID}`],
      ['Make a moodboard', `/canvas?project=${PID}`],
      ['Draw a plan', '/studio/plan/projects'],
      ['Find a professional', `/professionals?project=${PID}`],
    ]);
    expect(host.querySelector('[data-testid="journey-execute"]')!.textContent).toContain(
      'Nothing yet',
    );
  });

  it('never leaves one project’s counts under another whose read failed', async () => {
    serve(FULL);
    await render(card());
    expect(links()).toHaveLength(6);
    serve(null);
    await render(card({ id: '00000000-0000-4000-8000-0000000000a9' }));
    expect(host.querySelector('[data-testid="journey"]')).toBeNull();
  });

  it('hides a first step whose tool is off, and every first step from someone who may only look', async () => {
    serve(NONE);
    await render(card({ tools: { ideas: false, collections: true, canvas: false, plan: false } }));
    expect(links()).toEqual([
      ['Start with ideas', '/collections'],
      ['Find a professional', `/professionals?project=${PID}`],
    ]);
    await render(card({ canEdit: false }));
    expect(links()).toEqual([]);
    expect(host.textContent).not.toContain('Find a professional');
  });
});

describe('the project page', () => {
  it('shows the card while the switch is on, and says nothing when the read fails', async () => {
    serve(FULL);
    await page();
    expect(host.querySelector('[data-testid="journey"]')).not.toBeNull();
    serve(null);
    await render(<div />);
    await page();
    expect(host.querySelector('[data-testid="journey"]')).toBeNull();
    expect(host.querySelector('h1')!.textContent).toBe('Our flat');
  });

  it('pressing "2 boards" filters the project’s items', async () => {
    serve(FULL);
    await page();
    act(() => [...host.querySelectorAll('a')].find((a) => a.textContent === '2 boards')!.click());
    await act(() => new Promise((r) => setTimeout(r, 0)));
    expect(memberFetch.mock.calls.some(([p]) => p.includes('/assets?kind=board'))).toBe(true);
    expect(host.querySelector('#assets-title')!.textContent).toBe('Boards');
  });

  it('a viewer sees counts and no first steps; an editor sees them', async () => {
    serve(NONE, row({ role: 'viewer' }));
    await page();
    expect(links()).toEqual([]);
    await render(<div />);
    serve(NONE, row({ role: 'editor' }));
    await page();
    expect(links()[0]).toEqual(['Start with ideas', `/ideas?project=${PID}`]);
  });

  describe('Convert to plan', () => {
    const NEEDS = ['project_spine', 'smc_journey', 'canvas_web', 'board_brief', 'plan_generation'];
    const CANVAS = '00000000-0000-4000-8000-0000000000d1';
    const item = (o: object) => ({
      id: '00000000-0000-4000-8000-0000000000e1',
      project_id: PID,
      kind: 'canvas_document',
      ref_id: CANVAS,
      plan_version: null,
      title: 'Living room canvas',
      file_id: null,
      made_with_ai: false,
      source_kind: 'canvas',
      credit: null,
      available: true,
      added_at: '2026-11-25T06:00:00.000Z',
      ...o,
    });
    const show = async (items: object[], on = NEEDS, role: SpineProjectRow['role'] = 'owner') => {
      flags.on = on;
      serve(FULL, row({ role }));
      const base = memberFetch.getMockImplementation()!;
      memberFetch.mockImplementation((p) =>
        p.includes('/assets')
          ? Promise.resolve({
              ok: true,
              status: 200,
              data: { data: items, next_cursor: null, counts: {}, viewer_role: role },
            })
          : base(p),
      );
      await render(<div />);
      await page();
      return [...host.querySelectorAll('a')].filter((a) => a.textContent === 'Convert to plan');
    };

    it('is on a project’s canvas only, and opens its brief', async () => {
      const found = await show([item({}), item({ id: 'b', kind: 'board', title: 'Warm' })]);
      expect(found.map((a) => a.getAttribute('href'))).toEqual([`/canvas/${CANVAS}?do=plan`]);
      expect(found[0]!.getAttribute('aria-label')).toBe('Convert to plan: Living room canvas');
    });

    it('is not there for a viewer, for a canvas that is gone, or while a switch is off', async () => {
      expect(await show([item({})], NEEDS, 'viewer')).toEqual([]);
      expect(await show([item({ available: false })])).toEqual([]);
      for (const k of NEEDS.slice(1))
        expect(
          await show(
            [item({})],
            NEEDS.filter((x) => x !== k),
          ),
        ).toEqual([]);
      flags.plans = 'off';
      expect(await show([item({})])).toEqual([]);
      flags.plans = 'on';
    });
  });

  it('with the switch off there is no card and no read', async () => {
    flags.on = ['project_spine', 'canvas_web', 'inspiration_feed'];
    serve(FULL);
    await page();
    expect(host.querySelector('[data-testid="journey"]')).toBeNull();
    expect(memberFetch.mock.calls.some(([p]) => p.endsWith('/progress'))).toBe(false);
  });
});

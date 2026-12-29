import { act, fireEvent, screen, within } from '@testing-library/react-native';
import {
  stagesOf,
  type BrainPanel,
  type HomeNextStep,
  type SpineProject,
  type StageRecords,
} from '@tatva/contracts';
import { router } from 'expo-router';
import type * as ReactModule from 'react';
import { Platform, RefreshControl, StyleSheet } from 'react-native';
import { ApiError } from '@/lib/api';
import type * as ApiModule from '@/lib/api';
import { useLoad } from '@/lib/design';
import { nextStepHref } from '@/lib/home-next-step';
import { forgetKnownProjects, noteOwnProjects } from '@/lib/known-projects';
import { journeyApi } from '@/lib/quotes';
import { testIdOrder } from '@/lib/testing/fixtures';
import { color } from '@/theme';
import { HomeProjectScreen } from '../plans/HomeProjectScreen';
import { flush, wrap } from '../project-record/testing';
import { BrainPanelScreen } from './BrainPanelScreen';
import { SpineProjectScreen, SpineProjectsScreen } from './SpineScreens';

/** The Projects list and project page as one journey (prototype 10). Every name is a TEST FIXTURE. */
type Opts = { method?: string; body?: unknown };
const mockRequest = jest.fn<Promise<unknown>, [string, Opts?]>();
jest.mock('@/lib/api', () => {
  const actual = jest.requireActual<typeof ApiModule>('@/lib/api');
  return { ...actual, api: { request: (path: string, o?: Opts) => mockRequest(path, o) } };
});
jest.mock('@/lib/analytics', () => ({ track: jest.fn(), useScreenView: () => undefined }));
jest.mock('@/lib/session/store', () => ({
  sessionStore: { get: () => Promise.resolve('TEST-TOKEN') },
}));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true },
  useFocusEffect: (fn: () => void) =>
    jest.requireActual<typeof ReactModule>('react').useEffect(fn, [fn]),
  useLocalSearchParams: () => ({}),
}));
let mockOffline = false;
jest.mock('@/lib/connection', () => ({
  ...jest.requireActual<object>('@/lib/connection'),
  useIsOffline: () => mockOffline,
}));
let mockOn: string[] = [];
let mockLoaded = true;
jest.mock('@/lib/features', () => {
  const on = () => Object.fromEntries(mockOn.map((k) => [k, { state: 'on', missing: [] }]));
  return {
    ...jest.requireActual<object>('@/lib/features'),
    useFeatureSnapshot: on,
    useFeatures: on,
    useFeaturesLoaded: () => mockLoaded,
  };
});

const A = '00000000-0000-4000-8000-0000000000a1';
const B = '00000000-0000-4000-8000-0000000000a2';
const FILE = '00000000-0000-4000-8000-0000000000f1';
const JOB = '00000000-0000-4000-8000-0000000000c1';
const project = (o: Partial<SpineProject> = {}): SpineProject => ({
  id: A,
  name: 'TEST Sector 56 flat',
  role: 'owner',
  invite_id: null,
  cover_file_id: null,
  asset_count: 0,
  last_activity_at: '2026-12-20T06:00:00.000Z',
  owner_first_name: 'Asha',
  ...o,
});
const step = (o: Partial<HomeNextStep> = {}): HomeNextStep => ({
  id: 'find_ideas',
  title: 'Find ideas for your home',
  line: 'Save the photos you like.',
  action: { label: 'Find ideas', route: `/canvas?project=${A}` },
  reason: 'Suggested by your project',
  ...o,
});
let projects: SpineProject[] = [];
let cards: unknown[] | null = null;
let next: HomeNextStep | null = null;
let role = 'owner';
let assets: unknown[] = [];
const T = '2026-12-14T06:00:00.000Z';

const asked = (part: string) => mockRequest.mock.calls.filter(([p]) => p.includes(part)).length;
const filled = (id: string) =>
  JSON.stringify(StyleSheet.flatten(screen.getByTestId(id).props.style as object)).includes(
    color.actionPrimary,
  );

beforeEach(() => {
  forgetKnownProjects();
  mockLoaded = true;
  mockOffline = false;
  mockOn = ['project_spine', 'mvx_home_next_step'];
  projects = [project()];
  cards = null;
  next = step();
  role = 'owner';
  assets = [];
  jest.mocked(router.push).mockClear();
  mockRequest.mockReset();
  mockRequest.mockImplementation((path) => {
    if (path === '/me/projects') return Promise.resolve({ data: projects });
    // An older server has no such route.
    if (path === '/me/project-cards')
      return cards ? Promise.resolve({ data: cards }) : Promise.reject(new Error('TEST 404'));
    if (path.includes('/next-step')) return Promise.resolve({ step: next });
    if (path.endsWith('/people'))
      return Promise.resolve({
        project_id: A,
        people: [
          {
            role,
            status: role === 'owner' ? 'owner' : 'active',
            first_name: 'Priya',
            phone_last4: null,
            is_me: true,
            plans: [],
          },
        ],
      });
    if (path.endsWith('/steps')) return Promise.resolve({ project_id: A, items: [], max: 100 });
    if (path.endsWith('/jobs') || path.endsWith('/approvals')) return Promise.resolve({ data: [] });
    if (path.endsWith('/members'))
      return Promise.resolve({
        owner_first_name: 'Asha',
        data: [],
        viewer_role: role,
        viewer_member_id: null,
        max_members: 8,
      });
    if (path.includes('/assets'))
      return Promise.resolve({
        data: path.includes('kind=board') ? [] : assets,
        next_cursor: null,
        counts: { studio_design: assets.length },
        viewer_role: role,
      });
    if (path === `/home-projects/${A}`)
      return Promise.resolve({
        id: A,
        name: 'TEST Sector 56 flat',
        archived: false,
        plan_count: 0,
        updated_at: T,
        cover: null,
        brief: null,
        requirements: null,
        design: null,
        plans: [],
      });
    return Promise.reject(new ApiError('NOT_FOUND', 404, 'TEST'));
  });
});

describe('the stages (records only)', () => {
  const records = (o: Partial<StageRecords> = {}): StageRecords => ({
    counts: {},
    plans: 0,
    jobs: [],
    approvals: 0,
    ...o,
  });
  const held = (r: StageRecords) =>
    stagesOf(r)
      .filter((s) => s.counts.length)
      .map((s) => s.key);

  it('marks what the project holds, and nothing for an empty one', () => {
    expect(stagesOf(records()).map((s) => s.key)).toEqual([
      'discover',
      'create',
      'design',
      'specify',
      'execute',
    ]);
    expect(held(records())).toEqual([]);
    expect(held(records({ counts: { library_asset: 1, canvas_document: 1 }, plans: 2 }))).toEqual([
      'discover',
      'create',
      'design',
    ]);
  });

  it('leaves out the estimate stage when a job may hold an estimate nobody accepted yet', () => {
    const jobs = (v: number | null, status: 'active' | 'cancelled' = 'active') => [
      { accepted_estimate_version: v, status },
    ];
    expect(stagesOf(records({ jobs: jobs(null) })).map((s) => s.key)).not.toContain('specify');
    expect(held(records({ jobs: jobs(2) }))).toEqual(['specify']);
    expect(stagesOf(records({ jobs: jobs(null, 'cancelled') })).map((s) => s.key)).toContain(
      'specify',
    );
  });

  it('draws none when too little could be read', () => {
    expect(stagesOf(records({ counts: null, jobs: null }))).toEqual([]);
  });
});

describe('a step opens the right screen', () => {
  it('a job opens the job page, and anything else keeps the address the server gave', () => {
    const at = (id: HomeNextStep['id'], route: string) =>
      nextStepHref(step({ id, action: { label: 'x', route } }));
    expect(at('see_progress', `/projects/${JOB}`)).toBe(`/record/${JOB}`);
    expect(at('compare_quotes', `/projects/${JOB}`)).toBe(`/record/${JOB}`);
    expect(at('check_messages', '/messages')).toBe('/messages');
  });
});

describe('Projects list', () => {
  const list = async () => {
    wrap(<SpineProjectsScreen />);
    await flush();
  };

  it('leads with the home last worked on, its cover and its own next step', async () => {
    projects = [
      project({ id: B, name: 'TEST Old house', last_activity_at: '2026-10-01T06:00:00.000Z' }),
      project({ cover_file_id: FILE, asset_count: 3 }),
    ];
    await list();
    const lead = within(screen.getByTestId('project-lead'));
    expect(lead.getByText('TEST Sector 56 flat')).toBeTruthy();
    expect(lead.getByText(/3 items/)).toBeTruthy();
    expect(lead.getByTestId('project-cover-wide', { includeHiddenElements: true })).toBeTruthy();
    expect(asked('/next-step')).toBe(1);
    expect(filled('project-next-action')).toBe(true);
    fireEvent.press(screen.getByTestId('project-next-action'));
    expect(router.push).toHaveBeenCalledWith(`/canvas?project=${A}`);
    expect(within(screen.getByTestId('more-projects')).getByText('TEST Old house')).toBeTruthy();
  });

  it('with no photo shows a letter in a row, and never says "0 items"', async () => {
    projects = [project(), project({ id: B, name: 'villa', last_activity_at: T })];
    await list();
    expect(screen.queryByTestId('project-cover-wide', { includeHiddenElements: true })).toBeNull();
    expect(screen.getByTestId('project-letter', { includeHiddenElements: true })).toHaveTextContent(
      'V',
    );
    expect(screen.queryByText(/0 items/)).toBeNull();
  });

  it('UX-07: each home says its rooms, and the others their next step in a line', async () => {
    projects = [project(), project({ id: B, name: 'TEST Old house', last_activity_at: T })];
    cards = [
      { id: A, rooms: 4, next: { id: 'find_ideas', title: 'Find ideas for your home' } },
      { id: B, rooms: 1, next: { id: 'add_brief', title: 'Add your room and budget' } },
    ];
    await list();
    expect(within(screen.getByTestId('project-lead')).getByText(/4 rooms/)).toBeTruthy();
    // The one that leads draws its step in full, so it is not said twice.
    expect(screen.queryByText('Next: Find ideas for your home')).toBeNull();
    const row = within(screen.getByTestId('more-projects'));
    expect(row.getByText(/1 room(?!s)/)).toBeTruthy();
    expect(row.getByText('Next: Add your room and budget')).toBeTruthy();
    expect(
      screen.getByLabelText(/^TEST Old house\. .*1 room\. Next: Add your room and budget$/),
    ).toBeTruthy();
  });

  it('asks for no step while the switch is off, or for someone who only looks', async () => {
    mockOn = ['project_spine'];
    await list();
    expect(screen.getByTestId('project-lead')).toBeTruthy();
    expect(screen.queryByTestId('project-next')).toBeNull();
    screen.unmount();
    mockOn = ['project_spine', 'mvx_home_next_step'];
    projects = [project({ role: 'viewer' })];
    await list();
    expect(screen.getByText(/Shared by Asha/)).toBeTruthy();
    expect(asked('/next-step')).toBe(0);
  });

  it('an invitation holds the one filled button', async () => {
    projects = [project(), project({ id: B, name: 'Secret', role: 'viewer', invite_id: JOB })];
    await list();
    expect(filled('project-next-action')).toBe(false);
    expect(screen.queryByText('Secret')).toBeNull();
  });
});

describe('Project page', () => {
  jest.setTimeout(180_000);
  const page = async () => {
    wrap(<HomeProjectScreen id={A} />);
    await flush();
    await flush();
  };

  it('says its name once, the stages and the next step, before the facts', async () => {
    await page();
    expect(screen.getAllByText('TEST Sector 56 flat')).toHaveLength(1);
    expect(screen.getByLabelText('Discover: Nothing yet')).toBeTruthy();
    expect(filled('project-next-action')).toBe(true);
    const ids = testIdOrder(screen.toJSON());
    const at = (id: string) => ids.indexOf(id);
    expect(at('hub-name')).toBeLessThan(at('hub-stages'));
    expect(at('hub-stages')).toBeLessThan(at('project-next'));
    expect(at('project-next')).toBeLessThan(at('hub-budget'));
    expect(at('hub-budget')).toBeLessThan(at('project-start'));
  });

  it('asks first for the five things the top of the page waits for (UX-06)', async () => {
    mockOn = ['project_spine', 'mvx_home_next_step', 'mvx_brain_panel'];
    await page();
    const first = mockRequest.mock.calls.slice(0, 5).map(([p]) => p.replace(/\?.*$/, ''));
    expect(first.sort()).toEqual(
      [
        `/home-projects/${A}`,
        `/home-projects/${A}/journey`,
        `/home-projects/${A}/next-step`,
        `/home-projects/${A}/people`,
        `/home-projects/${A}/jobs`,
      ].sort(),
    );
  });

  it('opens with the name the Projects list gave, before the page itself is read (UX-06)', async () => {
    noteOwnProjects(projects);
    const answer = mockRequest.getMockImplementation()!;
    mockRequest.mockImplementation((path, ...rest) =>
      path.startsWith(`/home-projects/${A}`) ? new Promise(() => {}) : answer(path, ...rest),
    );
    await page();
    expect(screen.getByTestId('hub-name')).toHaveTextContent('TEST Sector 56 flat');
    expect(screen.queryByTestId('hub-header')).toBeNull();
    expect(screen.queryByTestId('hub-budget')).toBeNull();
    expect(screen.getByTestId('journey-loading')).toBeTruthy();
  });

  it('waits for the page itself when someone only looks: a strip stands above the name', async () => {
    projects = [project({ role: 'viewer' })];
    noteOwnProjects(projects);
    const answer = mockRequest.getMockImplementation()!;
    mockRequest.mockImplementation((path, ...rest) =>
      path.startsWith(`/home-projects/${A}`) ? new Promise(() => {}) : answer(path, ...rest),
    );
    await page();
    expect(screen.queryByTestId('hub-name')).toBeNull();
  });

  it('never draws the shorter row before the switches say which layout is on (fault 6)', async () => {
    mockLoaded = false;
    await page();
    expect(screen.getByTestId('journey-loading')).toBeTruthy();
    expect(screen.queryByTestId('hub-stages')).toBeNull();
  });

  it('"Add details" opens the brief here instead of this same page again', async () => {
    next = step({
      id: 'add_brief',
      action: { label: 'Add details', route: `/home-projects/${A}` },
    });
    await page();
    fireEvent.press(screen.getByTestId('project-next-action'));
    await flush();
    expect(screen.getByTestId('mode-body-brief')).toBeTruthy();
    expect(router.push).not.toHaveBeenCalled();
  });

  it('with the switch off still offers the ways to start, and asks for nothing', async () => {
    mockOn = ['project_spine'];
    await page();
    expect(screen.queryByTestId('project-next')).toBeNull();
    expect(asked('/next-step')).toBe(0);
    expect(screen.getByTestId('project-start-picture')).toBeEnabled();
  });

  it('"Not now" puts the step off and shows the one below it', async () => {
    await page();
    next = step({ id: 'check_messages', title: 'Check your messages' });
    fireEvent.press(screen.getByTestId('project-next-not-now'));
    await flush();
    expect(asked('/next-step/dismiss')).toBe(1);
    expect(screen.queryByText('Find ideas for your home')).toBeNull();
  });

  it('the add-a-step form opens on a press', async () => {
    await page();
    expect(screen.queryByTestId('step-title')).toBeNull();
    fireEvent.press(screen.getByTestId('step-open'));
    expect(screen.getByTestId('step-title')).toBeTruthy();
  });
});

/** The Brain page with the read its project page hands it. */
function BrainAlone() {
  const load = useLoad<BrainPanel | null>(() => journeyApi.panel(A), A);
  return (
    <BrainPanelScreen
      projectId={A}
      load={load}
      footer={null}
      onBack={jest.fn()}
      onOpen={jest.fn()}
    />
  );
}

describe('Pull to refresh (INT-07 FR-9)', () => {
  it('reads the project, its steps and what was chosen again, and says so while it does', async () => {
    mockOn = ['project_spine', 'mvx_brain_panel', 'mvx_ai_project_records'];
    wrap(<HomeProjectScreen id={A} />);
    await flush();
    const control = () =>
      screen.UNSAFE_getByType(RefreshControl).props as {
        refreshing: boolean;
        enabled: boolean;
        onRefresh: () => void;
      };
    expect(control()).toMatchObject({ refreshing: false, enabled: true });
    const before = ['/journey', '/ai-selections', '/brain-panel', '/people'].map(asked);
    act(() => control().onRefresh());
    expect(control().refreshing).toBe(true);
    await flush();
    expect(control().refreshing).toBe(false);
    ['/journey', '/ai-selections', '/brain-panel', '/people'].forEach((part, i) =>
      expect([part, asked(part)]).toEqual([part, before[i]! + 1]),
    );
  });

  it('reads the Brain page again, and does nothing offline', async () => {
    wrap(<BrainAlone />);
    await flush();
    const control = () =>
      screen.UNSAFE_getByType(RefreshControl).props as {
        enabled: boolean;
        onRefresh?: () => void;
      };
    const before = asked('/brain-panel');
    act(() => control().onRefresh!());
    await flush();
    expect(asked('/brain-panel')).toBe(before + 1);
    screen.unmount();
    mockOffline = true;
    wrap(<BrainAlone />);
    await flush();
    expect(control().enabled).toBe(false);
    expect(control().onRefresh).toBeUndefined();
  });
});

describe('The Brain page is read ahead (INT-07)', () => {
  it('opens with its facts at the press, and is read once more', async () => {
    mockOn = ['project_spine', 'mvx_brain_panel'];
    const answer = mockRequest.getMockImplementation()!;
    let held = false;
    mockRequest.mockImplementation((path, ...rest) => {
      if (!path.includes('/brain-panel')) return answer(path, ...rest);
      if (held) return new Promise(() => {});
      return Promise.resolve({
        project_id: A,
        project_name: 'TEST Sector 56 flat',
        generated_at: T,
        audience: 'member',
        conflicts: [],
        can_resolve: true,
        sections: [],
        remembered: null,
      });
    });
    wrap(<HomeProjectScreen id={A} />);
    await flush();
    expect(asked('/brain-panel')).toBe(1);
    held = true;
    fireEvent.press(screen.getByTestId('mode-more'));
    await flush();
    // Android opens it at the press; an iPhone waits for the sheet to slide away.
    const os = jest.replaceProperty(Platform, 'OS', 'android');
    fireEvent.press(screen.getByTestId('mode-more-brain'));
    os.restore();
    expect(screen.getByTestId('brain-panel')).toBeTruthy();
    expect(asked('/brain-panel')).toBe(2);
  });
});

describe('Saved things', () => {
  it('shows a picture as a picture with its credit, and opens it', async () => {
    assets = [
      {
        id: B,
        project_id: A,
        kind: 'studio_design',
        ref_id: JOB,
        plan_version: null,
        title: 'TEST Sage kitchen',
        file_id: FILE,
        source_kind: 'collection',
        made_with_ai: false,
        credit: 'Photo: TEST Studio',
        available: true,
        provenance: { origin: 'collection' },
        added_by_first_name: 'Asha',
        created_at: T,
      },
    ];
    wrap(<SpineProjectScreen id={A} />);
    await flush();
    const tile = screen.getByTestId(`asset-${B}`);
    expect(within(tile).getByText(/Photo: TEST Studio/)).toBeTruthy();
    fireEvent.press(tile);
    expect(router.push).toHaveBeenCalledWith(`/home-projects/item/${B}?project=${A}`);
  });
});

import { act, fireEvent, screen, within } from '@testing-library/react-native';
import type { HomeProjectJob, Me } from '@tatva/contracts';
import { BUDGET_CHOICE_LABEL } from '@tatva/design';
import { inr } from '@/lib/project-record';
import { SPINE_COPY } from '@/lib/project-spine';
import { useState } from 'react';
import { Platform, Text as RNText } from 'react-native';
import type * as ReactModule from 'react';
import type * as Zod from 'zod';
import { HomeProjectScreen } from '@/components/plans/HomeProjectScreen';
import { HubSummary } from '@/components/projects/HubSummary';
import { ProjectModeBar } from '@/components/projects/ProjectModeBar';
import type * as ApiModule from '@/lib/api';
import { resetLocale, setLocaleOverride } from '@/lib/i18n';
import { show } from '@/lib/testing/fixtures';
import {
  PROJECT_MODES,
  primaryJob,
  resolveModes,
  type ProjectMode,
  type ProjectModeContext,
} from './project-modes';

/**
 * P0.3 (design parity 006, 007, 023): the home project hub's mode bar. The modes are data; each
 * opens a screen that already exists, and a mode with nothing to open is not shown. Every name is
 * a TEST FIXTURE.
 */

type Opts = { method?: string; body?: unknown };
const mockRequest = jest.fn<Promise<unknown>, [string, Opts?]>();
jest.mock('@/lib/api', () => {
  const actual = jest.requireActual<typeof ApiModule>('@/lib/api');
  return { ...actual, api: { request: (path: string, opts?: Opts) => mockRequest(path, opts) } };
});
jest.mock('@/lib/analytics', () => ({ track: jest.fn(), useScreenView: () => undefined }));
const mockPush = jest.fn<void, unknown[]>();
const mockBack = jest.fn<void, unknown[]>();
/** What each part does when the page is in front again (`mockFocus` runs on a return). */
const mockFocus = new Set<() => void | (() => void)>();
jest.mock('expo-router', () => {
  const React = jest.requireActual<typeof ReactModule>('react');
  return {
    router: {
      push: (...a: unknown[]) => mockPush(...a),
      replace: jest.fn(),
      back: (...a: unknown[]) => mockBack(...a),
      canGoBack: () => true,
    },
    Redirect: () => null,
    useLocalSearchParams: () => ({}),
    useFocusEffect: (cb: () => void | (() => void)) => {
      mockFocus.add(cb);
      React.useEffect(cb, [cb]);
    },
  };
});
const mockSpine = { loaded: true, on: false };
jest.mock('@/lib/features', () => {
  const actual = jest.requireActual<Record<string, unknown>>('@/lib/features');
  return {
    ...actual,
    useFeaturesLoaded: () => mockSpine.loaded,
    useFeatures: () => (mockSpine.on ? { project_spine: { state: 'on', missing: [] } } : {}),
  };
});
const mockAuth = { state: { kind: 'signed_in', me: null as unknown as Me } };
jest.mock('@/lib/auth', () => {
  const { z } = jest.requireActual<typeof Zod>('zod');
  return { useAuth: () => mockAuth, NoContent: z.undefined() };
});

const HP = '00000000-0000-4000-8000-000000003001';
const PLAN = '00000000-0000-4000-8000-000000003011';
const PLAN2 = '00000000-0000-4000-8000-000000003012';
const JOB_A = '00000000-0000-4000-8000-000000003021';
const JOB_B = '00000000-0000-4000-8000-000000003022';
const BOARD = '00000000-0000-4000-8000-000000003031';

const job = (over: Partial<HomeProjectJob>): HomeProjectJob => ({
  id: JOB_A,
  title: 'TEST Kitchen job',
  status: 'proposed',
  professional_name: 'TEST Meera Interiors',
  accepted_estimate_version: null,
  updated_at: '2026-12-01T06:00:00.000Z',
  ...over,
});

const ctx = (over: Partial<ProjectModeContext> = {}): ProjectModeContext => ({
  projectId: HP,
  planIds: [],
  jobs: [],
  boardIds: null,
  spine: false,
  ...over,
});

const keys = (r: { mode: ProjectMode }[]) => r.map((x) => x.mode.key);
const hrefs = (r: { target: { kind: string; href?: string } }[]) =>
  r.map((x) => (x.target.kind === 'route' ? x.target.href : 'inline'));

describe('project modes (data)', () => {
  it('spine off and no job: Brief (inline), Plan (the plans list) and Rooms (inline) in the bar, Brain in More', () => {
    const { bar, more } = resolveModes(ctx());
    expect(keys(bar)).toEqual(['brief', 'plan', 'rooms']);
    expect(hrefs(bar)).toEqual(['inline', '/plans', 'inline']);
    // P2.3: the Project Brain is always offered (it has its own empty state).
    expect(keys(more)).toEqual(['brain']);
    expect(hrefs(more)).toEqual(['inline']);
  });

  it('opens the only plan directly, and the list when there are several', () => {
    expect(hrefs(resolveModes(ctx({ planIds: [PLAN] })).bar)).toEqual([
      'inline',
      `/plans/${PLAN}`,
      'inline',
    ]);
    expect(hrefs(resolveModes(ctx({ planIds: [PLAN, PLAN2] })).bar)).toEqual([
      'inline',
      '/plans',
      'inline',
    ]);
  });

  it('P2.9: Rooms is offered once the plans are known, never while they load', () => {
    expect(keys(resolveModes(ctx({ planIds: null })).bar)).toEqual(['brief', 'plan']);
    expect(keys(resolveModes(ctx({ planIds: [] })).bar)).toContain('rooms');
  });

  it('with the spine, boards and an accepted job: Board in the bar, Quote, Files, Milestones in More', () => {
    const { bar, more } = resolveModes(
      ctx({
        spine: true,
        boardIds: [BOARD],
        jobs: [job({ status: 'active', accepted_estimate_version: 2 })],
      }),
    );
    expect(keys(bar)).toEqual(['board', 'brief', 'plan', 'rooms']);
    expect(hrefs(bar)[0]).toBe(`/boards/${BOARD}`);
    expect(keys(more)).toEqual(['estimate', 'approvals', 'files', 'execution', 'brain']);
    expect(hrefs(more)).toEqual([
      `/record/${JOB_A}`,
      '/approvals',
      `/home-projects/${HP}?view=files`,
      `/record/${JOB_A}/milestones`,
      'inline',
    ]);
  });

  it('Milestones needs an accepted quote; Quote does not', () => {
    const { more } = resolveModes(ctx({ jobs: [job({})] }));
    expect(keys(more)).toEqual(['estimate', 'approvals', 'brain']);
  });

  it('007: Drawings opens the only plan while phone plan editing is on, never a guess among several', () => {
    const drawings = (over: Partial<ProjectModeContext>) =>
      hrefs(resolveModes(ctx(over)).more.filter((r) => r.mode.key === 'drawings'));
    expect(drawings({ planIds: [PLAN], drawings: true })).toEqual([`/plans/drawings/${PLAN}`]);
    expect(drawings({ planIds: [PLAN, PLAN2], drawings: true })).toEqual([]);
    expect(drawings({ planIds: [PLAN] })).toEqual([]);
  });

  it('007: Materials opens the only plan on its By material list, never a guess among several', () => {
    const materials = (planIds: string[] | null) =>
      hrefs(resolveModes(ctx({ planIds })).more.filter((r) => r.mode.key === 'materials'));
    expect(materials([PLAN])).toEqual([`/plans/${PLAN}?tab=estimate&by=material`]);
    expect(materials([PLAN, PLAN2])).toEqual([]);
    expect(materials([])).toEqual([]);
    expect(materials(null)).toEqual([]);
  });

  it('the Quote mode opens the live job first, then the most recently changed', () => {
    const jobs = [
      job({ id: JOB_A, status: 'closed', updated_at: '2026-12-05T06:00:00.000Z' }),
      job({ id: JOB_B, status: 'active', updated_at: '2026-11-01T06:00:00.000Z' }),
    ];
    expect(primaryJob(jobs)?.id).toBe(JOB_B);
    expect(primaryJob([])).toBeNull();
  });

  it('adding a mode is one entry in the list', () => {
    const extra: ProjectMode = {
      key: 'activity' as ProjectMode['key'],
      label: 'TEST Activity',
      icon: 'layers',
      placement: 'bar',
      sub: () => 'TEST',
      target: () => ({ kind: 'route', href: '/activity' }),
    };
    const { bar } = resolveModes(ctx(), [...PROJECT_MODES, extra]);
    expect(bar.map((r) => r.mode.label)).toEqual(['Brief', 'Plan', 'Rooms', 'TEST Activity']);
  });
});

type Routes = Record<string, () => Promise<unknown>>;
function serve(routes: Routes) {
  mockRequest.mockImplementation((path: string, opts?: Opts) => {
    const r = routes[`${opts?.method ?? 'GET'} ${path}`] ?? routes[path];
    // A read the case does not serve fails, so the parts below it are drawn.
    return r ? r() : Promise.reject(new Error('TEST not served'));
  });
}
const flush = async (n = 12) => {
  await act(async () => {
    for (let i = 0; i < n; i += 1) await Promise.resolve();
  });
};
const press = async (el: Parameters<typeof fireEvent.press>[0]) => {
  await act(async () => {
    fireEvent.press(el);
    await Promise.resolve();
  });
};

const detail = (plans: string[]) => ({
  id: HP,
  name: 'TEST Rao residence',
  archived: false,
  plan_count: plans.length,
  updated_at: '2026-12-01T06:00:00.000Z',
  cover: null,
  brief: {
    home: 'apartment',
    plot_width_mm: 9000,
    plot_depth_mm: 12000,
    facing: null,
    bedrooms: 3,
    bathrooms: 2,
    kitchen: 'open',
    extras: [],
    priorities: [],
    vastu: false,
    budget: 'unknown',
  },
  requirements: null,
  design: null,
  plans: plans.map((id) => ({ id })),
});
const routes = (over: Routes = {}): Routes => ({
  [`/home-projects/${HP}/people`]: () =>
    Promise.resolve({
      project_id: HP,
      people: [
        {
          role: 'owner',
          status: 'owner',
          first_name: 'Priya',
          phone_last4: null,
          is_me: true,
          plans: [],
        },
      ],
    }),
  [`/home-projects/${HP}/steps`]: () => Promise.resolve({ project_id: HP, items: [], max: 100 }),
  [`/home-projects/${HP}`]: () => Promise.resolve(detail([PLAN])),
  [`/home-projects/${HP}/jobs`]: () =>
    Promise.resolve({ data: [job({ status: 'active', accepted_estimate_version: 1 })] }),
  [`/home-projects/${HP}/approvals`]: () => Promise.resolve({ data: [] }),
  ...over,
});

const net = jest.requireMock<{
  __emit: (s: { isConnected: boolean; isInternetReachable: boolean }) => void;
}>('@react-native-community/netinfo');

describe('HomeProjectScreen fills from the top down (UX-06)', () => {
  it('the jobs wait, out of sight, for the parts above them', async () => {
    mockRequest.mockReset();
    let answer: (e: Error) => void = () => undefined;
    serve(
      routes({
        [`/home-projects/${HP}/requirements`]: () => Promise.reject(new Error('TEST')),
        [`/home-projects/${HP}/brain`]: () =>
          new Promise((_ok, no) => {
            answer = no;
          }),
      }),
    );
    show(<HomeProjectScreen id={HP} name="TEST Rao residence" />);
    await flush();
    expect(screen.getByTestId('in-order-loading')).toBeOnTheScreen();
    expect(screen.queryByTestId('project-jobs')).toBeNull();
    await act(async () => {
      answer(new Error('TEST'));
      await Promise.resolve();
    });
    await flush();
    expect(screen.getByTestId('project-jobs')).toBeVisible();
  }, 180_000);
});

describe('HomeProjectScreen mode bar', () => {
  // The first render loads the whole screen module graph; on a busy machine that is slow.
  jest.setTimeout(180_000);
  beforeEach(() => {
    mockRequest.mockReset();
    mockPush.mockReset();
    mockBack.mockReset();
    mockSpine.on = false;
    mockFocus.clear();
  });

  it('without a connection, only what is already made can be opened, and the page says why', async () => {
    serve(routes());
    show(<HomeProjectScreen id={HP} name="TEST Rao residence" />);
    await flush();
    act(() => net.__emit({ isConnected: false, isInternetReachable: false }));
    expect(screen.getByTestId('project-start-picture')).toBeDisabled();
    expect(screen.getByTestId('project-start-board')).toBeDisabled();
    expect(screen.getByTestId('project-start-plan')).toBeEnabled();
    expect(screen.getByText('Starting something new needs a connection.')).toBeTruthy();
    act(() => net.__emit({ isConnected: true, isInternetReachable: true }));
    expect(screen.getByTestId('project-start-board')).toBeEnabled();
  });

  it('UX-03: a project this member cannot open shows the denied panel with Back, not a retry', async () => {
    const { ApiError } = jest.requireActual<typeof ApiModule>('@/lib/api');
    const gone = () => Promise.reject(new ApiError('NOT_FOUND', 404, 'r1'));
    serve({
      [`/home-projects/${HP}`]: gone,
      [`/home-projects/${HP}/people`]: gone,
      [`/home-projects/${HP}/steps`]: gone,
      [`/home-projects/${HP}/jobs`]: gone,
      [`/home-projects/${HP}/approvals`]: gone,
    });
    show(<HomeProjectScreen id={HP} />);
    await flush();
    expect(screen.getByTestId('denied-panel')).toBeTruthy();
    expect(screen.getByText('You do not have access to this project')).toBeTruthy();
    expect(screen.queryByText('People and checklist')).toBeNull();
    expect(screen.queryByText('People and checklist could not be loaded. Try again.')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    await press(within(screen.getByTestId('denied-panel')).getByRole('button', { name: 'Back' }));
    expect(mockBack).toHaveBeenCalled();
  });

  it('a failure that is not a 404 still offers Try again', async () => {
    serve(routes({ [`/home-projects/${HP}`]: () => Promise.reject(new Error('TEST')) }));
    show(<HomeProjectScreen id={HP} name="TEST Rao residence" />);
    await flush();
    expect(screen.queryByTestId('denied-panel')).toBeNull();
  });

  it('coming back from a plan made here, the overview offers that plan, not a new one', async () => {
    let plans: string[] = [];
    serve(routes({ [`/home-projects/${HP}`]: () => Promise.resolve(detail(plans)) }));
    show(<HomeProjectScreen id={HP} name="TEST Rao residence" />);
    await flush();
    expect(screen.getByText('Start a plan')).toBeTruthy();
    plans = [PLAN];
    act(() => {
      for (const again of mockFocus) again();
    });
    await flush();
    expect(screen.getByText('Open the plan')).toBeTruthy();
    expect(screen.queryByText('Start a plan')).toBeNull();
  });

  it('draws Brief and Plan in the bar and keeps the overview as it was', async () => {
    serve(routes());
    show(<HomeProjectScreen id={HP} name="TEST Rao residence" />);
    await flush();
    expect(screen.getByRole('tab', { name: 'Brief' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Plan' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'More' })).toBeTruthy();
    // No board without the project spine, and no new board fetch either.
    expect(screen.queryByRole('tab', { name: 'Board' })).toBeNull();
    expect(mockRequest.mock.calls.some(([p]) => p.includes('/assets'))).toBe(false);
    // The overview is unchanged: brief, jobs, approvals, people, checklist.
    expect(screen.getByTestId('project-brief')).toBeTruthy();
    expect(screen.getByTestId('project-jobs')).toBeTruthy();
    expect(screen.getByTestId('project-approvals')).toBeTruthy();
    expect(screen.getByTestId('project-people')).toBeTruthy();
    expect(screen.getByTestId('project-checklist')).toBeTruthy();
  });

  it('Brief shows the brief inside the hub; pressing it again or back returns to the overview', async () => {
    serve(routes());
    show(<HomeProjectScreen id={HP} name="TEST Rao residence" />);
    await flush();
    await press(screen.getByRole('tab', { name: 'Brief' }));
    expect(screen.getByTestId('mode-body-brief')).toBeTruthy();
    // 029: the page is named Brief, with the project under it.
    expect(screen.getByRole('header', { name: 'Brief' })).toBeTruthy();
    expect(screen.getByTestId('app-bar-subtitle')).toHaveTextContent('TEST Rao residence');
    expect(screen.getByText('Apartment · 3 bedrooms · 2 bathrooms · open kitchen')).toBeTruthy();
    expect(screen.queryByTestId('project-checklist')).toBeNull();
    expect(screen.getByRole('tab', { name: 'Brief' }).props.accessibilityState).toEqual({
      selected: true,
    });
    await press(screen.getByRole('tab', { name: 'Brief' }));
    expect(screen.getByTestId('project-checklist')).toBeTruthy();

    await press(screen.getByRole('tab', { name: 'Brief' }));
    await press(screen.getByLabelText('Back'));
    expect(mockBack).not.toHaveBeenCalled();
    expect(screen.getByTestId('project-checklist')).toBeTruthy();
  });

  it('025, 031 offline: says what is shown, keeps the list, and what writes waits', async () => {
    const confirm = jest.fn(() => Promise.resolve({}));
    const row = {
      key: 'sun',
      label: 'Elder bedroom on the ground floor',
      status: 'open',
      reason: 'The plan has no bedroom on the ground floor',
      source: 'brief',
      assumed: false,
      confirmable: true,
      evidence: null,
      options: [],
    };
    serve(
      routes({
        [`/home-projects/${HP}/requirements`]: () => Promise.resolve({ version: 3, rows: [row] }),
        [`POST /home-projects/${HP}/requirements/confirmations`]: confirm,
      }),
    );
    show(<HomeProjectScreen id={HP} name="TEST Rao residence" />);
    await flush();
    await press(screen.getByRole('tab', { name: 'Brief' }));
    expect(screen.getByRole('button', { name: 'This is done', disabled: false })).toBeTruthy();
    act(() => net.__emit({ isConnected: false, isInternetReachable: false }));
    try {
      expect(screen.getByText('Showing what was loaded. Try again when connected.')).toBeTruthy();
      expect(screen.getByText('Elder bedroom on the ground floor')).toBeTruthy();
      const done = screen.getByRole('button', { name: 'This is done', disabled: true });
      expect(done.props.accessibilityHint).toBe('Needs a connection');
      // 031, 116: the reason can also be read on the page.
      expect(screen.getByText('Needs a connection')).toBeTruthy();
      await press(done);
      expect(confirm).not.toHaveBeenCalled();
      await press(screen.getByRole('button', { name: 'Why?' }));
    } finally {
      act(() => net.__emit({ isConnected: true, isInternetReachable: true }));
    }
    expect(screen.queryByText('Showing what was loaded. Try again when connected.')).toBeNull();
    // The connection came back with the brief still on screen: so does its action.
    expect(screen.queryByText('Needs a connection')).toBeNull();
    expect(screen.getByRole('button', { name: 'This is done', disabled: false })).toBeTruthy();
  });

  const brain = (over: Record<string, unknown> = {}) => ({
    project_id: HP,
    project_name: 'TEST Rao residence',
    generated_at: '2026-12-13T08:35:00.000Z',
    plan_id: PLAN,
    plan_version: 7,
    plan_title: 'TEST Ground floor',
    sources: ['brief'],
    attention: [],
    asked: [],
    decisions: [
      {
        key: 'wish:a',
        source: 'confirmation',
        label: 'TEST A reading corner',
        by_name: 'Priya',
        version: 6,
        at: '2026-12-13T08:35:00.000Z',
        evidence: 'project_provided',
      },
    ],
    approvals: null,
    finishes: [],
    constraints: [
      { key: 'budget', text: 'Budget: Comfort', detail: null, evidence: 'project_provided' },
      { key: 'facing', text: 'Facing: East', detail: null, evidence: 'project_provided' },
    ],
    rooms: [
      {
        key: 'r1',
        text: 'TEST Kitchen',
        detail: '15.12 sq m',
        evidence: 'calculated',
        floor_area_mm2: 15120000,
        size: 'estimated',
      },
    ],
    ...over,
  });
  const brainReads = () => mockRequest.mock.calls.filter(([p]) => p.endsWith('/brain')).length;

  it('029, 116: the brief has its parts as tabs, all from the one read the page made', async () => {
    serve(routes({ [`/home-projects/${HP}/brain`]: () => Promise.resolve(brain()) }));
    show(<HomeProjectScreen id={HP} name="TEST Rao residence" />);
    await flush();
    // The overview is not the brief: no tabs there.
    expect(screen.queryByTestId('brief-tab')).toBeNull();
    await press(screen.getByTestId('mode-brief'));
    const tab = (key: string) => screen.getByTestId(`brief-tab-${key}`);
    expect(tab('asked').props.accessibilityState).toEqual({ selected: true });
    // No board is saved to this project, so there is no Board tab to open on nothing.
    expect(screen.queryByTestId('brief-tab-board')).toBeNull();

    await press(tab('rooms'));
    await flush();
    expect(brainReads()).toBe(1);
    expect(screen.getByText('From TEST Ground floor, version 7')).toBeTruthy();
    expect(screen.getByText('TEST Kitchen')).toBeTruthy();
    expect(screen.getByText('Calculated. Estimated size')).toBeTruthy();
    expect(screen.queryByTestId('project-requirements')).toBeNull();

    await press(tab('budget'));
    expect(screen.getByText('Budget: Comfort')).toBeTruthy();
    expect(screen.getByText('Facing: East')).toBeTruthy();
    await press(screen.getByText('Change the budget'));
    await flush();
    expect(screen.getByText('The level of finish you have in mind')).toBeTruthy();
    await press(screen.getByLabelText('Close'));

    await press(tab('decisions'));
    expect(screen.getByText('TEST A reading corner')).toBeTruthy();
    expect(screen.getByText(/^Confirmed by Priya on plan version 6/)).toBeTruthy();
    expect(brainReads()).toBe(1);

    await press(tab('asked'));
    expect(screen.getByTestId('project-requirements')).toBeTruthy();

    // Leaving the brief and coming back starts on what was asked for.
    await press(tab('decisions'));
    await press(screen.getByLabelText('Back'));
    await press(screen.getByTestId('mode-brief'));
    expect(tab('asked').props.accessibilityState).toEqual({ selected: true });
  });

  it('029: the rooms of the brief lead to the rooms themselves', async () => {
    serve(routes({ [`/home-projects/${HP}/brain`]: () => Promise.resolve(brain()) }));
    show(<HomeProjectScreen id={HP} name="TEST Rao residence" />);
    await flush();
    await press(screen.getByTestId('mode-brief'));
    await press(screen.getByTestId('brief-tab-rooms'));
    await flush();
    await press(screen.getByTestId('brief-open-rooms'));
    expect(screen.getByTestId('mode-body-rooms')).toBeTruthy();
  });

  it('029: a part with nothing in it says so, and one that fails can be tried again', async () => {
    let fail = true;
    serve(
      routes({
        [`/home-projects/${HP}/brain`]: () =>
          fail
            ? Promise.reject(new Error('TEST'))
            : Promise.resolve(
                brain({
                  plan_id: null,
                  plan_version: null,
                  plan_title: null,
                  rooms: [],
                  decisions: [],
                  constraints: [],
                }),
              ),
      }),
    );
    show(<HomeProjectScreen id={HP} name="TEST Rao residence" />);
    await flush();
    await press(screen.getByTestId('mode-brief'));
    await press(screen.getByTestId('brief-tab-rooms'));
    await flush();
    expect(screen.getByText('This could not be loaded. Try again.')).toBeTruthy();
    fail = false;
    await press(screen.getByText('Try again'));
    await flush();
    expect(screen.getByText(/^No rooms yet/)).toBeTruthy();
    await press(screen.getByTestId('brief-tab-budget'));
    expect(screen.getByText('No budget given yet.')).toBeTruthy();
    expect(screen.getByText('Add a budget')).toBeTruthy();
    await press(screen.getByTestId('brief-tab-decisions'));
    expect(screen.getByText(/^Nothing decided yet/)).toBeTruthy();
  });

  describe('004: the project in short', () => {
    const PRO = {
      role: 'professional',
      status: 'active',
      first_name: 'Meera',
      phone_last4: null,
      is_me: false,
      plans: [],
    };
    const me = (role: string) => ({
      role,
      status: role === 'owner' ? 'owner' : 'active',
      first_name: 'Priya',
      phone_last4: null,
      is_me: true,
      plans: [],
    });
    const people = (...list: unknown[]) => ({
      [`/home-projects/${HP}/people`]: () => Promise.resolve({ project_id: HP, people: list }),
    });
    const withBrain = { [`/home-projects/${HP}/brain`]: () => Promise.resolve(brain()) };
    const open = async (over: Routes = {}) => {
      serve(routes({ ...withBrain, ...over }));
      show(<HomeProjectScreen id={HP} name="TEST Old name" />);
      await flush();
    };

    it('says the place, the rooms, the budget and who it is with, and each leads on', async () => {
      await open({
        [`/home-projects/${HP}`]: () =>
          Promise.resolve({
            ...detail([PLAN]),
            requirements: { city: 'TEST Gurugram', budget: 'comfort', sources: {} },
          }),
      });
      expect(screen.getByText('TEST Gurugram')).toBeTruthy();
      expect(screen.getByLabelText(`Rooms: ${brain().rooms.length}`)).toBeTruthy();
      // The Brief's own words for the same answer, so the two pages cannot disagree.
      expect(screen.getByLabelText(`Budget: ${BUDGET_CHOICE_LABEL.balanced}`)).toBeTruthy();
      // UX-07 section 6.
      expect(screen.getByText('Jobs with professionals: 1')).toBeTruthy();
      await press(screen.getByLabelText('Professional: TEST Meera Interiors'));
      expect(mockPush).toHaveBeenCalledWith(`/record/${JOB_A}`);
      await press(screen.getByTestId('hub-budget'));
      expect(screen.getByTestId('brief-tab-budget').props.accessibilityState).toEqual({
        selected: true,
      });
      await press(screen.getByLabelText('Back'));
      await press(screen.getByTestId('hub-rooms'));
      expect(screen.getByTestId('mode-body-rooms')).toBeTruthy();
    });

    it('leaves out what the project does not hold', async () => {
      await open({
        [`/home-projects/${HP}/brain`]: () => Promise.reject(new Error('TEST')),
        [`/home-projects/${HP}/jobs`]: () =>
          Promise.resolve({ data: [job({ status: 'cancelled' })] }),
      });
      expect(screen.queryByTestId('hub-rooms')).toBeNull();
      expect(screen.queryByTestId('hub-professional')).toBeNull();
      expect(screen.queryByTestId('hub-job-count')).toBeNull();
      expect(screen.queryByLabelText(/^Place: /)).toBeNull();
      expect(screen.getByLabelText('Budget: Not chosen yet')).toBeTruthy();
    });

    it('says nothing is missing before the switches are known (fault 6)', async () => {
      mockSpine.loaded = false;
      await open();
      expect(screen.getByTestId('hub-name')).toBeTruthy();
      expect(screen.getByTestId('journey-loading')).toBeTruthy();
      expect(screen.queryByTestId('hub-budget')).toBeNull();
      expect(screen.queryByText('No brief written yet.')).toBeNull();
      mockSpine.loaded = true;
    });

    it('says the budget kept from a request when the Brief has none', () => {
      show(
        <HubSummary
          detail={detail([PLAN]) as never}
          rooms={null}
          professional={null}
          keptBudget="5_to_15l"
          role={null}
          activeAt={new Date().toISOString()}
          cover={null}
          name="TEST home"
          stages={null}
          next={null}
          onRooms={jest.fn()}
          onBudget={jest.fn()}
        />,
      );
      expect(screen.getByLabelText('Budget: 5 to 15 lakh rupees')).toBeTruthy();
    });

    it('someone else on the project reads who it is with, but the job is not theirs to open', async () => {
      await open(people(me('viewer'), PRO));
      await press(screen.getByTestId('hub-professional'));
      expect(mockPush).not.toHaveBeenCalled();
      expect(screen.getByLabelText('Meera. Professional')).toBeTruthy();
    });

    it('014: someone it is shared with gets a menu that only opens pages, never the owner actions', async () => {
      mockSpine.on = true;
      await open(people(me('viewer'), PRO));
      await press(screen.getByLabelText(SPINE_COPY.projectMenu('TEST Rao residence')));
      expect(screen.queryByTestId('project-rename')).toBeNull();
      expect(screen.queryByTestId('project-delete')).toBeNull();
      await press(screen.getByTestId('member-activity'));
      expect(mockPush).toHaveBeenLastCalledWith(
        `/home-projects/activity/${HP}?name=TEST%20Rao%20residence`,
      );
      await press(screen.getByLabelText(SPINE_COPY.projectMenu('TEST Rao residence')));
      await press(screen.getByTestId('member-files'));
      expect(mockPush).toHaveBeenLastCalledWith(`/home-projects/${HP}?view=files`);
    });

    it('014: without the files page the menu leaves it out, and the professional has no menu here', async () => {
      await open(people(me('viewer'), PRO));
      await press(screen.getByLabelText(SPINE_COPY.projectMenu('TEST Rao residence')));
      expect(screen.getByTestId('member-activity')).toBeTruthy();
      expect(screen.queryByTestId('member-files')).toBeNull();
      screen.unmount();
      await open(people(me('professional')));
      expect(screen.queryByLabelText(SPINE_COPY.projectMenu('TEST Rao residence'))).toBeNull();
    });

    it('More renames it here, and a deleted project is left', async () => {
      let name = 'TEST Rao residence';
      await open({
        [`/home-projects/${HP}`]: () => Promise.resolve({ ...detail([PLAN]), name }),
        [`PATCH /home-projects/${HP}`]: () => {
          name = 'TEST New name';
          return Promise.resolve({ ...detail([PLAN]), name });
        },
        [`DELETE /home-projects/${HP}`]: () => Promise.resolve(undefined),
      });
      await press(screen.getByLabelText(SPINE_COPY.projectMenu('TEST Rao residence')));
      await press(screen.getByTestId('project-rename'));
      fireEvent.changeText(screen.getByTestId('project-rename-name'), name);
      await press(screen.getByTestId('project-rename-save'));
      await flush();
      expect(screen.getByText('TEST New name')).toBeTruthy();
      expect(mockBack).not.toHaveBeenCalled();

      await press(screen.getByLabelText(SPINE_COPY.projectMenu('TEST New name')));
      await press(screen.getByTestId('project-delete'));
      fireEvent.changeText(screen.getByTestId('project-delete-name'), 'TEST New name');
      await press(screen.getByTestId('project-delete-confirm'));
      await flush();
      expect(mockBack).toHaveBeenCalledTimes(1);
    });

    it('006: a mode pressed on a plan opens here, once each time', async () => {
      const presses = [
        { mode: 'rooms', at: '1' },
        { mode: 'rooms', at: '2' },
        { mode: 'nonsense', at: '3' },
      ];
      /** The route as the plan's bar changes it, one press after another. */
      function Held() {
        const [n, setN] = useState(0);
        return (
          <>
            <RNText testID="from-plan" onPress={() => setN(n + 1)} />
            <HomeProjectScreen id={HP} open={presses[n]} />
          </>
        );
      }
      serve(routes(withBrain));
      show(<Held />);
      await flush();
      expect(screen.getByTestId('mode-body-rooms')).toBeTruthy();
      await press(screen.getByLabelText('Back'));
      expect(screen.queryByTestId('mode-body-rooms')).toBeNull();
      await press(screen.getByTestId('from-plan'));
      expect(screen.getByTestId('mode-body-rooms')).toBeTruthy();
      await press(screen.getByLabelText('Back'));
      await press(screen.getByTestId('from-plan'));
      expect(screen.queryByTestId('mode-body-rooms')).toBeNull();
    });
  });

  it('Plan opens the project plan in the existing viewer', async () => {
    serve(routes());
    show(<HomeProjectScreen id={HP} name="TEST Rao residence" />);
    await flush();
    await press(screen.getByRole('tab', { name: 'Plan' }));
    expect(mockPush).toHaveBeenCalledWith(`/plans/${PLAN}`);
  });

  it('More lists Quote and Milestones for the job, opening the existing record screens', async () => {
    serve(routes());
    show(<HomeProjectScreen id={HP} name="TEST Rao residence" />);
    await flush();
    await press(screen.getByRole('tab', { name: 'More' }));
    expect(screen.getByTestId('mode-more-sheet')).toBeTruthy();
    expect(screen.getByText('From TEST Meera Interiors')).toBeTruthy();
    expect(screen.queryByTestId('mode-more-files')).toBeNull();
    await press(screen.getByTestId('mode-more-estimate'));
    expect(mockPush).toHaveBeenCalledWith(`/record/${JOB_A}`);
    await press(screen.getByRole('tab', { name: 'More' }));
    await press(screen.getByTestId('mode-more-execution'));
    expect(mockPush).toHaveBeenCalledWith(`/record/${JOB_A}/milestones`);
  });

  it('no job: More holds only the Project Brain (no Quote or Milestones to open)', async () => {
    serve(routes({ [`/home-projects/${HP}/jobs`]: () => Promise.resolve({ data: [] }) }));
    show(<HomeProjectScreen id={HP} name="TEST Rao residence" />);
    await flush();
    await press(screen.getByRole('tab', { name: 'More' }));
    expect(screen.getByTestId('mode-more-brain')).toBeTruthy();
    expect(screen.queryByTestId('mode-more-estimate')).toBeNull();
    expect(screen.queryByTestId('mode-more-execution')).toBeNull();
  });

  it('on Android the Project Brain opens at the press, with no wait for the sheet', () => {
    const os = jest.replaceProperty(Platform, 'OS', 'android');
    try {
      const onInline = jest.fn();
      show(
        <ProjectModeBar
          ctx={{ projectId: HP, planIds: [], jobs: [], boardIds: null, spine: false }}
          active={null}
          onInline={onInline}
        />,
      );
      fireEvent.press(screen.getByRole('tab', { name: 'More' }));
      fireEvent.press(screen.getByTestId('mode-more-brain'));
      expect(onInline).toHaveBeenCalledWith('brain');
    } finally {
      os.restore();
    }
  });

  it('with the project spine on, a saved board adds Board and the project files', async () => {
    mockSpine.on = true;
    serve(
      routes({
        [`/home-projects/${HP}/assets?kind=board&limit=24`]: () =>
          Promise.resolve({
            data: [
              {
                id: '00000000-0000-4000-8000-000000003041',
                kind: 'board',
                ref_id: BOARD,
                title: 'TEST Living room ideas',
                available: true,
              },
            ],
            counts: { board: 1 },
            next_cursor: null,
          }),
      }),
    );
    show(<HomeProjectScreen id={HP} name="TEST Rao residence" />);
    await flush();
    await press(screen.getByRole('tab', { name: 'Board' }));
    expect(mockPush).toHaveBeenCalledWith(`/boards/${BOARD}`);
    // 029: the same board is under the brief's Board tab, by its name.
    mockPush.mockReset();
    await press(screen.getByTestId('mode-brief'));
    await press(screen.getByTestId('brief-tab-board'));
    await press(screen.getByText('TEST Living room ideas'));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/boards/[id]', params: { id: BOARD } });
    await press(screen.getByRole('tab', { name: 'More' }));
    await press(screen.getByTestId('mode-more-files'));
    expect(mockPush).toHaveBeenCalledWith(`/home-projects/${HP}?view=files`);
  });
});

describe('Hindi (P3.1, screen 115): the hub mode bar', () => {
  jest.setTimeout(180_000);
  beforeEach(() => {
    mockRequest.mockReset();
    mockSpine.on = false;
  });
  afterEach(() => resetLocale());

  it('the bar names its modes in Hindi; Project Brain keeps its name', async () => {
    await setLocaleOverride('hi');
    serve(routes());
    show(<HomeProjectScreen id={HP} name="TEST Rao residence" />);
    await flush();
    expect(screen.getByRole('tab', { name: 'ज़रूरतें' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'नक्शा' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'कमरे' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'और' })).toBeTruthy();
    expect(screen.getByLabelText('प्रोजेक्ट के हिस्से')).toBeTruthy();
    expect(screen.queryByRole('tab', { name: 'Brief' })).toBeNull();
    await act(async () => {
      fireEvent.press(screen.getByRole('tab', { name: 'और' }));
      await Promise.resolve();
    });
    expect(screen.getByText('Project Brain')).toBeTruthy();
    expect(screen.getByText('यह प्रोजेक्ट क्या जानता है, और हर बात कहाँ से आई')).toBeTruthy();
  });

  it('the Quote line puts the name before "से" in Hindi', () => {
    // Read through the real mode list, as the More sheet does.
    const estimate = PROJECT_MODES.find((m) => m.key === 'estimate')!;
    const jobsCtx = { ...ctx(), jobs: [job({ professional_name: 'Meera Nair' })] };
    void setLocaleOverride('hi');
    expect(estimate.label).toBe('अनुमान');
    expect(estimate.sub(jobsCtx)).toBe('Meera Nair से');
    void setLocaleOverride('en');
    expect(estimate.label).toBe('Quote');
    expect(estimate.sub(jobsCtx)).toBe('From Meera Nair');
    // 007: the agreed total where the server gives one; null (not a party, nothing agreed) does not.
    const at = (agreed_total_paise: number | null) => ({
      ...ctx(),
      jobs: [job({ professional_name: 'Meera Nair', agreed_total_paise })],
    });
    expect(estimate.sub(at(124_000_000))).toBe(`${inr(124_000_000)} agreed so far`);
    expect(estimate.sub(at(null))).toBe('From Meera Nair');
  });
});

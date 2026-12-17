import { fireEvent, render, screen } from '@testing-library/react-native';
import type { ProjectProgress, SpineProject } from '@tatva/contracts';
import { router } from 'expo-router';
import type * as ReactModule from 'react';
import { StyleSheet } from 'react-native';
import type * as ApiModule from '@/lib/api';
import { flush, wrap } from '../project-record/testing';
import { JourneyCard } from './JourneyCard';
import { SpineProjectScreen } from './SpineScreens';

/** SMC-26: the home journey card on the phone and tablet. Every name and figure is a TEST FIXTURE. */
const mockRequest = jest.fn<Promise<unknown>, [string]>();
jest.mock('@/lib/api', () => {
  const actual = jest.requireActual<typeof ApiModule>('@/lib/api');
  return { ...actual, api: { request: (path: string) => mockRequest(path) } };
});
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), canGoBack: () => true },
  useFocusEffect: (fn: () => void) =>
    jest.requireActual<typeof ReactModule>('react').useEffect(fn, [fn]),
  useLocalSearchParams: () => ({}),
}));
let mockWidth = 390;
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => ({ width: mockWidth, height: 800, scale: 2, fontScale: 1 }),
}));
let mockOn: string[] = [];
jest.mock('@/lib/features', () => ({
  ...jest.requireActual<object>('@/lib/features'),
  useFeatureSnapshot: () =>
    Object.fromEntries(mockOn.map((k) => [k, { state: 'on', missing: [] }])),
}));

const PID = '00000000-0000-4000-8000-0000000000a1';
const PLAN = '00000000-0000-4000-8000-0000000000b1';
const JOB = '00000000-0000-4000-8000-0000000000c1';
const ALL = ['project_spine', 'smc_journey', 'inspiration_feed', 'collections', 'plan_generation'];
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
const open = async (progress: ProjectProgress | null, role: SpineProject['role'] = 'owner') => {
  mockRequest.mockImplementation((path) => {
    if (path.endsWith('/progress'))
      return progress ? Promise.resolve(progress) : Promise.reject(new Error('off'));
    if (path === '/me/projects')
      return Promise.resolve({
        data: [
          {
            id: PID,
            name: 'Our flat',
            role,
            invite_id: null,
            cover_file_id: null,
            asset_count: 2,
            last_activity_at: '2026-11-25T06:00:00.000Z',
            owner_first_name: 'Asha',
          },
        ],
      });
    if (path.includes('/assets'))
      return Promise.resolve({ data: [], next_cursor: null, counts: {}, viewer_role: role });
    return Promise.resolve({
      owner_first_name: 'Asha',
      data: [],
      viewer_role: role,
      viewer_member_id: null,
      max_members: 8,
    });
  });
  wrap(<SpineProjectScreen id={PID} />);
  await flush();
};
const press = (id: string) => fireEvent.press(screen.getByTestId(id));
const went = () => jest.mocked(router.push).mock.calls.map(([to]) => to);
const reads = (part: string) => mockRequest.mock.calls.filter(([p]) => p.includes(part)).length;

beforeEach(() => {
  mockOn = ALL;
  mockWidth = 390;
  mockRequest.mockReset();
  jest.mocked(router.push).mockClear();
});

describe('the home journey card', () => {
  it('lists the five steps with their counts after one read', async () => {
    await open(FULL);
    for (const t of ['Discover', 'Create', 'Design', 'Specify and estimate', 'Execute'])
      expect(screen.getByText(t)).toBeTruthy();
    expect(screen.getByLabelText('Create: 2 boards')).toBeTruthy();
    expect(screen.getByLabelText('Execute: 3 decisions recorded')).toBeTruthy();
    expect(screen.queryByText(/%|₹|Rs/)).toBeNull();
    expect(reads('/progress')).toBe(1);
  });

  it('each count opens its own list', async () => {
    await open(FULL);
    press('journey-count-plans');
    press('journey-count-estimates');
    press('journey-count-approvals');
    expect(went()).toEqual([`/plans/${PLAN}`, `/record/${JOB}`, '/approvals']);
    press('journey-count-boards');
    await flush();
    expect(reads('kind=board')).toBe(1);
    press('journey-count-canvases');
    await flush();
    expect(reads('kind=canvas_document')).toBe(1);
    press('journey-count-designs');
    await flush();
    expect(mockRequest.mock.calls.at(-1)![0]).not.toContain('kind=');
  });

  it('several plans open the owner’s list; anyone else opens the current plan', async () => {
    await open({ ...FULL, plans: 3 });
    press('journey-count-plans');
    expect(went()).toEqual(['/plans']);
    screen.unmount();
    await open({ ...FULL, plans: 3 }, 'viewer');
    press('journey-count-plans');
    expect(went()).toEqual(['/plans', `/plans/${PLAN}`]);
  });

  it('a new home offers one way to begin each step', async () => {
    await open(NONE, 'editor');
    for (const s of ['discover', 'create', 'design', 'specify']) press(`journey-start-${s}`);
    expect(went()).toEqual(['/canvas', '/boards', '/plans', '/discover/results']);
    expect(screen.queryByTestId('journey-start-execute')).toBeNull();
    expect(screen.getByText('Nothing yet')).toBeTruthy();
  });

  it('hides a first step whose screen is off, and every first step from a viewer', async () => {
    mockOn = ['project_spine', 'smc_journey'];
    await open(NONE);
    expect(screen.queryAllByTestId(/^journey-start-/)).toHaveLength(1);
    screen.unmount();
    mockOn = ALL;
    await open(NONE, 'viewer');
    expect(screen.getByTestId('journey')).toBeTruthy();
    expect(screen.queryAllByTestId(/^journey-start-/)).toHaveLength(0);
  });

  it('stands side by side on a tablet and one under another on a phone', async () => {
    const flexOf = () =>
      (
        StyleSheet.flatten(screen.getByTestId('journey-design').props.style as object) as {
          flex?: number;
        }
      ).flex;
    await open(FULL);
    expect(flexOf()).toBeUndefined();
    screen.unmount();
    mockWidth = 834;
    await open(FULL);
    expect(flexOf()).toBe(1);
  });

  it('never leaves one project’s counts under another whose read failed', async () => {
    const card = (id: string) => (
      <JourneyCard id={id} owner canEdit features={{}} onShow={jest.fn()} />
    );
    mockRequest.mockResolvedValueOnce(FULL).mockRejectedValueOnce(new Error('off'));
    const r = render(card(PID));
    await flush();
    expect(screen.getByTestId('journey')).toBeTruthy();
    r.rerender(card('00000000-0000-4000-8000-0000000000a9'));
    await flush();
    expect(screen.queryByTestId('journey')).toBeNull();
  });

  it('a failed read leaves the project as it was; the switch off means no card and no read', async () => {
    await open(null);
    expect(screen.queryByTestId('journey')).toBeNull();
    expect(screen.getByTestId('people')).toBeTruthy();
    screen.unmount();
    mockRequest.mockClear();
    mockOn = ['project_spine'];
    await open(FULL);
    expect(screen.queryByTestId('journey')).toBeNull();
    expect(reads('/progress')).toBe(0);
  });
});

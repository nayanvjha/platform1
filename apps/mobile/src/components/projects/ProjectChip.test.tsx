import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import type * as React from 'react';
import { ApiError, NetworkError } from '@/lib/api';
import { CONTEXT_FRESH_MS, forgetProjectContext, projectContextApi } from '@/lib/project-context';
import ResultsScreen from '@/app/discover/results';
import * as Discovery from '@/lib/discovery';
import { spineApi } from '@/lib/project-spine';
import { MoodboardListScreen } from '../moodboards/MoodboardListScreen';
import { NewPlanScreen } from '../plans/NewPlanScreen';
import { BoardEditor } from '../boards/BoardEditor';
import { CanvasListScreen } from '../canvas/CanvasListScreen';
import { TemplatesScreen } from '../canvas/TemplatesScreen';
import { wrap as render } from '../project-record/testing';
import * as Chip from './ProjectChip';
import { chipName, ProjectChip } from './ProjectChip';
import { ProjectStart } from './ProjectStart';

/** INT-01: the project chip, and the read behind it (60 second memory, offline copy, 404). */
let mockSwitch = 'on';
jest.mock('@/lib/features', () => ({
  ...jest.requireActual<object>('@/lib/features'),
  useFeatures: () => ({
    mvx_project_context: { state: mockSwitch, missing: [] },
    ai: { state: 'on', missing: [] },
    ai_workspace: { state: 'on', missing: [] },
    mvx_ai_designer_entry: { state: 'on', missing: [] },
    mvx_moodboard_entry: { state: 'on', missing: [] },
    canvas_phone: { state: 'on', missing: [] },
  }),
}));
const mockCopies = new Map<string, unknown>();
let mockMember = 'member-1';
jest.mock('@/lib/offline-cache', () => ({
  ...jest.requireActual<object>('@/lib/offline-cache'),
  cacheScope: () => mockMember,
  readCache: (key: string) =>
    Promise.resolve(
      mockCopies.has(key)
        ? { value: mockCopies.get(key), savedAt: '2026-12-22T09:00:00.000Z' }
        : null,
    ),
  writeCache: (key: string, value: unknown) => void mockCopies.set(key, value),
  dropCache: (key: string) => void mockCopies.delete(key),
}));
jest.mock('@/lib/auth', () => ({
  ...jest.requireActual<object>('@/lib/auth'),
  useAuth: () => ({ state: { kind: 'signed_in', me: { active_role: 'homeowner' } } }),
}));
let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<typeof React>('react');
  return {
    router: { push: jest.fn(), setParams: jest.fn(), back: jest.fn(), canGoBack: () => true },
    useLocalSearchParams: () => mockParams,
    useNavigation: () => ({ addListener: () => () => undefined, dispatch: jest.fn() }),
    useFocusEffect: (cb: () => void | (() => void)) => useEffect(cb, [cb]),
  };
});

const ID = '11111111-1111-4111-8111-111111111111';
const context = {
  context_version: 1 as const,
  project: { id: ID, name: 'My home', kind: 'project' as const },
  place: { city: 'Indore' },
};
const read = jest.spyOn(projectContextApi, 'read');
const list = jest.spyOn(spineApi, 'projects');
const project = (n: number, over: object = {}) =>
  ({ id: `p${n}`, name: `Home ${n}`, role: 'owner', invite_id: null, ...over }) as never;

beforeEach(() => {
  mockSwitch = 'on';
  mockMember = 'member-1';
  mockCopies.clear();
  forgetProjectContext(ID);
  jest.clearAllMocks();
  read.mockReset().mockResolvedValue(context);
  list.mockReset().mockResolvedValue({ data: [] });
});

describe('ProjectChip', () => {
  it('draws and asks nothing while the switch is off', () => {
    mockSwitch = 'off';
    render(<ProjectChip projectId={ID} />);
    expect(screen.queryByTestId(/^project-chip/)).toBeNull();
    expect(read).not.toHaveBeenCalled();
  });

  it('names the project and its city, and opens the project', async () => {
    render(<ProjectChip projectId={ID} />);
    expect(await screen.findByText('My home, Indore')).toBeTruthy();
    fireEvent.press(screen.getByLabelText('Project My home, open'));
    expect(router.push).toHaveBeenCalledWith(`/home-projects/${ID}`);
  });

  it('shortens a long name on screen and speaks it whole', async () => {
    const name = 'Grandmother house in the hills';
    read.mockResolvedValue({ ...context, place: undefined, project: { ...context.project, name } });
    render(<ProjectChip projectId={ID} />);
    expect(await screen.findByText('Grandmother house in…')).toBeTruthy();
    expect(screen.getByLabelText(`Project ${name}, open`)).toBeTruthy();
    expect(Array.from(chipName('x'.repeat(23)))).toHaveLength(22);
    expect(chipName('x'.repeat(22))).toBe('x'.repeat(22));
  });

  it('asks once a minute, and again after a change to the project', async () => {
    const now = jest.spyOn(Date, 'now').mockReturnValue(1_000_000);
    const show = async () => {
      const view = render(<ProjectChip projectId={ID} />);
      await screen.findByTestId('project-chip');
      view.unmount();
    };
    await show();
    await show();
    expect(read).toHaveBeenCalledTimes(1);
    now.mockReturnValue(1_000_000 + CONTEXT_FRESH_MS);
    await show();
    expect(read).toHaveBeenCalledTimes(2);
    forgetProjectContext(ID);
    await show();
    expect(read).toHaveBeenCalledTimes(3);
    now.mockRestore();
  });

  it("never shows one member's project to the next member on the phone", async () => {
    const first = render(<ProjectChip projectId={ID} />);
    await screen.findByTestId('project-chip');
    first.unmount();
    mockMember = 'member-2';
    mockCopies.clear();
    read.mockRejectedValue(new ApiError('NOT_FOUND', 404, 'r'));
    render(<ProjectChip projectId={ID} />);
    expect(await screen.findByText('Project unavailable')).toBeTruthy();
    expect(screen.queryByText(/My home/)).toBeNull();
  });

  it('offline shows the kept copy with its time; with none, the tool goes on without it', async () => {
    mockCopies.set(`project-context-${ID}`, context);
    read.mockRejectedValue(new NetworkError('r', false));
    const view = render(<ProjectChip projectId={ID} />);
    expect(await screen.findByText('Saved copy, 2:30 pm')).toBeTruthy();
    view.unmount();
    mockCopies.clear();
    render(<ProjectChip projectId={ID} />);
    expect(await screen.findByText('Project unavailable')).toBeTruthy();
  });

  it('with no project it offers the ones the member can add to, and stays on the tool', async () => {
    list.mockResolvedValue({
      data: [project(1), project(2, { role: 'viewer' }), project(3, { invite_id: 'i' })],
    });
    render(<ProjectChip projectId={null} />);
    expect(read).not.toHaveBeenCalled();
    fireEvent.press(screen.getByText('Choose a project'));
    fireEvent.press(await screen.findByText('Home 1'));
    expect(screen.queryByText('Home 2')).toBeNull();
    expect(screen.queryByText('Home 3')).toBeNull();
    expect(router.setParams).toHaveBeenCalledWith({ project: 'p1' });
    expect(router.push).not.toHaveBeenCalled();
  });

  it('offers a search from eight projects', async () => {
    list.mockResolvedValue({ data: [1, 2, 3, 4, 5, 6, 7, 8].map((n) => project(n)) });
    render(<ProjectChip projectId={null} />);
    fireEvent.press(screen.getByText('Choose a project'));
    await screen.findByText('Home 8');
    fireEvent.changeText(screen.getByLabelText('Find a project'), 'home 3');
    expect(screen.getByText('Home 3')).toBeTruthy();
    expect(screen.queryByText('Home 8')).toBeNull();
  });

  it('a new project is made without leaving the tool', async () => {
    jest.useFakeTimers();
    const create = jest.spyOn(spineApi, 'create').mockResolvedValue({ id: 'new' } as never);
    render(<ProjectChip projectId={null} />);
    fireEvent.press(screen.getByText('Choose a project'));
    fireEvent.press(await screen.findByTestId('choose-new'));
    act(() => void jest.advanceTimersByTime(400));
    fireEvent.changeText(screen.getByTestId('new-project-name'), 'Lake house');
    fireEvent.press(screen.getByTestId('new-project-create'));
    await waitFor(() => expect(router.setParams).toHaveBeenCalledWith({ project: 'new' }));
    expect(create).toHaveBeenCalledWith('Lake house');
    expect(router.push).not.toHaveBeenCalled();
    jest.useRealTimers();
  });
});

/** The tree as drawn. React's generated field ids differ between two renders, so they are levelled. */
const tree = () => JSON.stringify(screen.toJSON()).replace(/_r_[0-9a-z]+_/g, '_id_');

/**
 * FR-9, the adoption table (phone). Each screen, its file, and the test that proves its chip.
 * Moodboards, New plan, New board, Canvases, Canvas templates: below.
 * Tatva AI start (`ai-workspace/DesignerFlow.tsx`): `lib/ai-designer-flow.test.tsx`.
 * Enquiry (`messaging/ConsultationScreen.tsx`): `lib/consultation.test.tsx`.
 * Professionals for a look (`app/discover/look.tsx`): `boards/find-pros.test.tsx`.
 * Not adopted: Tatva AI results (the workspace project answer names no home project) and Wall
 * Studio (not on the phone, and it has no project to save into).
 */
describe('the tools that name their project', () => {
  const tools: [string, (id: string | null) => React.ReactElement][] = [
    ['Moodboards', (id) => <MoodboardListScreen projectId={id} />],
    ['New plan', (id) => <NewPlanScreen projectId={id} />],
    ['New board', (id) => <BoardEditor projectId={id ?? undefined} />],
    ['Canvases', (id) => <CanvasListScreen projectId={id ?? ''} />],
    ['Canvas templates', (id) => <TemplatesScreen projectId={id} />],
  ];
  it.each(tools)('%s: names the project, and offers one when there is none', async (_, tool) => {
    const view = render(tool(ID));
    expect(await screen.findByText('My home, Indore')).toBeTruthy();
    expect(read).toHaveBeenCalledWith(ID);
    view.unmount();
    render(tool(null));
    expect(await screen.findByText('Choose a project')).toBeTruthy();
  });
  it.each(tools)('%s: shows nothing new while the switch is off', async (_, tool) => {
    mockSwitch = 'off';
    render(tool(ID));
    await act(async () => Promise.resolve());
    expect(screen.queryByTestId(/^project-chip/)).toBeNull();
    expect(read).not.toHaveBeenCalled();
    // AC-7: the tree is the one the screen drew before it had a chip.
    const off = tree();
    screen.unmount();
    const without = jest.spyOn(Chip, 'ProjectChip').mockImplementation(() => null);
    render(tool(ID));
    await act(async () => Promise.resolve());
    expect(tree()).toBe(off);
    without.mockRestore();
  });
});

describe('opened from a project (INT-01 walk steps 1 and 2)', () => {
  it('Tatva AI and the directory are told which project it was', () => {
    render(<ProjectStart projectId={ID} planIds={[]} />);
    fireEvent.press(screen.getByTestId('project-start-picture'));
    expect(router.push).toHaveBeenLastCalledWith({
      pathname: '/ai/designer',
      params: { home_project: ID },
    });
    fireEvent.press(screen.getByTestId('project-start-ask'));
    expect(router.push).toHaveBeenLastCalledWith({
      pathname: '/discover/results',
      params: { project: ID },
    });
  });

  it('the directory names the project, and asks for none when opened by itself', async () => {
    mockParams = { project: ID };
    render(<ResultsScreen />);
    await waitFor(() => expect(screen.getByTestId('project-chip')).toBeTruthy());
    expect(screen.getByText('My home, Indore')).toBeTruthy();
    screen.unmount();
    mockParams = {};
    render(<ResultsScreen />);
    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.queryByTestId('project-chip')).toBeNull();
    expect(screen.queryByTestId('project-chip-choose')).toBeNull();
  });

  it('the directory starts in the city of the project, as a filter that can be taken away', async () => {
    const on = jest.spyOn(Discovery, 'directoryOn').mockReturnValue(true);
    const asked = jest
      .spyOn(Discovery.discoveryApi, 'list')
      .mockResolvedValue({ data: [], next_cursor: null, meta: null });
    read.mockResolvedValue({ ...context, place: { city: 'Gurgaon' } });
    mockParams = { project: ID };
    render(<ResultsScreen />);
    await waitFor(() => expect(asked).toHaveBeenCalled());
    // Another name for a city is still that city.
    expect(asked.mock.lastCall![0]).toMatchObject({ city: 'gurugram' });
    fireEvent.press(screen.getByLabelText('Remove filter: Gurugram'));
    await waitFor(() => expect(asked.mock.lastCall![0].city ?? null).toBeNull());
    expect(screen.queryByLabelText('Remove filter: Gurugram')).toBeNull();
    screen.unmount();

    // While the directory is off, the older list takes no city, so none is chosen.
    asked.mockClear();
    on.mockReturnValue(false);
    render(<ResultsScreen />);
    await waitFor(() => expect(screen.getByTestId('project-chip')).toBeTruthy());
    expect(screen.queryByLabelText('Remove filter: Gurugram')).toBeNull();
    expect(asked).not.toHaveBeenCalled();
    on.mockRestore();
    asked.mockRestore();
  });
});

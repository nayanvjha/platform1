import { act, render, screen } from '@testing-library/react-native';
import type { SpineProject } from '@tatva/contracts';
import { type Text } from 'react-native';
import { ApiError, NetworkError } from '@/lib/api';
import ProjectLinkRoute from '@/app/projects/[id]';
import { forgetKnownProjects, noteOwnProjects } from './known-projects';

const ID = '00000000-0000-4000-8000-000000000001';
let mockOn = true;
let mockLoaded = true;
let mockAuth: { kind: string } = { kind: 'signed_in' };
let mockParams: Record<string, string> = {};
const mockRequest = jest.fn<Promise<unknown>, [string]>();
jest.mock('@/lib/api', () => ({
  ...jest.requireActual<object>('@/lib/api'),
  api: { request: (path: string) => mockRequest(path) },
}));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ state: mockAuth }) }));
jest.mock('@/lib/features', () => ({
  useFeatures: () => ({}),
  useFeaturesLoaded: () => mockLoaded,
  featureOn: () => mockOn,
}));
jest.mock('expo-router', () => {
  const { Text: T } = jest.requireActual<{ Text: typeof Text }>('react-native');
  return {
    useLocalSearchParams: () => mockParams,
    Redirect: ({ href }: { href: string }) => <T>{`to ${href}`}</T>,
  };
});
jest.mock('@/components/discovery/ProjectScreen', () => {
  const { Text: T } = jest.requireActual<{ Text: typeof Text }>('react-native');
  return { ProjectScreen: ({ id }: { id: string }) => <T>{`portfolio ${id}`}</T> };
});

const found = (kind: string) => ({ kind, id: ID, project_id: null, href_hint: null });
const open = async () => {
  render(<ProjectLinkRoute />);
  await act(async () => Promise.resolve());
};

beforeEach(() => {
  mockOn = true;
  mockLoaded = true;
  mockAuth = { kind: 'signed_in' };
  mockParams = { id: ID };
  mockRequest.mockReset();
  forgetKnownProjects();
});
afterEach(() => jest.useRealTimers());

describe('an old /projects/<id> link (UX-07 FR-3)', () => {
  it.each([
    ['project', `to /home-projects/${ID}`],
    ['job', `to /record/${ID}`],
    ['portfolio_work', `portfolio ${ID}`],
  ])('opens a %s', async (kind, text) => {
    mockRequest.mockResolvedValue(found(kind));
    await open();
    expect(mockRequest).toHaveBeenCalledWith(`/resolve/project/${ID}`);
    expect(screen.getByText(text)).toBeTruthy();
  });

  it('opens a project this phone has already read without asking, and forgets one that left the list', async () => {
    const one = { id: ID, invite_id: null } as SpineProject;
    noteOwnProjects([one]);
    render(<ProjectLinkRoute />);
    expect(screen.getByText(`to /home-projects/${ID}`)).toBeTruthy();
    expect(mockRequest).not.toHaveBeenCalled();
    screen.unmount();
    // An invitation not answered yet is not the member's own project.
    noteOwnProjects([{ ...one, invite_id: 'i-1' }]);
    mockRequest.mockResolvedValue(found('portfolio_work'));
    await open();
    expect(mockRequest).toHaveBeenCalledTimes(1);
    expect(screen.getByText(`portfolio ${ID}`)).toBeTruthy();
  });

  it('opens the public page at once when the answer is refused', async () => {
    mockRequest.mockRejectedValue(new ApiError('NOT_FOUND', 404, 'r'));
    await open();
    expect(screen.getByText(`portfolio ${ID}`)).toBeTruthy();
    expect(mockRequest).toHaveBeenCalledTimes(1);
  });

  it('asks once more when the first try got no answer', async () => {
    jest.useFakeTimers();
    mockRequest.mockRejectedValueOnce(new NetworkError('r', false));
    mockRequest.mockResolvedValue(found('project'));
    await open();
    expect(screen.getByTestId('project-link-wait')).toBeTruthy();
    await act(() => jest.advanceTimersByTimeAsync(1500));
    expect(screen.getByText(`to /home-projects/${ID}`)).toBeTruthy();
  });

  it('waits a moment for the switches when the app has just opened', () => {
    jest.useFakeTimers();
    mockLoaded = false;
    mockOn = false;
    render(<ProjectLinkRoute />);
    expect(screen.getByTestId('project-link-wait')).toBeTruthy();
    act(() => jest.advanceTimersByTime(2500));
    expect(screen.getByText(`portfolio ${ID}`)).toBeTruthy();
  });

  it('asks nothing for a visitor, a photo link, or while the switch is off', async () => {
    mockAuth = { kind: 'signed_out' };
    await open();
    expect(screen.getByText(`portfolio ${ID}`)).toBeTruthy();
    mockAuth = { kind: 'signed_in' };
    mockParams = { id: ID, image: 'i1' };
    await open();
    mockParams = { id: ID };
    mockOn = false;
    await open();
    expect(mockRequest).not.toHaveBeenCalled();
  });

  it('does not wait for ever, and a late answer still opens the member’s own project', async () => {
    jest.useFakeTimers();
    let answer: (v: unknown) => void = () => undefined;
    mockRequest.mockReturnValue(new Promise((r) => (answer = r)));
    render(<ProjectLinkRoute />);
    expect(screen.getByTestId('project-link-wait')).toBeTruthy();
    act(() => jest.advanceTimersByTime(2500));
    expect(screen.getByText(`portfolio ${ID}`)).toBeTruthy();
    await act(async () => {
      answer(found('project'));
      await Promise.resolve();
    });
    expect(screen.getByText(`to /home-projects/${ID}`)).toBeTruthy();
  });

  // UX-07 AC-3: ten legacy links, five to projects and five to portfolio work. TEST FIXTURES.
  it.each(
    Array.from({ length: 10 }, (_, i) => ({
      id: `00000000-0000-4000-8000-0000000001${String(i).padStart(2, '0')}`,
      kind: i < 5 ? 'project' : 'portfolio_work',
    })),
  )('legacy link to a $kind, $id, opens the correct screen', async ({ id, kind }) => {
    mockParams = { id };
    mockRequest.mockResolvedValue({ kind, id, project_id: null, href_hint: null });
    await open();
    expect(mockRequest).toHaveBeenCalledWith(`/resolve/project/${id}`);
    expect(
      screen.getByText(kind === 'project' ? `to /home-projects/${id}` : `portfolio ${id}`),
    ).toBeTruthy();
  });
});

import { act, render, screen } from '@testing-library/react-native';
import { type Text } from 'react-native';
import ProjectLinkRoute from '@/app/projects/[id]';

const ID = '00000000-0000-4000-8000-000000000001';
let mockOn = true;
let mockAuth: { kind: string } = { kind: 'signed_in' };
let mockParams: Record<string, string> = {};
const mockRequest = jest.fn<Promise<unknown>, [string]>();
jest.mock('@/lib/api', () => ({ api: { request: (path: string) => mockRequest(path) } }));
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ state: mockAuth }) }));
jest.mock('@/lib/features', () => ({ useFeatures: () => ({}), featureOn: () => mockOn }));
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
  mockAuth = { kind: 'signed_in' };
  mockParams = { id: ID };
  mockRequest.mockReset();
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

  it('opens the public page when the answer is refused or the phone is offline', async () => {
    mockRequest.mockRejectedValue(new Error('404'));
    await open();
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

  it('does not wait for ever: a late answer leaves the public page open', async () => {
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
    expect(screen.getByText(`portfolio ${ID}`)).toBeTruthy();
  });
});

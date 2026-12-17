import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AiDesignLink } from '@/components/ai/AiDesignLink';
import type * as ApiModule from '@/lib/api';
import { isReturnPath, signInFlow } from '@/lib/sign-in-flow';

/** `/ai/designs/{id}` and the A1 link paths (prompt 70.10, A1-PLAN T18, T19, D-A1-11, D-A1-26). */

const mockRequest = jest.fn<Promise<unknown>, [string, unknown?]>();
jest.mock('@/lib/api', () => {
  const actual = jest.requireActual<typeof ApiModule>('@/lib/api');
  return { ...actual, api: { request: (path: string, opts?: unknown) => mockRequest(path, opts) } };
});

const mockReplace = jest.fn<void, unknown[]>();
jest.mock('expo-router', () => ({
  router: {
    replace: (...a: unknown[]) => mockReplace(...a),
    back: jest.fn(),
    canGoBack: () => false,
    push: jest.fn(),
  },
}));

const mockAuth: { state: { kind: string } } = { state: { kind: 'signed_in' } };
jest.mock('@/lib/auth', () => ({ useAuth: () => mockAuth }));

const { ApiError, NetworkError } = jest.requireActual<typeof ApiModule>('@/lib/api');
const ID = '00000000-0000-4000-8000-000000000601';
const run = (status: string) => ({
  id: ID,
  capability: 'room_redesign',
  status,
  created_at: '2026-10-28T08:00:00.000Z',
  kept_count: 1,
  cover_output_id: null,
  progress: { stage: 'storing', concepts_ready: 1, concepts_total: 1 },
  output: null,
  outputs: [],
  provenance: {},
  error_code: null,
  finished_at: null,
});

const metrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};
const show = () =>
  render(
    <SafeAreaProvider initialMetrics={metrics}>
      <AiDesignLink id={ID} />
    </SafeAreaProvider>,
  );
const flush = async () => {
  await act(async () => {
    for (let i = 0; i < 6; i += 1) await Promise.resolve();
  });
};

beforeEach(() => {
  mockRequest.mockReset();
  mockReplace.mockReset();
  mockAuth.state = { kind: 'signed_in' };
  signInFlow.reset();
});

describe('/ai/designs/{id}', () => {
  it('a finished design opens AI-10 at that design', async () => {
    // AiRun has more fields than this fixture; the screen only needs id and status.
    mockRequest.mockImplementation(() => Promise.resolve(run('done')));
    show();
    await flush();
    expect(mockRequest).toHaveBeenCalledWith(`/ai/runs/${ID}`, expect.anything());
    expect(mockReplace).toHaveBeenCalledWith({ pathname: '/ai/history', params: { focus: ID } });
  });

  it('a design being made shows its steps, reads again, and opens once it is finished', async () => {
    jest.useFakeTimers();
    try {
      mockRequest.mockImplementationOnce(() =>
        Promise.resolve({
          ...run('running'),
          progress: { stage: 'generating' },
          project_name: 'Patel flat',
        }),
      );
      mockRequest.mockImplementation(() => Promise.resolve(run('done')));
      show();
      await flush();
      expect(screen.getByText('For: Patel flat')).toBeTruthy(); // 047 V2
      expect(screen.getByText('Making it now')).toBeTruthy();
      expect(screen.getByLabelText('Reading the photo, Done')).toBeTruthy();
      expect(screen.getByLabelText('Making the redesign, Now')).toBeTruthy();
      expect(screen.getByLabelText('Checking the result, Next')).toBeTruthy();
      expect(mockReplace).not.toHaveBeenCalled();
      act(() => jest.advanceTimersByTime(2_100));
      await flush();
      expect(mockReplace).toHaveBeenCalledWith({ pathname: '/ai/history', params: { focus: ID } });
    } finally {
      jest.useRealTimers();
    }
  });

  it('Cancel stops it and the page says so', async () => {
    mockRequest.mockImplementationOnce(() => Promise.resolve(run('queued')));
    mockRequest.mockImplementation(() => Promise.resolve(run('cancelled')));
    show();
    await flush();
    expect(screen.getByText('Waiting to start')).toBeTruthy();
    fireEvent.press(screen.getByTestId('run-cancel'));
    await flush();
    expect(mockRequest).toHaveBeenCalledWith(
      `/ai/runs/${ID}/cancel`,
      expect.objectContaining({ method: 'POST' }),
    );
    expect(screen.getByText('You cancelled this')).toBeTruthy();
    expect(screen.getByText('Nothing was used up.')).toBeTruthy();
  });

  it('one that did not work says why, what was used, and starts a new one', async () => {
    mockRequest.mockImplementation(() =>
      Promise.resolve({ ...run('failed'), error_code: 'INTERNAL' }),
    );
    show();
    await flush();
    expect(screen.getByText('This did not work')).toBeTruthy();
    expect(screen.getByText('We could not make this redesign. Please try again.')).toBeTruthy();
    expect(screen.getByText('Nothing was used up.')).toBeTruthy();
    fireEvent.press(screen.getByTestId('run-try-again'));
    expect(mockReplace).toHaveBeenCalledWith({
      pathname: '/ai/room-photo',
      params: { intent: 'redesign' },
    });
  });

  it('missing, deleted or another person\'s: "This is no longer available." with the way to AI-10', async () => {
    mockRequest.mockImplementation(() =>
      Promise.reject(new ApiError('AI_RUN_NOT_FOUND', 404, 'gone')),
    );
    show();
    await flush();
    expect(screen.getByText('This is no longer available.')).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: 'Go to My Tatva AI designs' }));
    expect(mockReplace).toHaveBeenCalledWith('/ai/history');
  });

  it('no connection: an error with Try again, which reads again', async () => {
    mockRequest.mockImplementationOnce(() => Promise.reject(new NetworkError('offline', false)));
    mockRequest.mockImplementation(() => Promise.resolve(run('done')));
    show();
    await flush();
    expect(screen.getByText("We couldn't open this Tatva AI design")).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: /Try again/ }));
    await flush();
    expect(mockReplace).toHaveBeenCalledWith({ pathname: '/ai/history', params: { focus: ID } });
  });

  it('signed out: sign in first, then back to this link', async () => {
    mockAuth.state = { kind: 'signed_out' };
    show();
    await flush();
    expect(mockRequest).not.toHaveBeenCalled();
    expect(mockReplace).toHaveBeenCalledWith('/sign-in');
  });
});

describe('link paths (70.10)', () => {
  it('each in-scope path has a route file, so tatva://{path} opens it', () => {
    const app = join(__dirname, '..', 'app');
    for (const file of ['ideas/[id].tsx', 'boards/[id]/index.tsx', 'ai/designs/[id].tsx'])
      expect(existsSync(join(app, file))).toBe(true);
  });

  it('sign-in returns to an idea, a board and a Tatva AI design by id, and nothing else new', () => {
    expect(isReturnPath(`/ideas/${ID}`)).toBe(true);
    expect(isReturnPath(`/boards/${ID}`)).toBe(true);
    expect(isReturnPath(`/ai/designs/${ID}`)).toBe(true);
    expect(isReturnPath('/ai/designs/kavya-rao')).toBe(false);
    expect(isReturnPath(`/boards/${ID}/edit`)).toBe(false);
    expect(isReturnPath('/ai/history')).toBe(false);
  });
});

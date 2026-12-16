import { act, renderHook } from '@testing-library/react-native';
import { AppState } from 'react-native';
import type * as ApiModule from '@/lib/api';
import type * as ScreenFocus from './screen-focus';
import {
  resetVerificationCache,
  SETTLED_POLL_MS,
  useVerificationDashboard,
  useVerificationStatus,
  WAITING_POLL_MS,
} from './verification';

/** The professional's standing follows the decision while the page is open (TATVA-DOCS/51 B). */

const mockRequest = jest.fn<Promise<unknown>, [string]>();
jest.mock('@/lib/api', () => ({
  ...jest.requireActual<typeof ApiModule>('@/lib/api'),
  api: { request: (path: string) => mockRequest(path) },
}));
const { useScreenInFront } = jest.requireMock<{
  useScreenInFront: jest.MockedFunction<typeof ScreenFocus.useScreenInFront>;
}>('./screen-focus');

const flush = async (ms = 0) => {
  await act(async () => {
    if (ms) jest.advanceTimersByTime(ms);
    for (let i = 0; i < 12; i += 1) await Promise.resolve();
  });
};
beforeEach(() => {
  jest.useFakeTimers();
  resetVerificationCache();
  mockRequest.mockReset();
  useScreenInFront.mockReturnValue(true);
  jest.spyOn(AppState, 'addEventListener').mockReturnValue({ remove: jest.fn() });
  Object.defineProperty(AppState, 'currentState', { value: 'active', configurable: true });
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const status = (s: string) => ({ verification_status: s, current_case: { status: s } });

it('reads once on opening, then every 5 seconds while staff decide, and slowly after', async () => {
  let now = 'pending';
  mockRequest.mockImplementation(() => Promise.resolve(status(now)));
  const { result } = renderHook(() => useVerificationStatus({ live: true }));
  await flush();
  await flush();
  expect(mockRequest).toHaveBeenCalledTimes(1);
  now = 'verified';
  await flush(WAITING_POLL_MS);
  expect(result.current.view!.verification_status).toBe('verified');
  const after = mockRequest.mock.calls.length;
  await flush(WAITING_POLL_MS);
  expect(mockRequest).toHaveBeenCalledTimes(after);
  await flush(SETTLED_POLL_MS);
  expect(mockRequest).toHaveBeenCalledTimes(after + 1);
});

it('never polls for the documents form, or behind another screen', async () => {
  mockRequest.mockResolvedValue(status('pending'));
  renderHook(() => useVerificationStatus());
  useScreenInFront.mockReturnValue(false);
  renderHook(() => useVerificationStatus({ live: true }));
  await flush();
  await flush(SETTLED_POLL_MS * 2);
  expect(mockRequest).toHaveBeenCalledTimes(2);
});

it('never asks twice at once, and waits longer after a failure', async () => {
  const slow: ((v: unknown) => void)[] = [];
  mockRequest.mockResolvedValueOnce(status('pending'));
  renderHook(() => useVerificationStatus({ live: true }));
  await flush();
  mockRequest.mockImplementation(() => new Promise((resolve) => slow.push(resolve)));
  await flush(WAITING_POLL_MS);
  await flush(WAITING_POLL_MS * 4);
  expect(mockRequest).toHaveBeenCalledTimes(2);
  mockRequest.mockRejectedValue(new Error('down'));
  slow[0]!(status('pending'));
  await flush();
  await flush(WAITING_POLL_MS);
  expect(mockRequest).toHaveBeenCalledTimes(3);
  await flush(WAITING_POLL_MS);
  expect(mockRequest).toHaveBeenCalledTimes(3);
  await flush(WAITING_POLL_MS);
  expect(mockRequest).toHaveBeenCalledTimes(4);
});

it('the dashboard chip follows too', async () => {
  let state = 'pending';
  mockRequest.mockImplementation(() => Promise.resolve({ chip: { state } }));
  const { result } = renderHook(() => useVerificationDashboard());
  await flush();
  state = 'verified';
  await flush(WAITING_POLL_MS);
  expect(result.current.dash!.chip.state).toBe('verified');
});

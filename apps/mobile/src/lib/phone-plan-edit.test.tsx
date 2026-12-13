import { act, renderHook } from '@testing-library/react-native';
import type { AppFeature, FeatureFlagId } from '@tatva/contracts';
import { AppState, type AppStateStatus } from 'react-native';
import type * as ApiModule from '@/lib/api';
import { refreshFeatures, resetFeatures, type Features } from './features';
import { phonePlanEditOn, usePhonePlanEdit } from './plans';

// AHS-P08.2 (D-AHS-17): the phone plan editing switch fails closed. It is off before the first
// answer from GET /app/features, when that answer cannot be read, when the API does not know the
// switch, and when staff turn it off; it follows a staff change on the next return to the
// foreground, with no store release.

type Opts = { method?: string; body?: unknown };
const mockRequest = jest.fn<Promise<unknown>, [string, Opts?]>();
jest.mock('@/lib/api', () => {
  const actual = jest.requireActual<typeof ApiModule>('@/lib/api');
  return { ...actual, api: { request: (path: string, opts?: Opts) => mockRequest(path, opts) } };
});
jest.mock('@/lib/analytics', () => ({ track: jest.fn(), useScreenView: () => undefined }));
const { ApiError, NetworkError } = jest.requireActual<typeof ApiModule>('@/lib/api');

const on: AppFeature = { state: 'on', missing: [] };
const off: AppFeature = { state: 'off', missing: [] };
const flags = (ids: FeatureFlagId[], value: AppFeature = on): Features =>
  Object.fromEntries(ids.map((id) => [id, value]));
const editOn = flags(['plan_app_viewer', 'phone_plan_edit']);

let foreground: ((s: AppStateStatus) => void) | null = null;

beforeEach(() => {
  resetFeatures();
  mockRequest.mockReset();
  foreground = null;
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, cb) => {
    foreground = cb as (s: AppStateStatus) => void;
    return { remove: jest.fn() } as never;
  });
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('phonePlanEditOn (AHS-P08.2)', () => {
  it('is on only for a plain on answer', () => {
    expect(phonePlanEditOn(editOn)).toBe(true);
    expect(phonePlanEditOn({})).toBe(false);
    expect(phonePlanEditOn(flags(['plan_app_viewer']))).toBe(false);
    expect(phonePlanEditOn({ ...editOn, phone_plan_edit: off })).toBe(false);
    expect(
      phonePlanEditOn({ ...editOn, phone_plan_edit: { state: 'not_set_up', missing: [] } }),
    ).toBe(false);
  });
});

describe('usePhonePlanEdit (AHS-P08.2, D-AHS-17)', () => {
  it('is off before the first answer, then follows the switch', async () => {
    let answer: (v: unknown) => void = () => undefined;
    mockRequest.mockReturnValueOnce(new Promise((r) => (answer = r)));
    const { result } = renderHook(() => usePhonePlanEdit());
    expect(result.current).toBe(false);
    expect(mockRequest).toHaveBeenCalledWith('/app/features', expect.anything());
    await act(async () => {
      answer({ flags: editOn });
    });
    expect(result.current).toBe(true);
  });

  it('is off when the switch is stored off', async () => {
    mockRequest.mockResolvedValueOnce({
      flags: { ...editOn, phone_plan_edit: off },
    });
    const { result } = renderHook(() => usePhonePlanEdit());
    await act(async () => {
      await Promise.resolve();
    });
    expect(mockRequest).toHaveBeenCalledTimes(1);
    expect(result.current).toBe(false);
  });

  it('stays off when the first answer cannot be read (offline)', async () => {
    mockRequest.mockRejectedValueOnce(new NetworkError('req-1', false));
    const { result } = renderHook(() => usePhonePlanEdit());
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current).toBe(false);
  });

  it('stays off when both feature routes fail', async () => {
    mockRequest
      .mockRejectedValueOnce(new ApiError('INTERNAL_ERROR', 500, 'req-2'))
      .mockRejectedValueOnce(new ApiError('INTERNAL_ERROR', 500, 'req-3'));
    const { result } = renderHook(() => usePhonePlanEdit());
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(result.current).toBe(false);
  });

  it('is off on an older API answered through GET /app/flags, which has no such switch', async () => {
    mockRequest
      .mockRejectedValueOnce(new ApiError('NOT_FOUND', 404, 'req-4'))
      .mockResolvedValueOnce({ canvas: true, boards: true, canvas_prefs: true, ai: true });
    const { result } = renderHook(() => usePhonePlanEdit());
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(mockRequest).toHaveBeenLastCalledWith('/app/flags', expect.anything());
    expect(result.current).toBe(false);
  });

  it('turns off on the next return to the foreground after staff switch it off', async () => {
    mockRequest.mockResolvedValueOnce({ flags: editOn });
    const { result } = renderHook(() => usePhonePlanEdit());
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current).toBe(true);
    mockRequest.mockResolvedValueOnce({ flags: { ...editOn, phone_plan_edit: off } });
    await act(async () => {
      foreground?.('active');
      await refreshFeatures();
    });
    expect(result.current).toBe(false);
  });
});

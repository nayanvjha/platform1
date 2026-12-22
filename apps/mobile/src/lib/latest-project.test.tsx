import { renderHook, waitFor } from '@testing-library/react-native';
import { useLatestProjectLoad } from './latest-project';

const mock = { read: jest.fn<Promise<unknown>, []>(), saved: null as unknown };
jest.mock('./project-spine', () => ({
  spineApi: { projects: (): Promise<unknown> => mock.read() },
}));
jest.mock('./offline-cache', () => ({
  readCache: () => Promise.resolve(mock.saved),
  writeCache: jest.fn(),
}));

beforeEach(() => {
  mock.saved = null;
  mock.read = jest.fn<Promise<unknown>, []>();
});

describe('useLatestProjectLoad (UX-04)', () => {
  it('a failed read still ends the wait, with the project saved on this phone', async () => {
    mock.read.mockRejectedValue(new Error('offline'));
    mock.saved = { value: { id: 'p1', name: 'Flat' }, savedAt: '2026-12-19T00:00:00.000Z' };
    const { result } = renderHook(() => useLatestProjectLoad(true));
    expect(result.current.loaded).toBe(false);
    await waitFor(() => expect(result.current.loaded).toBe(true));
    expect(result.current).toMatchObject({ latest: { id: 'p1', name: 'Flat' }, failed: true });
  });

  it('a failed read with nothing saved says failed, not "no project"', async () => {
    mock.read.mockRejectedValue(new Error('offline'));
    const { result } = renderHook(() => useLatestProjectLoad(true));
    await waitFor(() => expect(result.current.loaded).toBe(true));
    expect(result.current).toMatchObject({ latest: null, failed: true });
  });

  it('a good read with no projects is "no project"', async () => {
    mock.read.mockResolvedValue({ data: [] });
    const { result } = renderHook(() => useLatestProjectLoad(true));
    await waitFor(() => expect(result.current.loaded).toBe(true));
    expect(result.current).toMatchObject({ latest: null, failed: false });
  });
});

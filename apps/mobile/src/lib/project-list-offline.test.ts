import { act, renderHook, waitFor } from '@testing-library/react-native';
import { ApiError, NetworkError } from './api';
import { projectRecordApi, useProjects } from './project-record';

// The list of projects on a professional's Home: it stays when the network goes, and goes when the
// switch is off.
const mockCopies = new Map<string, unknown>();
jest.mock('./offline-cache', () => ({
  ...jest.requireActual<object>('./offline-cache'),
  readCache: (key: string) =>
    Promise.resolve(
      mockCopies.has(key)
        ? { value: mockCopies.get(key), savedAt: '2026-12-16T09:00:00.000Z' }
        : null,
    ),
  writeCache: (key: string, value: unknown) => void mockCopies.set(key, value),
  dropCache: (key: string) => void mockCopies.delete(key),
}));

const LIST = { data: [], next_cursor: null } as Awaited<ReturnType<typeof projectRecordApi.list>>;
const list = jest.spyOn(projectRecordApi, 'list');
const start = () =>
  renderHook(({ n }: { n: number }) => useProjects(20, 'PR-13', n), { initialProps: { n: 0 } });

beforeEach(() => {
  mockCopies.clear();
  list.mockReset();
});

describe('the projects list without a connection', () => {
  it('keeps what is on the page', async () => {
    list.mockResolvedValueOnce(LIST);
    const { result, rerender } = start();
    await waitFor(() => expect(result.current.kind).toBe('ready'));
    list.mockRejectedValueOnce(new NetworkError('req-1', false));
    rerender({ n: 1 });
    await act(async () => Promise.resolve());
    expect(list).toHaveBeenCalledTimes(2);
    expect(result.current.kind).toBe('ready');
  });

  it('shows the last copy after a restart, and says so when there is none', async () => {
    list.mockResolvedValueOnce(LIST);
    const first = start();
    await waitFor(() => expect(first.result.current.kind).toBe('ready'));
    list.mockRejectedValue(new NetworkError('req-1', false));
    const second = start();
    await waitFor(() => expect(second.result.current.kind).toBe('ready'));
    mockCopies.clear();
    const third = start();
    await waitFor(() => expect(third.result.current).toEqual({ kind: 'failed', offline: true }));
  });

  it('forgets the copy when projects are switched off', async () => {
    list.mockResolvedValueOnce(LIST);
    const { result, rerender } = start();
    await waitFor(() => expect(mockCopies.size).toBe(1));
    list.mockRejectedValueOnce(new ApiError('NOT_FOUND', 404, 'r'));
    rerender({ n: 1 });
    await waitFor(() => expect(result.current.kind).toBe('off'));
    expect(mockCopies.size).toBe(0);
  });
});

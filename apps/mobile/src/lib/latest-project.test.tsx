import { act, renderHook, waitFor } from '@testing-library/react-native';
import { createChoices } from './nav-v3';
import { useLatestProjectLoad, useRememberOpened } from './latest-project';

const mock = {
  read: jest.fn<Promise<unknown>, []>(),
  saved: null as unknown,
  on: false,
  request: jest.fn<Promise<unknown>, [string, { method?: string; body?: unknown }]>(),
  back: () => undefined as void,
};
jest.mock('./api', () => ({
  api: {
    request: (p: string, o: { method?: string; body?: unknown }): Promise<unknown> =>
      mock.request(p, o),
  },
}));
jest.mock('./features', () => ({
  ...jest.requireActual<object>('./features'),
  useFeatures: () => ({}),
  featureOn: (_: unknown, id: string) => id === 'mvx_journey_notices' && mock.on,
}));
jest.mock('./reload-on-return', () => ({
  useReloadOnReturn: (f: () => void) => {
    mock.back = f;
  },
}));
jest.mock('./project-spine', () => ({
  spineApi: { projects: (): Promise<unknown> => mock.read() },
}));
jest.mock('./offline-cache', () => ({
  readCache: () => Promise.resolve(mock.saved),
  writeCache: jest.fn(),
}));

/** Runs `f`, then lets the promises it settled be handled. */
const settle = (f: () => void = () => undefined) =>
  act(async () => {
    f();
    await Promise.resolve();
  });

beforeEach(() => {
  mock.saved = null;
  mock.on = false;
  mock.read = jest.fn<Promise<unknown>, []>();
  mock.request.mockReset().mockResolvedValue({ last: null });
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
    // FR-3: Try again waits afresh, then shows what the read says.
    mock.read.mockResolvedValue({
      data: [{ id: 'p3', name: 'Villa', invite_id: null, last_activity_at: '2026-12-23' }],
    });
    act(() => result.current.retry());
    expect(result.current).toMatchObject({ loaded: false, failed: false });
    await waitFor(() => expect(result.current.latest?.id).toBe('p3'));
    expect(result.current.failed).toBe(false);
  });

  it('a good read with no projects is "no project"', async () => {
    mock.read.mockResolvedValue({ data: [] });
    const { result } = renderHook(() => useLatestProjectLoad(true));
    await waitFor(() => expect(result.current.loaded).toBe(true));
    expect(result.current).toMatchObject({ latest: null, failed: false });
  });

  it("Home's card shows the project last seen here until the server answers; others wait", async () => {
    mock.saved = { value: { id: 'p1', name: 'Flat' }, savedAt: '2026-12-31T00:00:00.000Z' };
    let answer: (v: unknown) => void = () => undefined;
    mock.read.mockImplementation(() => new Promise((ok) => (answer = ok)));
    const { result } = renderHook(() => useLatestProjectLoad(true, true));
    await waitFor(() => expect(result.current.latest?.id).toBe('p1'));
    expect(result.current).toMatchObject({ loaded: true, failed: false });
    const fresh = [{ id: 'p3', name: 'Villa', invite_id: null, last_activity_at: '2026-12-31' }];
    await settle(() => answer({ data: fresh }));
    expect(result.current.latest?.id).toBe('p3');
    const other = renderHook(() => useLatestProjectLoad(true));
    await settle();
    expect(other.result.current.loaded).toBe(false);
  });

  it('with nothing saved, the card waits: "no project" comes from the server only', async () => {
    mock.read.mockImplementation(() => new Promise(() => undefined));
    const { result } = renderHook(() => useLatestProjectLoad(true, true));
    await settle();
    expect(result.current.loaded).toBe(false);
  });
});

describe('back on Home with no project', () => {
  it('reads again, so the first project started from there is seen', async () => {
    mock.read.mockResolvedValue({ data: [] });
    const { result } = renderHook(() => useLatestProjectLoad(true));
    await waitFor(() => expect(result.current.loaded).toBe(true));
    mock.read.mockResolvedValue({
      data: [{ id: 'p9', name: 'My home', invite_id: null, last_activity_at: '2026-12-27' }],
    });
    act(() => mock.back());
    await waitFor(() => expect(result.current.latest?.id).toBe('p9'));
    // A project is known: while the last-opened switch is off, coming back asks nothing more.
    act(() => mock.back());
    expect(mock.read).toHaveBeenCalledTimes(2);
  });
});

describe('where the member left off (INT-08)', () => {
  const changedLast = { id: 'p2', name: 'Studio', invite_id: null, last_activity_at: '2026-12-23' };
  const openedLast = { id: 'p1', name: 'Flat', invite_id: null, last_activity_at: '2026-12-01' };
  beforeEach(() => mock.read.mockResolvedValue({ data: [openedLast, changedLast] }));

  it('the project that changed last while it is off, and the server is not asked', async () => {
    const { result } = renderHook(() => useLatestProjectLoad(true));
    await waitFor(() => expect(result.current.loaded).toBe(true));
    expect(result.current.latest).toMatchObject({ id: 'p2' });
    renderHook(() => useRememberOpened('project', 'p1', true));
    expect(mock.request).not.toHaveBeenCalled();
  });

  it('the one opened last once it is on, read again on coming back', async () => {
    mock.on = true;
    mock.request.mockResolvedValue({ last: { project_id: 'p1', name: 'Flat', job_id: 'j1' } });
    const { result } = renderHook(() => useLatestProjectLoad(true));
    await waitFor(() => expect(result.current.latest?.id).toBe('p1'));
    expect(result.current.latest?.jobId).toBe('j1');
    mock.request.mockResolvedValue({ last: { project_id: 'p2', name: 'Studio', job_id: null } });
    act(() => mock.back());
    await waitFor(() => expect(result.current.latest?.id).toBe('p2'));
  });

  it('a failed answer falls back to the project that changed last', async () => {
    mock.on = true;
    mock.request.mockRejectedValue(new Error('404'));
    const { result } = renderHook(() => useLatestProjectLoad(true));
    await waitFor(() => expect(result.current.loaded).toBe(true));
    expect(result.current).toMatchObject({ latest: { id: 'p2' }, failed: false });
  });

  it('remembers an opened job only once it is known to be theirs', () => {
    mock.on = true;
    const { rerender } = renderHook(
      ({ ready }: { ready: boolean }) => useRememberOpened('job', 'j1', ready),
      {
        initialProps: { ready: false },
      },
    );
    expect(mock.request).not.toHaveBeenCalled();
    rerender({ ready: true });
    rerender({ ready: true });
    expect(mock.request).toHaveBeenCalledTimes(1);
    expect(mock.request.mock.calls[0]![1]).toMatchObject({
      method: 'PUT',
      body: { kind: 'job', id: 'j1' },
    });
  });

  it('"Continue my project" opens the job when that was open last', () => {
    const route = (jobId: string | null) =>
      createChoices({}, true, 'homeowner', {
        latestProject: { id: 'p1', name: 'Flat', jobId },
      }).find((c) => c.id === 'continue')?.route;
    expect(route('j1')).toBe('/record/j1');
    expect(route(null)).toBe('/home-projects/p1');
  });
});

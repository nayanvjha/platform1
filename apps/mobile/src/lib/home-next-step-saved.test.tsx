import type { HomeNextStep } from '@tatva/contracts';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { ApiError, NetworkError } from './api';
import { nextStepApi, useHomeNextStep } from './home-next-step';
import { readCache, writeCache } from './offline-cache';

jest.mock('./api', () => ({
  api: { request: jest.fn() },
  ApiError: class extends Error {
    status = 0;
  },
  NetworkError: class extends Error {},
}));
jest.mock('./offline-cache', () => ({
  readCache: jest.fn(),
  writeCache: jest.fn(),
  dropCache: jest.fn(),
}));

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const step = (title: string) =>
  ({
    id: 'create_concept',
    title,
    line: 'l',
    action: { label: 'Go', route: '/ai' },
  }) as HomeNextStep;
const cached = (title: string | null) =>
  jest.mocked(readCache).mockResolvedValue({
    value: { step: title === null ? null : step(title) },
    savedAt: '2026-12-31T00:00:00.000Z',
  });

type Answer = { ok: (title: string) => void; no: (err: unknown) => void };
/** Every read waits until the test answers it. */
function server() {
  const asked: Answer[] = [];
  jest.spyOn(nextStepApi, 'read').mockImplementation(
    () =>
      new Promise((ok, no) => {
        asked.push({ ok: (t) => ok({ step: step(t) }), no });
      }),
  );
  return asked;
}
const shown = (r: { current: ReturnType<typeof useHomeNextStep> }) =>
  r.current.load.kind === 'ready' ? (r.current.load.step?.title ?? 'none') : r.current.load.kind;

/** Runs `f`, then lets the promises it settled be handled. */
const settle = (f: () => void = () => undefined) =>
  act(async () => {
    f();
    await Promise.resolve();
  });

beforeEach(() => jest.clearAllMocks());

describe("Home's card shows the saved step at once (UX-04: within 1 s of Home)", () => {
  it('stands before the server answers, then takes the answer', async () => {
    const asked = server();
    cached('Saved');
    const { result } = renderHook(() => useHomeNextStep(A, true, '', true));
    await waitFor(() => expect(shown(result)).toBe('Saved'));
    expect(asked).toHaveLength(1);
    await settle(() => asked[0]!.ok('Fresh'));
    expect(shown(result)).toBe('Fresh');
  });

  it('other pages do not show it early', async () => {
    const asked = server();
    cached('Saved');
    const { result } = renderHook(() => useHomeNextStep(A, true));
    await settle();
    expect(shown(result)).toBe('loading');
    await settle(() => asked[0]!.ok('Fresh'));
    expect(shown(result)).toBe('Fresh');
  });

  it('a saved "nothing to do" waits for the server', async () => {
    server();
    cached(null);
    const { result } = renderHook(() => useHomeNextStep(A, true, '', true));
    await settle();
    expect(shown(result)).toBe('loading');
  });

  it('with no connection it says when the step was saved; another failure says so', async () => {
    const asked = server();
    cached('Saved');
    const off = renderHook(() => useHomeNextStep(A, true, '', true));
    await waitFor(() => expect(shown(off.result)).toBe('Saved'));
    await settle(() => asked[0]!.no(new (NetworkError as unknown as new () => Error)()));
    expect(off.result.current.load).toMatchObject({
      kind: 'ready',
      offline: true,
      savedAt: '2026-12-31T00:00:00.000Z',
    });
    const bad = renderHook(() => useHomeNextStep(A, true, '', true));
    await waitFor(() => expect(shown(bad.result)).toBe('Saved'));
    await settle(() => asked[1]!.no(new (ApiError as unknown as new () => Error)()));
    expect(shown(bad.result)).toBe('failed');
  });

  it('"Not now" on the saved step is not undone by the answer asked for before it', async () => {
    const asked = server();
    cached('Saved');
    jest.spyOn(nextStepApi, 'dismiss').mockResolvedValue({ step: step('Next one') });
    const { result } = renderHook(() => useHomeNextStep(A, true, '', true));
    await waitFor(() => expect(shown(result)).toBe('Saved'));
    await act(() => result.current.dismiss(step('Saved')));
    expect(shown(result)).toBe('Next one');
    await settle(() => asked[0]!.ok('Saved'));
    expect(shown(result)).toBe('Next one');
    expect(jest.mocked(writeCache)).toHaveBeenCalledTimes(1);
  });

  it("another project never shows the last one's step", async () => {
    const asked = server();
    jest.mocked(readCache).mockResolvedValue(null);
    const { result, rerender } = renderHook(
      ({ id }: { id: string }) => useHomeNextStep(id, true, '', true),
      { initialProps: { id: A } },
    );
    await settle(() => asked[0]!.ok('For A'));
    expect(shown(result)).toBe('For A');
    rerender({ id: B });
    expect(shown(result)).toBe('loading');
    await settle(() => asked[1]!.ok('For B'));
    expect(shown(result)).toBe('For B');
  });
});

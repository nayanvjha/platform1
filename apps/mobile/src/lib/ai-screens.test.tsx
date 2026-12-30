import type * as ReactModule from 'react';
import { act, fireEvent, screen, within } from '@testing-library/react-native';
import { useState } from 'react';
import { Image, Pressable } from 'react-native';
import type { AiRunSummary, AiStatus, Me } from '@tatva/contracts';
import type * as Zod from 'zod';
import { AiHistory, historyGroups } from '@/components/ai/AiHistory';
import { AiHub } from '@/components/ai/AiHub';
import { useToast } from '@/components/Overlays';
import type * as ApiModule from '@/lib/api';
import { NetworkError } from '@/lib/api';
import { baseMe, emitConnection, proMe, show } from '@/lib/testing/fixtures';
import { AI_UNDO_MS, aiApi, markAiRunReported, resetAiReported, setAiConsent } from './ai';
import type { RunState } from './ai';

// AI-10 history and the AI-01 shell (MB-8 T17), plus the A24 client paths. Tests live outside
// src/app so expo-router never treats them as routes.

type RequestOpts = { method?: string; body?: unknown; idempotencyKey?: string };
const mockRequest = jest.fn<Promise<unknown>, [string, RequestOpts?]>();
jest.mock('@/lib/api', () => {
  const actual = jest.requireActual<typeof ApiModule>('@/lib/api');
  return {
    ...actual,
    api: { request: (path: string, opts?: RequestOpts) => mockRequest(path, opts) },
  };
});

const mockPush = jest.fn<void, unknown[]>();
const mockBack = jest.fn<void, []>();
jest.mock('expo-router', () => ({
  router: {
    push: (...a: unknown[]) => mockPush(...a),
    replace: jest.fn(),
    back: () => mockBack(),
    canGoBack: () => true,
  },
  useFocusEffect: (cb: () => void) => {
    const React = jest.requireActual<typeof ReactModule>('react');
    React.useEffect(cb, [cb]);
  },
}));

const mockAuth = {
  state: { kind: 'signed_in', me: null as unknown as Me },
  setMe: jest.fn(),
};
jest.mock('@/lib/auth', () => {
  const { z } = jest.requireActual<typeof Zod>('zod');
  return { useAuth: () => mockAuth, NoContent: z.undefined() };
});

const mockFiles = new Map<string, string>();
jest.mock('expo-file-system', () => ({
  Paths: { cache: {} },
  File: class {
    name: string;
    constructor(_d: unknown, name: string) {
      this.name = name;
    }
    get exists() {
      return mockFiles.has(this.name);
    }
    create() {
      mockFiles.set(this.name, '');
    }
    write(s: string) {
      mockFiles.set(this.name, s);
    }
    text() {
      return Promise.resolve(mockFiles.get(this.name) ?? '');
    }
    delete() {
      mockFiles.delete(this.name);
    }
  },
}));

const NOTICE = '00000000-0000-4000-8000-0000000000a1';
const status = (over: Partial<AiStatus> = {}, consent: Partial<AiStatus['consent']> = {}) => ({
  enabled: true,
  paused: false,
  consent: {
    required: false,
    given_at: '2026-09-29T06:00:00.000Z',
    notice_id: NOTICE,
    notice_version: '0.1-placeholder',
    ...consent,
  },
  active_run_id: null,
  capabilities: {},
  data_processing_regions: [],
  ...over,
});

const run = (n: number, over: Partial<AiRunSummary> = {}): AiRunSummary => ({
  id: `00000000-0000-4000-8000-0000000001${String(n).padStart(2, '0')}`,
  capability: 'room_redesign',
  status: 'done',
  created_at: `2026-09-${String(20 + n).padStart(2, '0')}T06:00:00.000Z`,
  kept_count: 0,
  cover_output_id: null,
  ...over,
});

const R1 = run(1, { kept_count: 1 }); // kept redesign, Mon 21 Sep
const R2 = run(2); // not kept redesign, Tue 22 Sep
const R3 = run(3, { capability: 'design_brief', kept_count: 1 }); // kept brief, Wed 23 Sep
const R4 = run(4, { status: 'failed' }); // under "Still going or did not work"
const OUT = '00000000-0000-4000-8000-0000000002aa';

type Routes = Record<string, (opts?: RequestOpts) => Promise<unknown>>;
function serve(runs: AiRunSummary[], over: Routes = {}, st: AiStatus = status()) {
  mockRequest.mockImplementation((path: string, opts?: RequestOpts) => {
    const key = `${opts?.method ?? 'GET'} ${path}`;
    const hit = Object.keys(over).find((k) => key === k || key.startsWith(k));
    if (hit) return over[hit]!(opts);
    if (key === 'GET /ai/status') return Promise.resolve(st);
    if (key.startsWith('GET /ai/runs?')) return Promise.resolve({ data: runs, next_cursor: null });
    if (key.startsWith('GET /ai/runs/'))
      return Promise.resolve({
        ...R2,
        progress: { stage: 'storing' },
        output: null,
        outputs: [
          {
            id: OUT,
            variant_index: 0,
            file_id: null,
            kept: false,
            feedback: null,
            feedback_text: null,
          },
        ],
        provenance: {
          provider: null,
          model_id: null,
          region: null,
          prompt_version: 'v1',
          data_left_india: false,
        },
        error_code: null,
        finished_at: null,
      });
    if (key.startsWith('PATCH /ai/runs/'))
      return Promise.resolve({
        id: OUT,
        variant_index: 0,
        file_id: null,
        kept: true,
        feedback: null,
        feedback_text: null,
      });
    if (key.startsWith('DELETE /ai/runs/')) return Promise.resolve(undefined);
    if (key === 'POST /me/consents')
      return Promise.resolve({ consents: [], me: baseMe, next: null });
    return Promise.reject(new Error(`unexpected ${key}`));
  });
}

const flush = async () => {
  await act(async () => {
    for (let i = 0; i < 8; i += 1) await Promise.resolve();
  });
};
const calls = (method: string, prefix: string) =>
  mockRequest.mock.calls.filter(
    ([p, o]) => (o?.method ?? 'GET') === method && p.startsWith(prefix),
  );

beforeEach(() => {
  mockRequest.mockReset();
  mockPush.mockReset();
  mockBack.mockReset();
  mockAuth.setMe.mockReset();
  mockAuth.state = { kind: 'signed_in', me: baseMe };
  mockFiles.clear();
  resetAiReported();
  emitConnection(true, true);
});

afterEach(() => {
  jest.useRealTimers();
});

describe('historyGroups', () => {
  it('"Not kept yet" and "Kept", newest first, finished runs only, per state', () => {
    const g = historyGroups([R1, R2, R3, R4]);
    expect(g.notKept.map((r) => r.id)).toEqual([R2.id]);
    expect(g.kept.map((r) => r.id)).toEqual([R3.id, R1.id]);
    const going = run(5, { status: 'running' });
    const partly = run(6, { status: 'partial' });
    const ids = (state: RunState) => {
      const s = historyGroups([R1, R4, going, partly], state);
      return [...s.open, ...s.notKept, ...s.kept].map((r) => r.id);
    };
    expect(ids('going')).toEqual([going.id]);
    expect(ids('ready')).toEqual([partly.id, R1.id]);
    expect(ids('failed')).toEqual([R4.id]);
    expect(ids('any')).toHaveLength(4);
  });
});

describe('AI-10 My AI designs (prompt 68.1)', () => {
  it('a finished design shows its own picture; one with none left keeps the plain tile', async () => {
    const withPicture = { ...R2, cover_output_id: OUT, cover_file_id: OUT };
    serve([withPicture, { ...R1, cover_file_id: null }]);
    show(<AiHistory />);
    expect(await screen.findByRole('header', { name: /^Not kept yet/ })).toBeTruthy();
    await flush();
    await flush();
    // jest.setup answers every private link with an address that names the file.
    const pictures = screen.UNSAFE_getAllByType(Image);
    expect(pictures).toHaveLength(1);
    expect(JSON.stringify(pictures[0]!.props.source)).toContain(OUT);
    // The row says what it is; the picture is not a second stop.
    expect(pictures[0]!.props.accessible).toBe(false);
  });

  it('groups in order with their eyebrows, rows named in full, one filter by state', async () => {
    serve([R1, R2, R3, R4]);
    show(<AiHistory />);
    expect(await screen.findByRole('header', { name: /^Not kept yet/ })).toBeTruthy();
    expect(screen.getByText('My Tatva AI designs')).toBeTruthy();
    const notKept = within(screen.getByTestId('ai-group-not-kept'));
    const kept = within(screen.getByTestId('ai-group-kept'));
    expect(
      notKept.getByLabelText('Redesign, made with Tatva AI, Tue 22 Sep 2026, Ready · Not kept yet'),
    ).toBeTruthy();
    expect(
      kept.getByLabelText('Design brief, made with Tatva AI, Wed 23 Sep 2026, Ready · Kept'),
    ).toBeTruthy();
    expect(
      kept.getByLabelText('Redesign, made with Tatva AI, Mon 21 Sep 2026, Ready · Kept'),
    ).toBeTruthy();
    expect(screen.queryByTestId(`ai-run-${R4.id}`)).toBeNull();
    // 058: one that did not work has its own group, and opens what happened.
    const open = within(screen.getByTestId('ai-group-open'));
    expect(open.getByText('Did not work')).toBeTruthy();
    fireEvent.press(open.getByTestId(`ai-line-${R4.id}`));
    expect(mockPush).toHaveBeenLastCalledWith(`/ai/designs/${R4.id}`);
    for (const f of ['Any state', 'Still going', 'Ready', 'Did not work'])
      expect(screen.getByRole('radio', { name: f })).toBeTruthy();
    // 058 V3, V5: the whole list is here, so each group says how many it holds.
    expect(screen.getByRole('header', { name: 'Kept (2)' })).toBeTruthy();
    // Image items keep the AITag on their placeholder.
    expect(screen.getAllByLabelText('Made with Tatva AI').length).toBe(2);
    expect(screen.getByText('Tatva AI processing and your data')).toBeTruthy();
  });

  it('opened at one design (A1, D-A1-29): that design leads its group, drawn selected', async () => {
    serve([R1, R2, R3, R4]);
    show(<AiHistory focus={R1.id} />);
    const kept = within(await screen.findByTestId('ai-group-kept'));
    const rows = kept.getAllByTestId(/^ai-run-/).map((r) => r.props.testID as string);
    // Kept is newest first (R3, R1); the focused R1 leads instead.
    expect(rows).toEqual([`ai-run-${R1.id}`, `ai-run-${R3.id}`]);
    expect(screen.getByTestId(`ai-run-${R1.id}`).props.accessibilityState).toEqual({
      selected: true,
    });
    expect(screen.getByTestId(`ai-run-${R3.id}`).props.accessibilityState).toBeUndefined();
  });

  it('a professional sees the professional title and filters', async () => {
    mockAuth.state = { kind: 'signed_in', me: proMe };
    serve([]);
    show(<AiHistory />);
    expect(
      await screen.findByText('Drafts you make from your conversations appear here.'),
    ).toBeTruthy();
    expect(screen.getByText('My Tatva AI designs and drafts')).toBeTruthy();
    for (const f of ['Any state', 'Still going', 'Ready', 'Did not work'])
      expect(screen.getByRole('radio', { name: f })).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: 'Open messages' }));
    expect(mockPush).toHaveBeenCalledWith('/messages');
  });

  it('empty: the homeowner copy and "Design with Tatva AI"', async () => {
    // A step inside a redesign is not something the person asked for by name.
    serve([run(6, { capability: 'room_segment', status: 'failed' })]);
    show(<AiHistory />);
    expect(await screen.findByText('Nothing made with Tatva AI yet')).toBeTruthy();
    expect(screen.getByText('Redesigns, briefs and moodboards you make appear here.')).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: 'Design with Tatva AI' }));
    expect(mockPush).toHaveBeenCalledWith('/ai');
  });

  it('a finished step inside a redesign is not listed as a design', async () => {
    serve([run(6, { capability: 'design_turn', status: 'done' }), R3]);
    show(<AiHistory />);
    expect((await screen.findAllByLabelText(/brief/i)).length).toBeGreaterThan(0);
    expect(screen.queryByText('Redesign chat')).toBeNull();
  });

  it('058: a state with nothing in it says so, with "Show all"', async () => {
    serve([R1, R2]);
    show(<AiHistory />);
    await screen.findByRole('header', { name: /^Not kept yet/ });
    fireEvent.press(screen.getByRole('radio', { name: 'Did not work' }));
    expect(screen.getByText('Nothing here did not work.')).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: 'Show all' }));
    expect(screen.getByRole('header', { name: /^Not kept yet/ })).toBeTruthy();
  });

  it('058: "Load more" adds the older runs once each, and goes when there are no more', async () => {
    const page = (data: AiRunSummary[], next: string | null) =>
      Promise.resolve({ data, next_cursor: next });
    const pages: Promise<unknown>[] = [page([R2], 'c1'), page([R2, R1], null)];
    serve([], { 'GET /ai/runs?': () => pages.shift() as Promise<unknown> });
    show(<AiHistory />);
    // Not the whole list yet: no count is claimed, and an empty state says where the rest is.
    expect(await screen.findByRole('header', { name: 'Not kept yet' })).toBeTruthy();
    fireEvent.press(screen.getByRole('radio', { name: 'Did not work' }));
    expect(
      screen.getByText('Nothing here did not work. Older work may have some. Load more to look.'),
    ).toBeTruthy();
    fireEvent.press(screen.getByRole('radio', { name: 'Any state' }));
    await act(async () => {
      fireEvent.press(screen.getByRole('button', { name: 'Load more' }));
      await Promise.resolve();
    });
    await flush();
    expect(calls('GET', '/ai/runs?')[1]?.[0]).toContain('cursor=c1');
    expect(screen.getAllByTestId(/^ai-run-/)).toHaveLength(2);
    expect(screen.getByRole('header', { name: 'Not kept yet (1)' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull();
  });

  it('058: older runs that did not load say so, and what is there stays', async () => {
    let first = true;
    serve([], {
      'GET /ai/runs?': () => {
        if (!first) return Promise.reject(new NetworkError('r', false));
        first = false;
        return Promise.resolve({ data: [R2], next_cursor: 'c1' });
      },
    });
    show(<AiHistory />);
    await screen.findByRole('header', { name: 'Not kept yet' });
    await act(async () => {
      fireEvent.press(screen.getByRole('button', { name: 'Load more' }));
      await Promise.resolve();
    });
    await flush();
    expect(screen.getByText("Couldn't load more. Try again.")).toBeTruthy();
    expect(screen.getByTestId(`ai-run-${R2.id}`)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Load more' })).toBeEnabled();
  });

  it('058: a first page with nothing to show still offers the older work', async () => {
    serve([], {
      'GET /ai/runs?': () => Promise.resolve({ data: [], next_cursor: 'c1' }),
    });
    show(<AiHistory />);
    expect(await screen.findByRole('button', { name: 'Load more' })).toBeTruthy();
    expect(screen.queryByText('Redesigns, briefs and moodboards you make appear here.')).toBeNull();
  });

  it('058: partly ready is not called ready, and a project is named when there is one', async () => {
    serve([
      run(6, { status: 'partial', project_name: 'Patel flat' }),
      run(7, { status: 'failed', project_name: 'Rao house' }),
      R2,
    ]);
    show(<AiHistory />);
    expect(await screen.findByText('Partly ready')).toBeTruthy();
    expect(screen.getByText('For: Patel flat, Sat 26 Sep 2026')).toBeTruthy();
    expect(screen.getByText('For: Rao house, Sun 27 Sep 2026')).toBeTruthy();
    expect(screen.getByText('Tue 22 Sep 2026')).toBeTruthy();
  });

  it('opened offline with nothing kept, it loads by itself when the connection returns', async () => {
    serve([R1], { 'GET /ai/runs?': () => Promise.reject(new Error('offline')) });
    show(<AiHistory />);
    expect(await screen.findByText("We couldn't load your Tatva AI designs")).toBeTruthy();
    act(() => emitConnection(false, false));
    serve([R1]);
    act(() => emitConnection(true, true));
    expect(await screen.findByRole('header', { name: /^Kept/ })).toBeTruthy();
    expect(screen.queryByText("We couldn't load your Tatva AI designs")).toBeNull();
  });

  it('061: offline the state chips are off and a state picked earlier hides nothing', async () => {
    serve([R1, R2]);
    show(<AiHistory />);
    await screen.findByRole('header', { name: /^Not kept yet/ });
    fireEvent.press(screen.getByRole('radio', { name: 'Did not work' }));
    expect(screen.queryByTestId(`ai-run-${R2.id}`)).toBeNull();
    act(() => emitConnection(false, false));
    expect(screen.getByTestId(`ai-run-${R2.id}`)).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Did not work' })).toBeDisabled();
  });

  it('Keep keeps every output and moves the item to "Kept"', async () => {
    serve([R2]);
    show(<AiHistory />);
    await screen.findByRole('header', { name: /^Not kept yet/ });
    await act(async () => {
      fireEvent.press(screen.getByRole('button', { name: 'Keep Redesign, Tue 22 Sep 2026' }));
      await Promise.resolve();
    });
    await flush();
    expect(calls('PATCH', `/ai/runs/${R2.id}/outputs/${OUT}`)[0]?.[1]?.body).toEqual({
      kept: true,
    });
    expect(screen.getByText('Kept.')).toBeTruthy();
    expect(screen.queryByTestId('ai-group-not-kept')).toBeNull();
    expect(within(screen.getByTestId('ai-group-kept')).getByTestId(`ai-run-${R2.id}`)).toBeTruthy();
  });

  it('Discard hides at once with Undo; Undo brings it back and nothing is deleted', async () => {
    jest.useFakeTimers({ doNotFake: ['queueMicrotask', 'nextTick', 'setImmediate'] });
    serve([R2, R1]);
    show(<AiHistory />);
    await flush();
    fireEvent.press(screen.getByRole('button', { name: 'Discard Redesign, Tue 22 Sep 2026' }));
    expect(screen.queryByTestId(`ai-run-${R2.id}`)).toBeNull();
    expect(screen.getByText('Discarded.')).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: 'Undo' }));
    expect(screen.getByTestId(`ai-run-${R2.id}`)).toBeTruthy();
    act(() => jest.advanceTimersByTime(AI_UNDO_MS + 100));
    expect(calls('DELETE', '/ai/runs/')).toHaveLength(0);
  });

  it('Undo still works after the page is left, and is gone before the deletion', async () => {
    jest.useFakeTimers({ doNotFake: ['queueMicrotask', 'nextTick', 'setImmediate'] });
    serve([R2, R1]);
    const Leaves = () => {
      const [here, setHere] = useState(true);
      return (
        <>
          {here ? <AiHistory /> : null}
          <Pressable testID="leave" onPress={() => setHere(false)} />
        </>
      );
    };
    show(<Leaves />);
    await flush();
    fireEvent.press(screen.getByRole('button', { name: 'Discard Redesign, Tue 22 Sep 2026' }));
    fireEvent.press(screen.getByTestId('leave'));
    expect(calls('DELETE', '/ai/runs/')).toHaveLength(0);
    fireEvent.press(screen.getByRole('button', { name: 'Undo' }));
    act(() => jest.advanceTimersByTime(AI_UNDO_MS + 100));
    expect(calls('DELETE', '/ai/runs/')).toHaveLength(0);
  });

  it('nothing is deleted while its "Undo" was never on the screen', async () => {
    jest.useFakeTimers({ doNotFake: ['queueMicrotask', 'nextTick', 'setImmediate'] });
    serve([R2, R1]);
    const Busy = () => {
      const toast = useToast();
      return (
        <Pressable testID="busy" onPress={() => toast('Another message', undefined, 60_000)} />
      );
    };
    show(
      <>
        <Busy />
        <AiHistory />
      </>,
    );
    await flush();
    fireEvent.press(screen.getByTestId('busy'));
    fireEvent.press(screen.getByRole('button', { name: 'Discard Redesign, Tue 22 Sep 2026' }));
    act(() => jest.advanceTimersByTime(AI_UNDO_MS * 3));
    expect(screen.queryByText('Discarded.')).toBeNull();
    expect(calls('DELETE', '/ai/runs/')).toHaveLength(0);
  });

  it('Discard without Undo removes the run from the server after 4,000 ms', async () => {
    jest.useFakeTimers({ doNotFake: ['queueMicrotask', 'nextTick', 'setImmediate'] });
    serve([R2, R1]);
    show(<AiHistory />);
    await flush();
    fireEvent.press(screen.getByRole('button', { name: 'Discard Redesign, Tue 22 Sep 2026' }));
    act(() => jest.advanceTimersByTime(AI_UNDO_MS - 100));
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
    expect(calls('DELETE', '/ai/runs/')).toHaveLength(0);
    act(() => jest.advanceTimersByTime(200));
    await flush();
    expect(calls('DELETE', `/ai/runs/${R2.id}`)).toHaveLength(1);
    expect(AI_UNDO_MS).toBe(4000);
  });

  it('Delete asks in a Dialog that says what is removed and what stays', async () => {
    serve([R1]);
    show(<AiHistory />);
    await screen.findByRole('header', { name: /^Kept/ });
    fireEvent.press(screen.getByRole('button', { name: 'Delete Redesign, Mon 21 Sep 2026' }));
    expect(screen.getByText('Delete this redesign?')).toBeTruthy();
    expect(
      screen.getByText(
        "It will be removed from your Tatva AI designs. Copies you shared stay in those conversations, labelled Made with Tatva AI. This can't be undone.",
      ),
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeTruthy();
    await act(async () => {
      fireEvent.press(screen.getByRole('button', { name: 'Delete' }));
      await Promise.resolve();
    });
    await flush();
    expect(calls('DELETE', `/ai/runs/${R1.id}`)).toHaveLength(1);
    expect(screen.getByText('Deleted.')).toBeTruthy();
    expect(screen.getByText('Nothing made with Tatva AI yet')).toBeTruthy();
  });

  it('a failed delete keeps the item and says nothing was removed', async () => {
    serve([R1], { 'DELETE /ai/runs/': () => Promise.reject(new Error('x')) });
    show(<AiHistory />);
    await screen.findByRole('header', { name: /^Kept/ });
    fireEvent.press(screen.getByRole('button', { name: 'Delete Redesign, Mon 21 Sep 2026' }));
    await act(async () => {
      fireEvent.press(screen.getByRole('button', { name: 'Delete' }));
      await Promise.resolve();
    });
    await flush();
    expect(screen.getByText("Couldn't delete. Nothing was removed. Try again.")).toBeTruthy();
  });

  it('a reported item reads "Under review"', async () => {
    markAiRunReported(R1.id);
    serve([R1]);
    show(<AiHistory />);
    expect(await screen.findByText('Under review')).toBeTruthy();
  });

  it('offline reads the cached list, with changes off and the reason shown', async () => {
    serve([R1, R2]);
    const first = show(<AiHistory />);
    await screen.findByRole('header', { name: /^Not kept yet/ });
    first.unmount();
    serve([], { 'GET /ai/runs?': () => Promise.reject(new NetworkError('r', false)) });
    show(<AiHistory />);
    expect(await screen.findByText("Couldn't refresh. Showing what we last loaded.")).toBeTruthy();
    act(() => emitConnection(false, false));
    expect(screen.getByText("You're offline. Connect to make changes.")).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Keep Redesign, Tue 22 Sep 2026' })).toBeDisabled();
    expect(
      screen.getByRole('button', { name: 'Discard Redesign, Tue 22 Sep 2026' }),
    ).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Delete Redesign, Mon 21 Sep 2026' })).toBeDisabled();
  });

  it('no cache and no answer: the error with "Try again"', async () => {
    serve([], { 'GET /ai/runs?': () => Promise.reject(new NetworkError('r', false)) });
    show(<AiHistory />);
    expect(await screen.findByText("We couldn't load your Tatva AI designs")).toBeTruthy();
    expect(screen.getByText('Check your connection and try again.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  });

  it('consent withdrawn: the list stays and the banner offers "Turn on again"', async () => {
    serve([R1], {}, status({}, { given_at: null, required: true }));
    show(<AiHistory />);
    expect(
      await screen.findByText(
        "You've turned off Tatva AI processing. You can still see and delete what was made.",
      ),
    ).toBeTruthy();
    expect(screen.getByTestId(`ai-run-${R1.id}`)).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: 'Turn on again' }));
    expect(screen.getByRole('button', { name: 'Agree and continue' })).toBeTruthy();
  });

  it('the foot link opens the consent sheet in review mode', async () => {
    serve([R1]);
    show(<AiHistory />);
    await screen.findByRole('header', { name: /^Kept/ });
    await flush();
    fireEvent.press(screen.getByText('Tatva AI processing and your data'));
    expect(screen.getByText('Tatva AI processing is on since Tue 29 Sep 2026')).toBeTruthy();
  });
});

describe('AI-01 shell (prompt 66.1)', () => {
  it('the hub frame: headline, My Tatva AI designs entry, honesty note; no capability yet', async () => {
    serve([]);
    show(<AiHub />);
    expect(screen.getByRole('header', { name: 'See your room another way.' })).toBeTruthy();
    expect(
      screen.getByText(
        "Concepts are not plans. Tatva doesn't measure rooms, price work or choose a professional for you.",
      ),
    ).toBeTruthy();
    await flush();
    fireEvent.press(screen.getByLabelText('My Tatva AI designs'));
    expect(mockPush).toHaveBeenCalledWith('/ai/history');
    expect(screen.queryByText('Start from a room photo')).toBeNull();
  });

  it('first use opens the consent sheet; "Not now" leaves the declined state with its manual path', async () => {
    serve([], {}, status({}, { given_at: null, required: true }));
    show(<AiHub />);
    await flush();
    expect(screen.getByRole('button', { name: 'Agree and continue' })).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: 'Not now' }));
    const panel = within(screen.getByTestId('ai-state-consent_declined'));
    expect(panel.getByText('Tatva AI is off for this')).toBeTruthy();
    fireEvent.press(panel.getByRole('button', { name: 'Continue without Tatva AI' }));
    expect(mockBack).toHaveBeenCalled();
  });

  it('"Agree and continue" records the ai_processing purpose on the notice', async () => {
    serve([], {}, status({}, { given_at: null, required: true }));
    show(<AiHub />);
    await flush();
    await act(async () => {
      fireEvent.press(screen.getByRole('button', { name: 'Agree and continue' }));
      await Promise.resolve();
    });
    await flush();
    const post = calls('POST', '/me/consents')[0]?.[1];
    expect(post?.body).toEqual({
      action: 'given',
      consents: [{ notice_id: NOTICE, purposes: ['ai_processing'] }],
    });
    expect(post?.idempotencyKey).toBeTruthy();
  });

  it('paused: the service paused state', async () => {
    serve([], {}, status({ paused: true }));
    show(<AiHub />);
    await flush();
    expect(screen.getByText('Tatva AI is paused for now')).toBeTruthy();
  });

  it('suspended: the account restricted state', async () => {
    mockAuth.state = {
      kind: 'signed_in',
      me: { ...baseMe, status: 'suspended' },
    };
    serve([]);
    show(<AiHub />);
    await flush();
    expect(screen.getByText("Tatva AI isn't available on a suspended account")).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: 'See details' }));
    expect(mockPush).toHaveBeenCalledWith('/suspended');
  });

  it('044: the last three runs show on the page with their state, and each opens where it is', async () => {
    const R5 = run(5, { status: 'running' });
    serve([R5, R4, R3, R2]);
    show(<AiHub />);
    await flush();
    const block = within(screen.getByTestId('ai-recent-runs'));
    expect(block.getByRole('header', { name: 'Your recent runs' })).toBeTruthy();
    expect(block.getByText('Making it now')).toBeTruthy();
    expect(block.getByText('Did not work')).toBeTruthy();
    expect(block.getByText('Ready')).toBeTruthy();
    expect(screen.queryByTestId(`ai-line-${R2.id}`)).toBeNull();
    fireEvent.press(screen.getByTestId(`ai-line-${R5.id}`));
    expect(mockPush).toHaveBeenLastCalledWith(`/ai/designs/${R5.id}`);
    fireEvent.press(screen.getByTestId(`ai-line-${R3.id}`));
    expect(mockPush).toHaveBeenLastCalledWith(`/ai/brief/${R3.id}`);
  });

  it('045: nothing made yet says where to start, only while there is something to start', async () => {
    serve([]);
    const view = show(<AiHub />);
    await flush();
    expect(screen.queryByText('Nothing made yet. Pick a job above.')).toBeNull();
    view.unmount();
    serve([], {}, status({ capabilities: { design_brief: { enabled: true } } }));
    show(<AiHub />);
    await flush();
    expect(screen.getByText('Start from a brief')).toBeTruthy();
    expect(screen.getByText('Nothing made yet. Pick a job above.')).toBeTruthy();
  });

  it('046: offline, the recent runs stay and still open', async () => {
    serve([R3]);
    show(<AiHub />);
    await flush();
    act(() => emitConnection(false, false));
    fireEvent.press(screen.getByTestId(`ai-line-${R3.id}`));
    expect(mockPush).toHaveBeenLastCalledWith(`/ai/brief/${R3.id}`);
  });

  it('offline: the offline state', async () => {
    serve([]);
    show(<AiHub />);
    await flush();
    act(() => emitConnection(false, false));
    expect(screen.getByText("You're offline")).toBeTruthy();
  });

  it('shows the UsageMeter only when the API sends remaining', async () => {
    serve(
      [],
      {},
      status({
        capabilities: {
          room_redesign: {
            enabled: true,
            remaining: 7,
            warn_at: 2,
            reset_at: '2026-11-01T00:00:00.000Z',
          },
        },
      }),
    );
    show(<AiHub />);
    await flush();
    expect(screen.getByText('7 Tatva AI designs left · Resets Sun 1 Nov 2026')).toBeTruthy();
  });
});

describe('A24 client', () => {
  beforeEach(() => mockRequest.mockResolvedValue(undefined));

  it('calls each route with its method', async () => {
    const id = R1.id;
    await aiApi.status();
    await aiApi.runs({ capability: 'moodboard', kept: '1', cursor: 'c/1' });
    await aiApi.run(id);
    await aiApi.cancel(id);
    await aiApi.remove(id);
    await aiApi.updateOutput(id, OUT, { kept: true });
    await aiApi.saveToBoard(id, { output_id: OUT, new_board_name: 'Living room' });
    await aiApi.share(id, { conversation_id: OUT });
    expect(mockRequest.mock.calls.map(([p, o]) => `${o?.method ?? 'GET'} ${p}`)).toEqual([
      'GET /ai/status',
      'GET /ai/runs?limit=50&capability=moodboard&kept=1&cursor=c%2F1',
      `GET /ai/runs/${id}`,
      `POST /ai/runs/${id}/cancel`,
      `DELETE /ai/runs/${id}`,
      `PATCH /ai/runs/${id}/outputs/${OUT}`,
      `POST /ai/runs/${id}/save-to-board`,
      `POST /ai/runs/${id}/share`,
    ]);
  });

  it('report sends an idempotency key and marks the run under review', async () => {
    mockRequest.mockResolvedValue({ id: 'r1' });
    await aiApi.report(R2.id, { output_id: OUT, reason: 'spam' });
    const [path, opts] = mockRequest.mock.calls[0]!;
    expect(path).toBe(`/ai/runs/${R2.id}/report`);
    expect(opts?.method).toBe('POST');
    expect(opts?.idempotencyKey).toBeTruthy();
  });

  it('withdrawal goes through /me/consents with the ai_processing purpose', async () => {
    mockRequest.mockResolvedValue({ consents: [], me: baseMe, next: null });
    await setAiConsent('withdrawn', NOTICE);
    expect(mockRequest.mock.calls[0]![1]?.body).toEqual({
      action: 'withdrawn',
      consents: [{ notice_id: NOTICE, purposes: ['ai_processing'] }],
    });
  });
});

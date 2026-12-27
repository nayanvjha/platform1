import { AI_CONCEPT_LABEL, AI_SELECTION_COPY as C, type AiSelection } from '@tatva/contracts';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ApiError } from '@/lib/api';
import { router } from 'expo-router';
import { HubSelections, sourceHref, UNDO_MS } from './HubSelections';
import { UseInProject } from './UseInProject';

/** INT-02 on the phone: one press puts a Tatva AI picture in the project, and the hub shows it. */
let mockFlags: Record<string, { state: string }> = {};
let mockOffline = false;
/** Runs what the page does when it comes to the front again. */
let mockComeBack: () => void = () => undefined;
const mockRequest = jest.fn<Promise<unknown>, [string, { method?: string; body?: object }?]>();
const mockToast = jest.fn();
jest.mock('@/lib/api', () => ({
  ...jest.requireActual<object>('@/lib/api'),
  api: { request: (...a: [string, { method?: string; body?: object }?]) => mockRequest(...a) },
}));
jest.mock('@/lib/features', () => ({
  ...jest.requireActual<object>('@/lib/features'),
  useFeatures: () => mockFlags,
}));
jest.mock('@/components/Overlays', () => ({
  ...jest.requireActual<object>('@/components/Overlays'),
  useToast: () => mockToast,
}));
jest.mock('@/components/States', () => ({
  ...jest.requireActual<object>('@/components/States'),
  useOffline: () => mockOffline,
}));
jest.mock('@/components/ai/PrivateImage', () => ({ PrivateImage: () => null }));
jest.mock('expo-router', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { useEffect } = require('react') as { useEffect: (f: () => void, d: unknown[]) => void };
  return {
    router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true },
    useFocusEffect: (cb: () => void) => {
      mockComeBack = cb;
      useEffect(cb, [cb]);
    },
  };
});

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const flush = () => act(() => new Promise<void>((r) => setTimeout(r, 0)));
const wrap = (node: ReactNode) =>
  render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 0, left: 0, right: 0, bottom: 0 },
      }}
    >
      {node}
    </SafeAreaProvider>,
  );
const P = { id: id(1), name: 'My home' };
const rooms = [
  { key: 't:living', name: 'Living room' },
  { key: 't:dining', name: 'Dining' },
];
const sel = (over: Partial<AiSelection> = {}): AiSelection => ({
  id: id(20),
  asset_id: id(30),
  role: 'selected',
  room_key: 't:living',
  room_name: 'Living room',
  title: 'Modern warm',
  label_key: 'ai_concept',
  version_number: 3,
  run_id: null,
  redesign_version_id: id(9),
  note: null,
  available: true,
  file_id: id(40),
  created_at: '2026-12-18T10:00:00.000Z',
  ...over,
});
const listOf = (selections: AiSelection[], can_edit = true) => ({
  project_id: P.id,
  project_name: P.name,
  selections,
  rooms,
  can_edit,
});
const wrote = (s: AiSelection) => ({ selection_id: s.id, list: listOf([s]) });
const taken = () =>
  new ApiError('AI_SELECTION_ROOM_TAKEN', 409, 'r1', { room_name: 'Living room' });
const target = (over: object = {}) => ({
  project: P,
  selection: null,
  rooms,
  projects: [P],
  ...over,
});
/** Answers by method and end of path; a function may throw. */
const answer = (map: Record<string, (body?: object) => unknown>) =>
  mockRequest.mockImplementation((path, o) => {
    const key = `${o?.method ?? 'GET'} ${path.split('?')[0]!.split('/').at(-1)}`;
    const fn = map[key];
    try {
      return fn ? Promise.resolve(fn(o?.body)) : Promise.reject(new Error(`no answer: ${key}`));
    } catch (e) {
      return Promise.reject(e instanceof Error ? e : new Error('x'));
    }
  });
const writes = () =>
  mockRequest.mock.calls.filter(([, o]) => o?.method).map(([p, o]) => [o!.method, p, o!.body]);

beforeEach(() => {
  jest.clearAllMocks();
  mockOffline = false;
  mockFlags = { mvx_ai_project_records: { state: 'on' } };
});

describe('Use in my project', () => {
  it('one press files it and says where it is, with Change room', async () => {
    answer({ 'GET target': () => target(), 'POST ai-selections': () => wrote(sel()) });
    wrap(<UseInProject versionId={id(9)} disabledReason={null} />);
    await flush();
    fireEvent.press(screen.getByTestId('use-in-project-button'));
    await flush();
    expect(writes()).toEqual([
      [
        'POST',
        `/home-projects/${P.id}/ai-selections`,
        { redesign_version_id: id(9), replace: false },
      ],
    ]);
    expect(screen.getByTestId('use-in-project-done').props.children).toBe('In My home');
    answer({
      [`PATCH ${id(20)}`]: () => wrote(sel({ room_key: 't:dining', room_name: 'Dining' })),
    });
    fireEvent.press(screen.getByTestId('use-in-project-room'));
    fireEvent.press(screen.getByTestId('selection-room-t:dining'));
    await flush();
    expect(writes().at(-1)).toEqual([
      'PATCH',
      `/home-projects/${P.id}/ai-selections/${id(20)}`,
      { room_key: 't:dining', replace: false },
    ]);
    expect(screen.getByText('Dining')).toBeTruthy();
  });

  it('looks again when the page comes back, so a picture taken out elsewhere can be used again', async () => {
    answer({ 'GET target': () => target({ selection: sel() }) });
    wrap(<UseInProject versionId={id(9)} disabledReason={null} />);
    await flush();
    expect(screen.getByTestId('use-in-project-done')).toBeTruthy();
    answer({ 'GET target': () => target() });
    act(() => mockComeBack());
    await flush();
    expect(screen.queryByTestId('use-in-project-done')).toBeNull();
    expect(screen.getByTestId('use-in-project-button')).toBeTruthy();
  });

  it('an answer asked for before the press never undoes it', async () => {
    answer({ 'GET target': () => target(), 'POST ai-selections': () => wrote(sel()) });
    wrap(<UseInProject versionId={id(9)} disabledReason={null} />);
    await flush();
    let late: (t: unknown) => void = () => undefined;
    answer({
      'GET target': () => new Promise((r) => (late = r)),
      'POST ai-selections': () => wrote(sel()),
    });
    act(() => mockComeBack());
    fireEvent.press(screen.getByTestId('use-in-project-button'));
    await flush();
    late(target());
    await flush();
    expect(screen.getByTestId('use-in-project-done')).toBeTruthy();
  });

  it('two quick presses send one request', async () => {
    let done: (v: unknown) => void = () => undefined;
    answer({
      'GET target': () => target(),
      'POST ai-selections': () => new Promise((r) => (done = r)),
    });
    wrap(<UseInProject versionId={id(9)} disabledReason={null} />);
    await flush();
    fireEvent.press(screen.getByTestId('use-in-project-button'));
    fireEvent.press(screen.getByTestId('use-in-project-button'));
    await flush();
    expect(writes()).toHaveLength(1);
    act(() => done(wrote(sel())));
    await flush();
  });

  it('asks before replacing the chosen one, and Cancel changes nothing', async () => {
    let calls = 0;
    answer({
      'GET target': () => target(),
      'POST ai-selections': (b) => {
        calls += 1;
        if (!(b as { replace: boolean }).replace) throw taken();
        return wrote(sel());
      },
    });
    wrap(<UseInProject versionId={id(9)} disabledReason={null} />);
    await flush();
    fireEvent.press(screen.getByTestId('use-in-project-button'));
    await flush();
    expect(screen.getByText('Replace the chosen concept for Living room?')).toBeTruthy();
    fireEvent.press(screen.getByText(C.cancel));
    expect(calls).toBe(1);
    fireEvent.press(screen.getByTestId('use-in-project-button'));
    await flush();
    fireEvent.press(screen.getByText(C.replaceConfirm));
    await flush();
    expect(calls).toBe(3);
    expect(screen.getByTestId('use-in-project-done')).toBeTruthy();
  });

  it('asks which project when there are two, and already chosen shows as done', async () => {
    answer({
      'GET target': () =>
        target({ project: null, rooms: [], projects: [P, { id: id(2), name: 'Flat two' }] }),
      'POST ai-selections': () => wrote(sel()),
    });
    const v = wrap(<UseInProject versionId={id(9)} disabledReason={null} />);
    await flush();
    fireEvent.press(screen.getByTestId('use-in-project-button'));
    expect(writes()).toEqual([]);
    fireEvent.press(screen.getByTestId(`use-in-${id(2)}`));
    await flush();
    expect(writes()[0]![1]).toBe(`/home-projects/${id(2)}/ai-selections`);
    v.unmount();
    answer({ 'GET target': () => target({ selection: sel() }) });
    wrap(<UseInProject versionId={id(9)} disabledReason={null} />);
    await flush();
    expect(screen.getByTestId('use-in-project-done')).toBeTruthy();
  });

  it('says why it is closed offline, and what went wrong after a failure', async () => {
    answer({ 'GET target': () => target() });
    const v = wrap(<UseInProject versionId={id(9)} disabledReason={C.offline} />);
    await flush();
    fireEvent.press(screen.getByTestId('use-in-project-button'));
    expect(writes()).toEqual([]);
    expect(screen.getByText(C.offline)).toBeTruthy();
    v.unmount();
    wrap(<UseInProject versionId={id(9)} disabledReason={null} />);
    await flush();
    fireEvent.press(screen.getByTestId('use-in-project-button'));
    await flush();
    expect(screen.getByText(C.failed)).toBeTruthy();
  });
});

describe('From Tatva AI on the project page', () => {
  it('shows each choice with its label, room and version, in one spoken name', async () => {
    answer({ 'GET ai-selections': () => listOf([sel({ note: 'Warm wood' })]) });
    wrap(<HubSelections projectId={P.id} />);
    await flush();
    expect(
      screen.getByLabelText(
        `Living room concept, ${AI_CONCEPT_LABEL}, version 3. ${C.chosen}. Warm wood`,
      ),
    ).toBeTruthy();
    expect(screen.getAllByText(AI_CONCEPT_LABEL)).toHaveLength(1);
  });

  it('AI-12 FR-3: shows how the picture was made, with its style, settings, changes and label', async () => {
    const facts = {
      style: 'Japandi',
      settings: ['What stays: Strict', 'Colour mood: Warm neutrals'],
      changed: ['Walls in paint, your choice'],
      source_file_id: id(41),
      made_at: '2026-12-19T10:00:00.000Z',
    };
    // A viewer in the household reads it too.
    answer({
      'GET ai-selections': () => listOf([sel({ facts }), sel({ id: id(21) })], false),
    });
    wrap(<HubSelections projectId={P.id} />);
    await flush();
    // An older picture without facts offers nothing.
    expect(screen.queryByTestId(`selection-facts-${id(21)}`)).toBeNull();
    fireEvent.press(screen.getByTestId(`selection-facts-${id(20)}`));
    await flush();
    expect(screen.getByTestId('selection-facts-style')).toHaveTextContent('Style: Japandi');
    for (const line of [...facts.settings, ...facts.changed, C.before])
      expect(screen.getByText(line)).toBeTruthy();
    expect(screen.getByTestId('selection-facts-label')).toHaveTextContent(
      `${AI_CONCEPT_LABEL}. Not to scale. 19 Dec 2026`,
    );
  });

  it('INT-02 FR-4: opens the design a picture came from, for the person who made it', async () => {
    answer({
      'GET ai-selections': () =>
        listOf([sel({ source: { kind: 'design', id: id(50) } }), sel({ id: id(21) })]),
    });
    wrap(<HubSelections projectId={P.id} />);
    await flush();
    expect(screen.queryByTestId(`selection-source-${id(21)}`)).toBeNull();
    fireEvent.press(screen.getByTestId(`selection-source-${id(20)}`));
    expect(router.push).toHaveBeenCalledWith({
      pathname: '/ai/workspace/[projectId]',
      params: { projectId: id(50) },
    });
    expect(sourceHref({ kind: 'idea', id: id(51) })).toMatchObject({ params: { runId: id(51) } });
    expect(sourceHref({ kind: 'room', id: id(52) })).toMatchObject({
      pathname: '/ai/redesign/[id]',
    });
  });

  it('INT-02 FR-2: names a product chosen from Shop the look', async () => {
    answer({
      'GET ai-selections': () =>
        listOf([sel({ role: 'product', title: 'Cane chair', label_key: null, file_id: null })]),
    });
    wrap(<HubSelections projectId={P.id} />);
    await flush();
    expect(screen.getByText('Cane chair', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.queryByText(AI_CONCEPT_LABEL)).toBeNull();
  });

  it('removes with eight seconds to undo', async () => {
    answer({
      'GET ai-selections': () => listOf([sel()]),
      [`DELETE ${id(20)}`]: () => null,
      'POST undo': () => wrote(sel()),
    });
    wrap(<HubSelections projectId={P.id} />);
    await flush();
    fireEvent.press(screen.getByTestId(`selection-change-${id(20)}`));
    fireEvent.press(screen.getByTestId('selection-remove'));
    await flush();
    expect(screen.getByText(C.empty)).toBeTruthy();
    const [text, action, ms] = mockToast.mock.calls[0] as [string, { onPress: () => void }, number];
    expect([text, ms]).toEqual([C.removed, UNDO_MS]);
    expect(UNDO_MS).toBe(8000);
    act(() => action.onPress());
    await flush();
    expect(screen.getByTestId(`selection-${id(20)}`)).toBeTruthy();
  });

  it('a viewer sees the cards and no way to change them', async () => {
    answer({ 'GET ai-selections': () => listOf([sel()], false) });
    wrap(<HubSelections projectId={P.id} />);
    await flush();
    expect(screen.getByTestId(`selection-${id(20)}`)).toBeTruthy();
    expect(screen.queryByTestId(`selection-change-${id(20)}`)).toBeNull();
  });

  it('draws nothing while off or not for them, and offers a retry after a failure', async () => {
    mockFlags = {};
    const v = wrap(<HubSelections projectId={P.id} />);
    await flush();
    expect(mockRequest).not.toHaveBeenCalled();
    expect(screen.queryByText(C.sectionTitle)).toBeNull();
    v.unmount();
    mockFlags = { mvx_ai_project_records: { state: 'on' } };
    answer({
      'GET ai-selections': () => {
        throw new ApiError('PROJECT_NOT_FOUND', 404, 'r1');
      },
    });
    const w = wrap(<HubSelections projectId={P.id} />);
    await flush();
    expect(screen.queryByText(C.sectionTitle)).toBeNull();
    w.unmount();
    answer({
      'GET ai-selections': () => {
        throw new ApiError('INTERNAL_ERROR', 500, 'r1');
      },
    });
    wrap(<HubSelections projectId={P.id} />);
    await flush();
    answer({ 'GET ai-selections': () => listOf([]) });
    fireEvent.press(screen.getByTestId('selections-retry'));
    await flush();
    expect(screen.getByText(C.empty)).toBeTruthy();
  });
});

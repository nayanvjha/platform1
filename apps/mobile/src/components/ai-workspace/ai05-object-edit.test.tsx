import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import {
  OBJECT_EDIT_COPY as C,
  type EditRegionRequest,
  type WorkspaceEdit,
  type WorkspaceLocks,
  type WorkspaceProject,
  type WorkspaceSegment,
} from '@tatva/contracts';
import { Pressable, View } from 'react-native';
import { wsId, wsProject, wsVersion } from '@/lib/testing/workspace-fixtures';
import { editRefusalOf } from './edit-model';
import { useObjectEdit } from './ObjectEdit';

// AI-05: one press is one preview, a lost answer is the same press again, and nothing becomes the
// member's design before Apply. Every value here is a TEST FIXTURE.

jest.mock('@/lib/session/store', () => ({ sessionStore: { get: () => Promise.resolve('token') } }));
jest.mock('@/components/ai/PrivateImage', () => ({ PrivateImage: () => null }));

const grid = { cols: 96, rows: 72, runs: [96 * 72] };
const segment = (label: string): WorkspaceSegment => ({
  label,
  file_id: wsId(91),
  score: 0.9,
  bounds: { x0: 0, y0: 0, x1: 1, y1: 1 },
  hit_grid: grid,
});
const base = wsVersion(2, { kind: 'ai_edit', is_current: true });
const result = wsVersion(3, { kind: 'ai_edit', source_version_id: base.id });

const project = (over: Partial<WorkspaceProject> = {}) =>
  wsProject({
    versions: [base, result],
    current_version_id: base.id,
    edits_state: 'on',
    edits: [],
    edit_uses: { remaining: 9 },
    segments: {
      state: 'ready',
      run_id: wsId(90),
      version_id: base.id,
      items: [segment('rug'), segment('sofa')],
    },
    ...over,
  });

const edit = (over: Partial<WorkspaceEdit> = {}): WorkspaceEdit =>
  ({
    id: wsId(200),
    status: 'done',
    stage: 'done',
    result_version_id: result.id,
    base_version_id: base.id,
    failure_code: null,
    use_returned: false,
    current_moved: false,
    ...over,
  }) as unknown as WorkspaceEdit;
const list = (id: string) => ({ ok: true, data: { current_version_id: id } });

type Api = Parameters<typeof useObjectEdit>[0]['ws'];
const makeWs = () => ({
  startEdit: jest.fn<Promise<unknown>, [EditRegionRequest]>(() =>
    Promise.resolve({ ok: true, data: { edit_id: wsId(200), run_id: wsId(201) } }),
  ),
  startSegments: jest.fn(() => Promise.resolve({ ok: true, data: { run_id: wsId(5) } })),
  select: jest.fn(),
  restore: jest.fn((id: string) => Promise.resolve(list(id))),
  branch: jest.fn(() => Promise.resolve(list(wsId(3)))),
});
type Ws = ReturnType<typeof makeWs>;

function Flow({
  p,
  ws,
  online = true,
  locks = null,
}: {
  p: WorkspaceProject;
  ws: Ws;
  online?: boolean;
  locks?: WorkspaceLocks | null;
}) {
  const api = useObjectEdit({
    ws: ws as unknown as Api,
    online,
    withConsent: (run) => run(),
    askConsent: jest.fn(),
    reloadAi: () => undefined,
    onCompare: () => undefined,
    editsLeft: { remaining: 9, limit: 20 },
    locks,
    onMore: () => undefined,
  });
  const pc = api.pieces(p);
  return (
    <View>
      <Pressable testID="open" onPress={() => api.start(base)} />
      {pc.canvas}
      {pc.settings()}
      {pc.footer}
      {pc.overlay}
    </View>
  );
}
const flush = () =>
  act(async () => {
    for (let i = 0; i < 10; i += 1) await Promise.resolve();
  });
const press = async (id: string) => {
  fireEvent.press(screen.getByTestId(id));
  await flush();
};
const radio = (name: string) => fireEvent.press(screen.getByRole('radio', { name }));
async function open(props: Partial<Parameters<typeof Flow>[0]> = {}) {
  const ws = makeWs();
  const view = render(<Flow p={project()} ws={ws} {...props} />);
  await press('open');
  const show = (p: WorkspaceProject) => view.rerender(<Flow p={p} ws={ws} {...props} />);
  return { ws, show };
}
const removeSofa = async () => {
  radio('Sofa');
  radio(C.verbs.remove);
  await press('object-preview');
};
const line = () => screen.getByTestId('object-cost');

describe('AI-05 edit one object on the phone', () => {
  it('asks for the object and the words, says the cost, and sends one preview for two taps', async () => {
    const { ws } = await open();
    expect(line()).toHaveTextContent(C.chooseObject);
    radio('Sofa');
    radio(C.verbs.replace);
    expect(line()).toHaveTextContent(C.chooseWords);
    fireEvent.changeText(screen.getByTestId('object-words'), 'dark green velvet sofa');
    expect(line()).toHaveTextContent(/This uses 1 edit\./);
    expect(ws.startEdit).not.toHaveBeenCalled();
    // Both taps land before the screen is drawn again, as two quick ones do on a slow phone.
    act(() => {
      const b = screen.getByTestId('object-preview');
      fireEvent.press(b);
      fireEvent.press(b);
    });
    await flush();
    expect(ws.startEdit).toHaveBeenCalledTimes(1);
    expect(ws.startEdit.mock.calls[0]![0]).toMatchObject({
      base_version_id: base.id,
      kind: 'replace',
      instruction: 'Replace the sofa with dark green velvet sofa',
      selection: { kind: 'segment', label: 'sofa' },
      preview: true,
    });
  });

  it('finds an object by its name, without marking it, and says when there is none', async () => {
    await open();
    fireEvent.changeText(screen.getByTestId('object-name'), 'piano');
    await press('object-name-choose');
    expect(screen.getByText(C.notFound)).toBeTruthy();
    fireEvent.changeText(screen.getByTestId('object-name'), 'the rug');
    await press('object-name-choose');
    expect(screen.getByRole('radio', { name: 'Rug' }).props.accessibilityState).toMatchObject({
      checked: true,
    });
  });

  it.each([0, 502])(
    'sends the very same press again after an answer lost with %i',
    async (status) => {
      const { ws } = await open();
      ws.startEdit.mockResolvedValueOnce({ ok: false, status, code: 'UNKNOWN', details: {} });
      await removeSofa();
      expect(screen.getByText(C.lost)).toBeTruthy();
      await press('object-preview');
      expect(ws.startEdit.mock.calls[1]![0]).toEqual(ws.startEdit.mock.calls[0]![0]);
    },
  );

  it('applies, undoes and brings back without deleting', async () => {
    const { ws, show } = await open();
    await removeSofa();
    show(project({ edits: [edit()] }));
    expect(screen.getByText('Object removed: sofa')).toBeTruthy();
    expect(within(screen.getByTestId('object-result')).getByTestId('honesty-label')).toBeTruthy();
    expect(screen.getByText(C.label)).toBeTruthy();
    expect(ws.restore).not.toHaveBeenCalled();
    await press('object-apply');
    expect(ws.restore).toHaveBeenLastCalledWith(result.id);
    await press('object-undo');
    expect(ws.restore).toHaveBeenLastCalledWith(base.id);
    await press('object-redo');
    expect(ws.restore).toHaveBeenLastCalledWith(result.id);
  });

  it('Discard goes back to the picture and moves nothing', async () => {
    const { ws, show } = await open();
    await removeSofa();
    show(project({ edits: [edit()] }));
    await press('object-discard');
    expect(ws.restore).not.toHaveBeenCalled();
    expect(ws.select).toHaveBeenLastCalledWith({ kind: 'version', versionId: base.id });
  });

  it('says a locked part before anything is sent', async () => {
    const { ws } = await open({
      locks: {
        source_version_id: base.id,
        locks: [{ element: 'rug', source_version_id: base.id }],
        regenerate_available: true,
        updated_at: null,
      },
    });
    radio('Rug');
    radio(C.verbs.remove);
    expect(screen.getByTestId('object-locked')).toBeTruthy();
    await press('object-preview');
    expect(ws.startEdit).not.toHaveBeenCalled();
  });

  it('offers a new version after twenty edits, and says a failed edit used nothing', async () => {
    const { ws, show } = await open();
    ws.startEdit.mockResolvedValueOnce({
      ok: false,
      status: 409,
      code: 'INVALID_STATE',
      details: { reason: 'edit_chain_full' },
    });
    await removeSofa();
    await press('object-start-new');
    expect(ws.branch).toHaveBeenCalledWith(base.id);
    await press('open');
    await removeSofa();
    show(
      project({ edits: [edit({ status: 'failed', result_version_id: null, use_returned: true })] }),
    );
    expect(screen.getByText(C.failed)).toBeTruthy();
  });

  it('says the lighting is locked, where the light is changed', () => {
    const r = { status: 409, code: 'INVALID_STATE', details: { reason: 'locked_light' } };
    expect(editRefusalOf(r)).toMatchObject({
      text: 'The lighting is locked. Unlock it to change the light.',
    });
  });

  it('is blocked offline', async () => {
    const { ws } = await open({ online: false });
    radio('Sofa');
    radio(C.verbs.remove);
    await press('object-preview');
    expect(line()).toHaveTextContent(C.offline);
    expect(ws.startEdit).not.toHaveBeenCalled();
  });
});

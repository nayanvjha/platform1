import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import {
  OBJECT_EDIT_COPY as C,
  type CatalogueCard,
  type EditRegionRequest,
  type WorkspaceEdit,
  type WorkspaceLocks,
  type WorkspaceProject,
  type WorkspaceSegment,
} from '@tatva/contracts';
import { Pressable, Text, View } from 'react-native';
import { wsId, wsProject, wsVersion } from '@/lib/testing/workspace-fixtures';
import { editRefusalOf } from './edit-model';
import { useObjectEdit } from './ObjectEdit';

// AI-05: one press is one preview, a lost answer is the same press again, and nothing becomes the
// member's design before Apply. Every value here is a TEST FIXTURE.

jest.mock('@/lib/session/store', () => ({ sessionStore: { get: () => Promise.resolve('token') } }));
const mockBrowse = jest.fn<Promise<unknown>, [Record<string, unknown>]>();
jest.mock('@/lib/products', () => ({ productsApi: { browse: (q: never) => mockBrowse(q) } }));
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
  removeVersion: jest.fn((_id: string) => Promise.resolve(list(base.id))),
  branch: jest.fn(() => Promise.resolve(list(wsId(3)))),
});
type Ws = ReturnType<typeof makeWs>;

function Flow({
  p,
  ws,
  online = true,
  locks = null,
  products = false,
  productSearch = true,
}: {
  p: WorkspaceProject;
  ws: Ws;
  online?: boolean;
  locks?: WorkspaceLocks | null;
  products?: boolean;
  productSearch?: boolean;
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
    products,
    productSearch,
    onMore: () => undefined,
  });
  const pc = api.pieces(p);
  return (
    <View>
      <Pressable testID="open" onPress={() => api.start(base)} />
      {pc.canvas}
      <Text testID="raise">{pc.raise}</Text>
      {pc.settings(openFull)}
      {pc.footer}
      {pc.overlay}
    </View>
  );
}
const openFull = jest.fn();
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

  it('a chosen object raises the panel with its actions first; words open it fully', async () => {
    openFull.mockClear();
    await open();
    expect(screen.getByTestId('raise')).toHaveTextContent('');
    expect(screen.getByTestId('ws-mask-help')).toHaveTextContent('Tap an object to select it.');
    radio('Sofa');
    expect(screen.getByTestId('raise')).toHaveTextContent('object sofa');
    expect(screen.getByTestId('ws-mask-help')).toHaveTextContent('Chosen: Sofa');
    const order = screen.getAllByRole('radio').map((r) => r.props.accessibilityLabel as string);
    expect(order.indexOf(C.verbs.remove)).toBeLessThan(order.indexOf('Sofa'));
    radio(C.verbs.remove);
    expect(openFull).not.toHaveBeenCalled();
    radio(C.verbs.replace);
    expect(openFull).toHaveBeenCalledTimes(1);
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
    // "Applied" with its Undo comes into sight by itself.
    expect(screen.getByTestId('raise')).toHaveTextContent(new RegExp(C.applied));
    expect(ws.restore).toHaveBeenLastCalledWith(result.id);
    await press('object-undo');
    expect(ws.restore).toHaveBeenLastCalledWith(base.id);
    await press('object-redo');
    expect(ws.restore).toHaveBeenLastCalledWith(result.id);
  });

  it('Discard removes the preview and goes back to the picture', async () => {
    const { ws, show } = await open();
    await removeSofa();
    show(project({ edits: [edit()] }));
    await press('object-discard');
    expect(ws.restore).not.toHaveBeenCalled();
    expect(ws.removeVersion).toHaveBeenCalledWith(result.id);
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
    expect(screen.getByTestId('object-locked')).toHaveTextContent(
      /You chose to keep this part.*Keep parts and redesign the rest/,
    );
    await press('object-preview');
    expect(ws.startEdit).not.toHaveBeenCalled();
  });

  it('says where the kept parts are when only the server knew of the lock', async () => {
    const { ws } = await open();
    ws.startEdit.mockResolvedValueOnce({
      ok: false,
      status: 409,
      code: 'INVALID_STATE',
      details: { reason: 'locked_part' },
    });
    await removeSofa();
    expect(screen.getByTestId('object-note')).toHaveTextContent(
      /You chose to keep this part.*Keep parts and redesign the rest/,
    );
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
      text: 'You chose to keep the lighting. Take it out of your kept parts to change the light.',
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

describe('AI-05 FR-2 replace with a listed product', () => {
  const card: CatalogueCard = {
    id: wsId(500),
    name: 'TEST Cane sofa',
    brand: 'TEST Maker',
    brand_slug: 'test-maker',
    category: 'sofa',
    styles: [],
    materials: ['solid_wood'],
    colours: ['walnut'],
    cover: null,
    data_state: 'unverified',
    size: {
      min_width_mm: 1800,
      max_width_mm: 1800,
      min_depth_mm: 800,
      max_depth_mm: 800,
      min_height_mm: 750,
      max_height_mm: 750,
    },
    size_count: 1,
  };
  const answer = (data: CatalogueCard[]) => ({ data, total: data.length });
  beforeEach(() => mockBrowse.mockReset());
  const replaceSofa = async (o: Parameters<typeof open>[0] = { products: true }) => {
    const r = await open(o);
    radio('Sofa');
    radio(C.verbs.replace);
    return r;
  };

  it('lists the same kind of thing, and a choice becomes words that are sent as words', async () => {
    mockBrowse.mockResolvedValue(answer([card]));
    const { ws } = await replaceSofa();
    expect(mockBrowse).not.toHaveBeenCalled();
    await press('object-products-open');
    expect(mockBrowse).toHaveBeenCalledWith({ page: 1, category: 'sofa' });
    // What the picture will and will not be is said before anything is chosen.
    expect(screen.getByText(C.productsNote)).toBeTruthy();
    await press(`product-tile-${card.id}`);
    expect(screen.getByTestId('object-words').props.value).toBe('TEST Cane sofa, in solid wood');
    expect(screen.getByTestId('object-product-picked')).toBeTruthy();
    expect(ws.startEdit).not.toHaveBeenCalled();
    await press('object-preview');
    const body = ws.startEdit.mock.calls[0]![0];
    expect(body.instruction).toBe('Replace the sofa with TEST Cane sofa, in solid wood');
    expect(body).not.toHaveProperty('reference_ids');
    // Changed words are the member's own again.
    act(() => {
      fireEvent.changeText(screen.getByTestId('object-words'), 'a cane sofa');
    });
    expect(screen.queryByTestId('object-product-picked')).toBeNull();
  });

  it('searches every kind, says when nothing matches, and can be asked again after a failure', async () => {
    mockBrowse.mockRejectedValueOnce(new Error('lost')).mockResolvedValue(answer([]));
    await replaceSofa();
    await press('object-products-open');
    expect(screen.getByText(C.productsFailed)).toBeTruthy();
    await press('object-products-retry');
    expect(screen.getByTestId('object-products-none')).toBeTruthy();
    act(() => {
      fireEvent.changeText(screen.getByTestId('object-products-search'), ' lamp ');
    });
    await press('object-products-find');
    expect(mockBrowse).toHaveBeenLastCalledWith({ page: 1, q: 'lamp' });
  });

  it('a list closed and opened again after "Show more" has each product once', async () => {
    const second = { ...card, id: wsId(501), name: 'TEST Teak sofa' };
    mockBrowse.mockImplementation((q) =>
      Promise.resolve({ data: q.page === 1 ? [card] : [second], total: 2 }),
    );
    await replaceSofa();
    await press('object-products-open');
    await press('object-products-more');
    await press('object-products-open');
    await press('object-products-open');
    expect(mockBrowse).toHaveBeenCalledTimes(3);
    expect(screen.getAllByTestId(`product-tile-${card.id}`)).toHaveLength(1);
    expect(screen.getAllByTestId(`product-tile-${second.id}`)).toHaveLength(1);
  });

  it('has no search box while product search is off, and does not ask for another word', async () => {
    mockBrowse.mockResolvedValue(answer([]));
    await replaceSofa({ products: true, productSearch: false });
    await press('object-products-open');
    expect(screen.queryByTestId('object-products-search')).toBeNull();
    expect(screen.getByText(C.productsNoneHere)).toBeTruthy();
  });

  it('is not offered while the catalogue is off, and says so offline', async () => {
    await replaceSofa({});
    expect(screen.queryByTestId('object-products')).toBeNull();
    screen.unmount();
    await replaceSofa({ products: true, online: false });
    await press('object-products-open');
    expect(screen.getByTestId('object-products-offline')).toBeTruthy();
    expect(mockBrowse).not.toHaveBeenCalled();
  });
});

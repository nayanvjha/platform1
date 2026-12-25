import type { CanvasElement } from '@tatva/contracts';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { ApiError } from './api';
import type { KeptDoc } from './canvas/store';
import { useCanvasDoc } from './canvas/use-canvas-doc';

/** G-17: "This design changed on another device". Keep mine resends; Use theirs lets mine go. */
let mockKept: KeptDoc | null = null;
const mockRead = jest.fn<Promise<unknown>, []>();
const mockOps = jest.fn<Promise<unknown>, unknown[]>();
jest.mock('./canvas/store', () => ({
  readKeptDoc: () => Promise.resolve(mockKept),
  writeKeptDoc: (_id: string, v: KeptDoc) => (mockKept = v),
  dropKeptDoc: () => (mockKept = null),
}));
jest.mock('./canvas/api', () => ({
  canvasDocsApi: { read: () => mockRead(), ops: (...a: unknown[]) => mockOps(...a) },
}));

const ID = '00000000-0000-4000-8000-000000000001';
const el = (x: number): CanvasElement => ({
  id: ID,
  type: 'sticky',
  parent_id: null,
  z: 1,
  x,
  y: 0,
  w: 100,
  h: 100,
  rotation: 0,
  locked: false,
  version: 1,
  file_id: null,
  props: { text: 'Note', colour: 'sand' },
});
const server = (version: number, x: number) => ({
  document: { id: 'd', title: 'Board', version, role: 'owner' },
  elements: [el(x)],
});

async function conflict() {
  mockKept = null;
  mockRead.mockReset().mockResolvedValue(server(1, 0));
  mockOps
    .mockReset()
    .mockRejectedValueOnce(new ApiError('CANVAS_VERSION_CONFLICT', 409, 'r1'))
    .mockResolvedValue({ version: 3, merged: false, elements: [] });
  const h = renderHook(() => useCanvasDoc('d'));
  await waitFor(() => expect(h.result.current.load).toBe('ready'));
  act(() => h.result.current.apply([{ op: 'update', id: ID, fields: { x: 50 } }]));
  await waitFor(() => expect(h.result.current.doc!.status).toBe('conflict'), { timeout: 4000 });
  mockRead.mockResolvedValue(server(2, 900));
  return h;
}
const x = (h: Awaited<ReturnType<typeof conflict>>) => h.result.current.doc!.scene.get(ID)!.x;

describe('a canvas changed on another device', () => {
  it('Use theirs shows the other version and sends nothing of mine', async () => {
    const h = await conflict();
    await act(async () => h.result.current.useTheirs());
    expect(x(h)).toBe(900);
    expect(h.result.current.doc!.status).toBe('saved');
    await waitFor(() => expect(mockKept!.pending).toEqual([]));
    expect(mockOps).toHaveBeenCalledTimes(1);
  });

  it('Use theirs while the server cannot be reached keeps my changes and the question', async () => {
    const h = await conflict();
    mockRead.mockRejectedValue(new Error('offline'));
    await act(async () => h.result.current.useTheirs());
    expect(x(h)).toBe(50);
    expect(h.result.current.doc!.status).toBe('conflict');
    await waitFor(() => expect(mockKept!.pending).toHaveLength(1));
  });

  it('Keep mine sends my change on top of the other version', async () => {
    const h = await conflict();
    await act(async () => h.result.current.keepMine());
    await waitFor(() => expect(mockOps).toHaveBeenCalledTimes(2), { timeout: 4000 });
    expect(mockOps.mock.calls[1]!.slice(1)).toEqual([
      2,
      [{ op: 'update', id: ID, fields: { x: 50 } }],
    ]);
  });
});

describe("the phone's copy of a canvas", () => {
  it('holds a change even when the page is left straight after it', async () => {
    mockKept = null;
    mockRead.mockReset().mockResolvedValue(server(1, 0));
    mockOps.mockReset().mockResolvedValue({ version: 2, merged: false, elements: [] });
    const h = renderHook(() => useCanvasDoc('d'));
    await waitFor(() => expect(h.result.current.load).toBe('ready'));
    act(() => h.result.current.apply([{ op: 'update', id: ID, fields: { x: 50 } }]));
    h.unmount();
    // No waiting here: the copy is written as the page goes, not some time later.
    expect(mockKept!.pending).toEqual([{ op: 'update', id: ID, fields: { x: 50 } }]);
  });
});

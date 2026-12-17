import type { CanvasElement, CanvasOp } from '@tatva/contracts';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { NetworkError } from './api';
import type { KeptDoc } from './canvas/store';
import { useCanvasDoc } from './canvas/use-canvas-doc';

/** SMC-06: unsaved changes from an earlier visit wait for "Restore or discard". */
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
const GONE = '00000000-0000-4000-8000-000000000002';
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
const move: CanvasOp = { op: 'update', id: ID, fields: { x: 50 } };
const server = {
  document: { id: 'd', title: 'Board', version: 4, role: 'owner' },
  elements: [el(0)],
};

async function open(ask: boolean, pending: CanvasOp[] = [move]) {
  mockKept = { version: 3, elements: [el(0)], pending };
  mockRead.mockReset().mockResolvedValue(server);
  mockOps.mockReset().mockResolvedValue({ version: 5, merged: false, elements: [] });
  const h = renderHook(() => useCanvasDoc('d', ask));
  await waitFor(() => expect(h.result.current.load).toBe('ready'));
  return h;
}
const x = (h: Awaited<ReturnType<typeof open>>) => h.result.current.doc!.scene.get(ID)!.x;

describe('unsaved changes from an earlier visit', () => {
  it('shows the saved version, sends nothing and keeps the changes until there is an answer', async () => {
    const h = await open(true);
    expect(h.result.current.held).toBe(1);
    expect(x(h)).toBe(0);
    await act(() => new Promise((r) => setTimeout(r, 1500)));
    expect(mockOps).not.toHaveBeenCalled();
    // Closing the app at the question loses nothing: the phone still holds the change.
    expect(mockKept!.pending).toEqual([move]);
  });

  it('Restore puts them back and saves them on the version read from the server', async () => {
    const h = await open(true);
    act(() => h.result.current.restore());
    expect(x(h)).toBe(50);
    expect(h.result.current.held).toBe(0);
    await waitFor(() => expect(mockOps).toHaveBeenCalledTimes(1), { timeout: 4000 });
    expect(mockOps.mock.calls[0]!.slice(1)).toEqual([4, [move]]);
    await waitFor(() => expect(mockKept!.pending).toEqual([]));
  });

  it('Restore leaves out a change to an item someone deleted', async () => {
    const h = await open(true, [{ op: 'update', id: GONE, fields: { x: 9 } }, move]);
    act(() => h.result.current.restore());
    expect(x(h)).toBe(50);
    expect(h.result.current.doc!.pending).toEqual([move]);
  });

  it('Discard keeps the saved version and forgets them', async () => {
    const h = await open(true);
    act(() => h.result.current.discard());
    expect(h.result.current.held).toBe(0);
    expect(x(h)).toBe(0);
    await waitFor(() => expect(mockKept!.pending).toEqual([]));
    expect(mockOps).not.toHaveBeenCalled();
  });

  it('never asks about changes made in this visit', async () => {
    const h = await open(true, []);
    act(() => h.result.current.apply([move]));
    await act(async () => h.result.current.reload());
    expect(h.result.current.held).toBe(0);
    expect(x(h)).toBe(50);
  });

  it('shows them while offline, and does not ask once the server answers', async () => {
    mockKept = { version: 3, elements: [el(0)], pending: [move] };
    mockRead.mockReset().mockRejectedValue(new NetworkError('r1', false));
    const h = renderHook(() => useCanvasDoc('d', true));
    await waitFor(() => expect(h.result.current.load).toBe('ready'));
    expect(x(h)).toBe(50);
    mockRead.mockResolvedValue(server);
    await act(async () => h.result.current.reload());
    expect(h.result.current.held).toBe(0);
    expect(x(h)).toBe(50);
  });

  it('a reload while the question is open (a photo arrived) answers nothing by itself', async () => {
    const h = await open(true);
    await act(async () => h.result.current.reload());
    expect(h.result.current.held).toBe(1);
    expect(x(h)).toBe(0);
    expect(mockKept!.pending).toEqual([move]);
    act(() => h.result.current.discard());
    expect(x(h)).toBe(0);
    await waitFor(() => expect(mockKept!.pending).toEqual([]));
  });

  it('Restore after a photo arrived puts them back once', async () => {
    const h = await open(true);
    await act(async () => h.result.current.reload());
    act(() => h.result.current.restore());
    expect(x(h)).toBe(50);
    expect(h.result.current.doc!.pending).toEqual([move]);
  });

  it('an answer given while the canvas is being read again is kept, once', async () => {
    const h = await open(true);
    let answer: (v: unknown) => void = () => undefined;
    mockRead.mockImplementationOnce(() => new Promise((r) => (answer = r)));
    act(() => void h.result.current.reload());
    await waitFor(() => expect(mockRead).toHaveBeenCalledTimes(2));
    act(() => h.result.current.restore());
    await act(() => {
      answer(server);
      return Promise.resolve();
    });
    expect(x(h)).toBe(50);
    expect(h.result.current.held).toBe(0);
    expect(h.result.current.doc!.pending).toEqual([move]);
  });

  it('a reload that cannot reach the server leaves the page and the question alone', async () => {
    const h = await open(true);
    mockRead.mockRejectedValue(new NetworkError('r1', false));
    await act(async () => h.result.current.reload());
    expect(h.result.current.load).toBe('ready');
    expect(h.result.current.held).toBe(1);
    expect(x(h)).toBe(0);
    expect(mockKept!.pending).toEqual([move]);
  });

  it('without the switch they go straight back, as before', async () => {
    const h = await open(false);
    expect(h.result.current.held).toBe(0);
    expect(x(h)).toBe(50);
  });
});

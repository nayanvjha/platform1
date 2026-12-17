import { act, renderHook, waitFor } from '@testing-library/react-native';
import { AppState } from 'react-native';
import { useCanvasUploads } from './canvas/uploads';

/** SMC-06 (F-73): a photo on its way to a canvas survives the app being closed. */
const mockFiles = new Map<string, string>();
jest.mock('expo-file-system', () => {
  class File {
    path: string;
    constructor(dir: string, name?: string) {
      this.path = name ? `${dir}/${name}` : dir;
    }
    get exists() {
      return mockFiles.has(this.path);
    }
    create() {
      mockFiles.set(this.path, '');
    }
    write(s: string) {
      mockFiles.set(this.path, s);
    }
    text() {
      return Promise.resolve(mockFiles.get(this.path) ?? '');
    }
    delete() {
      mockFiles.delete(this.path);
    }
  }
  return { Paths: { cache: 'cache', document: 'document' }, File };
});
let mockIds = 0;
jest.mock('expo-crypto', () => ({ randomUUID: () => `key-${++mockIds}` }));
const mockUpload = jest.fn<Promise<{ fileId: string }>, unknown[]>();
jest.mock('./upload', () => ({
  prepareImage: () =>
    Promise.resolve({ uri: 'cache/photo.jpg', size: 9, sha256: 'ab', mime: 'image/jpeg' }),
  uploadFile: (...a: unknown[]) => mockUpload(...a),
}));
const mockRequest = jest.fn<Promise<unknown>, unknown[]>();
jest.mock('./api', () => ({ api: { request: (...a: unknown[]) => mockRequest(...a) } }));

const PICKED = { uri: 'x', width: 1, height: 1, mimeType: null, fileSize: null };
const FILE = '00000000-0000-4000-8000-000000000009';
const never = () => new Promise<never>(() => undefined);
const placed = jest.fn();
const open = (on = true) =>
  renderHook((p: { on: boolean }) => useCanvasUploads('d', p.on, placed), {
    initialProps: { on },
  });
const notes = () => [...mockFiles.keys()].filter((k) => k.startsWith('document/'));
const settle = () => act(() => new Promise((r) => setTimeout(r, 20)));

let foreground: () => void;
beforeEach(() => {
  mockFiles.clear();
  mockFiles.set('cache/photo.jpg', 'bytes');
  placed.mockClear();
  mockUpload.mockReset().mockResolvedValue({ fileId: FILE });
  mockRequest.mockReset().mockResolvedValue({});
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_e, f) => {
    foreground = () => f('active');
    return { remove: () => undefined };
  });
});
afterEach(() => jest.restoreAllMocks());

describe('a photo on its way to a canvas', () => {
  it('is placed where it was asked for, and leaves nothing behind', async () => {
    const h = open();
    await act(() => h.result.current.add(PICKED, { x: 10.4, y: 20 }));
    expect(mockUpload.mock.calls[0]![1]).toBe('canvas_asset');
    expect(mockRequest.mock.calls[0]).toEqual([
      '/canvas/documents/d/import',
      expect.objectContaining({ body: { source: 'file', file_id: FILE, x: 10, y: 20 } }),
    ]);
    expect(placed).toHaveBeenCalledTimes(1);
    expect(notes()).toEqual([]);
    // Nor the prepared picture itself.
    expect(mockFiles.size).toBe(0);
    expect(h.result.current).toMatchObject({ stuck: 0, sending: false });
  });

  it('closed while sending, it is sent again from the start when the canvas opens', async () => {
    mockUpload.mockImplementationOnce(never);
    const first = open();
    act(() => void first.result.current.add(PICKED, { x: 1, y: 2 }));
    await waitFor(() => expect(mockUpload).toHaveBeenCalledTimes(1));
    expect(notes()).toHaveLength(1);
    // Where the picture is on this phone, never a link to it.
    expect(mockFiles.get(notes()[0]!)).not.toContain('http');
    first.unmount();

    open();
    await waitFor(() => expect(placed).toHaveBeenCalledTimes(1));
    expect(mockUpload).toHaveBeenCalledTimes(2);
    expect(notes()).toEqual([]);
  });

  it('closed after the server had it, only the placing is repeated, under the same key', async () => {
    mockRequest.mockImplementationOnce(never);
    const first = open();
    act(() => void first.result.current.add(PICKED, { x: 1, y: 2 }));
    await waitFor(() => expect(mockRequest).toHaveBeenCalledTimes(1));
    first.unmount();
    mockFiles.delete('cache/photo.jpg');

    open();
    await waitFor(() => expect(placed).toHaveBeenCalledTimes(1));
    expect(mockUpload).toHaveBeenCalledTimes(1);
    const key = (n: number) => mockRequest.mock.calls[n]![1] as { idempotencyKey: string };
    expect(key(0).idempotencyKey).toMatch(/^key-/);
    expect(key(1).idempotencyKey).toBe(key(0).idempotencyKey);
  });

  it('that fails is counted, kept, and goes on Retry or is let go on Remove', async () => {
    mockUpload.mockRejectedValue(new Error('no'));
    const h = open();
    await act(() => h.result.current.add(PICKED, { x: 1, y: 2 }));
    expect(h.result.current).toMatchObject({ stuck: 1, gone: false, sending: false });
    expect(notes()).toHaveLength(1);
    act(() => h.result.current.retry());
    await waitFor(() => expect(mockUpload).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(h.result.current.stuck).toBe(1));
    expect(mockFiles.has('cache/photo.jpg')).toBe(true);
    act(() => h.result.current.remove());
    expect(h.result.current.stuck).toBe(0);
    expect(mockFiles.size).toBe(0);
  });

  it('still on its way at sign-out is not written down again when it arrives', async () => {
    let arrive: (v: { fileId: string }) => void = () => undefined;
    mockUpload.mockImplementationOnce(() => new Promise((r) => (arrive = r)));
    mockRequest.mockImplementationOnce(never);
    const h = open();
    act(() => void h.result.current.add(PICKED, { x: 1, y: 2 }));
    await waitFor(() => expect(notes()).toHaveLength(1));
    h.unmount();
    mockFiles.clear(); // What signing out does to the notes.
    await act(() => {
      arrive({ fileId: FILE });
      return Promise.resolve();
    });
    await waitFor(() => expect(mockRequest).toHaveBeenCalledTimes(1));
    expect(notes()).toEqual([]);
  });

  it('the phone no longer has is said to be gone, and is not sent', async () => {
    mockUpload.mockImplementationOnce(never);
    const first = open();
    act(() => void first.result.current.add(PICKED, { x: 1, y: 2 }));
    await waitFor(() => expect(notes()).toHaveLength(1));
    first.unmount();
    mockFiles.delete('cache/photo.jpg');
    const h = open();
    await waitFor(() => expect(h.result.current).toMatchObject({ stuck: 1, gone: true }));
    expect(mockUpload).toHaveBeenCalledTimes(1);
  });

  it('that broke while the app was away is sent once more, not for ever', async () => {
    let fail: (e: Error) => void = () => undefined;
    mockUpload
      .mockImplementationOnce(() => new Promise((_r, no) => (fail = no)))
      .mockRejectedValue(new Error('still no'));
    const h = open();
    await settle();
    act(() => void h.result.current.add(PICKED, { x: 1, y: 2 }));
    await waitFor(() => expect(mockUpload).toHaveBeenCalledTimes(1));
    act(() => foreground());
    // Coming back never starts a second copy of one that is still going.
    expect(mockUpload).toHaveBeenCalledTimes(1);
    act(() => fail(new Error('cut off')));
    await waitFor(() => expect(mockUpload).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(h.result.current.stuck).toBe(1));
    expect(mockUpload).toHaveBeenCalledTimes(2);
    // And one that is stuck goes again on the next return to the app.
    mockUpload.mockResolvedValue({ fileId: FILE });
    act(() => foreground());
    await waitFor(() => expect(placed).toHaveBeenCalledTimes(1));
  });

  it('waits while the canvas may not be changed or the phone is offline', async () => {
    mockUpload.mockImplementationOnce(never);
    const first = open();
    act(() => void first.result.current.add(PICKED, { x: 1, y: 2 }));
    await waitFor(() => expect(notes()).toHaveLength(1));
    first.unmount();
    const h = open(false);
    await settle();
    expect(mockUpload).toHaveBeenCalledTimes(1);
    h.rerender({ on: true });
    await waitFor(() => expect(placed).toHaveBeenCalledTimes(1));
  });
});

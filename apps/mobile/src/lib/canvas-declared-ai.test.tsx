import { renderHook, waitFor } from '@testing-library/react-native';
import { useCanvasDoc } from './canvas/use-canvas-doc';

const mockRead = jest.fn<Promise<unknown>, [string]>();
jest.mock('./canvas/api', () => ({ canvasDocsApi: { read: (id: string) => mockRead(id) } }));
jest.mock('./canvas/store', () => ({
  readKeptDoc: () => Promise.resolve(null),
  writeKeptDoc: () => Promise.resolve(),
}));

describe('SMC-07: what a canvas says about its pictures', () => {
  it('the canvas read keeps what the server said, and nothing when it said nothing', async () => {
    const full = (declared?: object) => ({
      document: { id: 'd', version: 1, role: 'owner', title: 'Hall' },
      elements: [],
      ...(declared ? { declared_ai: declared } : {}),
    });
    mockRead.mockResolvedValueOnce(full([{ file_id: 'f1', value: 'other_tool' }]));
    const { result, unmount } = renderHook(() => useCanvasDoc('d'));
    await waitFor(() => expect(result.current.load).toBe('ready'));
    expect([...result.current.declared]).toEqual([['f1', 'other_tool']]);
    unmount();
    mockRead.mockResolvedValueOnce(full());
    const off = renderHook(() => useCanvasDoc('d'));
    await waitFor(() => expect(off.result.current.load).toBe('ready'));
    expect(off.result.current.declared.size).toBe(0);
  });
});

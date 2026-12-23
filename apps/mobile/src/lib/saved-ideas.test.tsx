import { act, renderHook, waitFor } from '@testing-library/react-native';
import { useSavedIdeas } from './saved-ideas';

type Answer = { portfolio_image_ids: string[] };
const mock = {
  read: jest.fn<Promise<Answer>, []>(),
  back: () => undefined as void,
};
jest.mock('./boards', () => ({
  boardsApi: { savedIdeas: (): Promise<unknown> => mock.read() },
}));
jest.mock('./reload-on-return', () => ({
  useReloadOnReturn: (f: () => void) => {
    mock.back = f;
  },
}));

const holds = (...ids: string[]) => ({ portfolio_image_ids: ids });
const show = (on = true) => renderHook(() => useSavedIdeas(on));
const ids = (r: { current: ReturnType<typeof useSavedIdeas> }) => [...r.current.saved].sort();

beforeEach(() => {
  mock.read = jest.fn<Promise<Answer>, []>().mockResolvedValue(holds('a'));
});

describe('useSavedIdeas', () => {
  it('shows what is already on a board, before anything is saved here', async () => {
    const { result } = show();
    await waitFor(() => expect(ids(result)).toEqual(['a']));
  });

  it('asks nothing while off, and still shows what was saved here', () => {
    const { result } = show(false);
    act(() => result.current.mark('b', true));
    expect(mock.read).not.toHaveBeenCalled();
    expect(ids(result)).toEqual(['b']);
  });

  it('a save made while the read is on its way is kept', async () => {
    let answer: (a: Answer) => void = () => undefined;
    mock.read.mockReturnValue(new Promise((r) => (answer = r)));
    const { result } = show();
    act(() => result.current.mark('b', true));
    await act(async () => {
      answer(holds('a'));
      await Promise.resolve();
    });
    expect(ids(result)).toEqual(['a', 'b']);
  });

  it('removing one here clears its mark', async () => {
    const { result } = show();
    await waitFor(() => expect(ids(result)).toEqual(['a']));
    act(() => result.current.mark('a', false));
    expect(ids(result)).toEqual([]);
  });

  it('coming back shows one taken off its board elsewhere', async () => {
    const { result } = show();
    await waitFor(() => expect(ids(result)).toEqual(['a']));
    act(() => result.current.mark('b', true));
    mock.read.mockResolvedValue(holds('a'));
    await act(async () => {
      mock.back();
      await Promise.resolve();
    });
    expect(ids(result)).toEqual(['a']);
  });

  it('a failed read keeps the marks', async () => {
    const { result } = show();
    await waitFor(() => expect(ids(result)).toEqual(['a']));
    mock.read.mockRejectedValue(new Error('offline'));
    await act(async () => {
      mock.back();
      await Promise.resolve();
    });
    expect(ids(result)).toEqual(['a']);
  });
});

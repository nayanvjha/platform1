import { act, fireEvent, renderHook, screen, waitFor } from '@testing-library/react-native';
import { AppState } from 'react-native';
import type { Me } from '@tatva/contracts';
import type * as ApiModule from '@/lib/api';
import { useTatvaAiConcepts } from '../ideas/useTatvaAiConcepts';
import { flush, isDisabled, wrap } from '../project-record/testing';
import { saveShareRows } from '../ai-workspace/SaveShareSheet';
import { PUBLISH_CONCEPT as C } from './publish-copy';
import { PublishConceptScreen } from './PublishConceptScreen';
import { PAGE_CHECK_MS, PublishedConceptScreen } from './PublishedConceptScreen';

/**
 * PT-08 FR-1 and FR-5 on the phone: a Tatva AI picture is published only with a title, the statement
 * and a name; the design's private name is never put forward; the page can be withdrawn; and the
 * collection behind the Ideas chip shows members' pictures with their label. TEST FIXTURES only.
 */
type Opts = { method?: string; body?: unknown; idempotencyKey?: string };
const mockRequest = jest.fn<Promise<unknown>, [string, Opts?]>();
jest.mock('@/lib/api', () => {
  const actual = jest.requireActual<typeof ApiModule>('@/lib/api');
  return { ...actual, api: { request: (path: string, o?: Opts) => mockRequest(path, o) } };
});
const { ApiError } = jest.requireActual<typeof ApiModule>('@/lib/api');
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<{ useEffect: (f: () => void, d: unknown[]) => void }>(
    'react',
  );
  return {
    router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true },
    useLocalSearchParams: () => ({}),
    useFocusEffect: (cb: () => void) => useEffect(cb, [cb]),
  };
});
jest.mock('expo-file-system', () => ({
  Paths: { cache: {} },
  File: class {
    exists = false;
    create() {}
    write() {}
    text() {
      return Promise.resolve('');
    }
    textSync() {
      return '';
    }
    delete() {}
  },
}));
jest.mock('@/lib/share', () => ({
  publicUrl: (path: string) => `https://web.test${path}`,
}));
jest.mock('../ai/PrivateImage', () => ({ PrivateImage: () => null }));
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(() => Promise.resolve(true)) }));
jest.mock('@/lib/auth', () => ({
  useAuth: () => ({
    state: {
      kind: 'signed_in',
      me: { name: 'Asha Kapoor', active_role: 'homeowner', status: 'active', suspension: null },
    } as { kind: string; me: Me },
    forget: () => Promise.resolve(),
  }),
}));
let mockOn: string[] = [];
const mockFlags = () =>
  Object.fromEntries(mockOn.map((k) => [k, { state: 'on', missing: [] as string[] }]));
jest.mock('@/lib/features', () => ({
  ...jest.requireActual<object>('@/lib/features'),
  useFeatures: () => mockFlags(),
  useFeatureSnapshot: () => mockFlags(),
  useFeaturesLoaded: () => true,
}));

const uuid = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const V = uuid(0xc1);
const P = uuid(0xc2);
const PUB = uuid(0xc3);
const T = '2026-12-27T06:00:00.000Z';
const publication = {
  id: PUB,
  kind: 'ai_concept',
  item_id: V,
  status: 'published',
  title: 'Warm living room',
  display_name: 'Asha K.',
  item_count: 1,
  statement_version: 'ai-concept-1',
  published_at: T,
  withdrawn_at: null,
  share_path: `/p/${PUB}`,
};
const versions = (ai = true) => ({
  project_id: P,
  project_title: 'Asha flat 402',
  current_version_id: V,
  items: [{ id: V, project_id: P, number: 2, made_with_ai: ai, file_id: uuid(1), created_at: T }],
});
const image = { url: 'https://img.test/a.jpg', width: 1200, height: 900 };
const concept = (n: number) => ({
  id: uuid(0x200 + n),
  title: `Concept ${n}`,
  display_name: 'Asha K.',
  label: 'Made with Tatva AI',
  published_at: T,
  image,
});
const design = (n: number) => ({
  id: uuid(0x300 + n),
  title: `Library ${n}`,
  source_name: 'Tatva',
  label: 'ai_concept',
  is_seed: false,
  image: { file_id: uuid(2), display: 'https://img.test/b.jpg', alt: '', width: 4, height: 3 },
});

let mine: unknown[] = [];
let answer: () => Promise<unknown> = () => Promise.resolve(publication);
beforeEach(() => {
  mine = [];
  answer = () => Promise.resolve(publication);
  mockOn = ['mvx_publish_v2', 'mvx_member_publish'];
  mockRequest.mockReset().mockImplementation((path, o) => {
    if (path === '/publications' && o?.method === 'POST') return answer();
    if (path.endsWith('/withdraw')) return Promise.resolve({ ...publication, status: 'withdrawn' });
    if (path === '/publications?kind=ai_concept') return Promise.resolve({ data: mine });
    if (path === `/rooms/projects/${P}/versions`) return Promise.resolve(versions());
    return Promise.reject(new Error(`unexpected ${path}`));
  });
});
const posts = () =>
  mockRequest.mock.calls.filter(([p, o]) => p === '/publications' && o?.method === 'POST');
async function open() {
  wrap(<PublishConceptScreen id={V} projectId={P} />);
  await flush();
}
async function fill(title = 'Warm living room') {
  fireEvent.changeText(screen.getByLabelText(C.title_label), title);
  fireEvent.press(screen.getByLabelText(new RegExp(C.statement_tick)));
  await flush();
}
const press = async (id: string) => {
  await act(async () => {
    fireEvent.press(screen.getByTestId(id));
    await Promise.resolve();
  });
  await flush();
};

describe('publish a Tatva AI picture', () => {
  it('needs a title and the statement, and never offers the private name of the design', async () => {
    await open();
    expect(screen.getByLabelText(C.title_label).props.value).toBe('');
    expect(screen.queryByText(/flat 402/)).toBeNull();
    expect(screen.getByTestId('publish-concept-label')).toHaveTextContent('Made with Tatva AI');
    expect(screen.getByText('Level 1: Visual idea only')).toBeTruthy();
    expect(screen.getByText(C.statement, { exact: false })).toBeTruthy();
    expect(isDisabled(screen.getByTestId('publish-submit'))).toBe(true);
    await fill();
    expect(isDisabled(screen.getByTestId('publish-submit'))).toBe(false);
    fireEvent.changeText(screen.getByLabelText(C.name_label), 'asha@example.com');
    expect(isDisabled(screen.getByTestId('publish-submit'))).toBe(true);
    expect(posts()).toHaveLength(0);
  });

  it('publishes once, then offers Share and Withdraw', async () => {
    await open();
    await fill();
    await press('publish-submit');
    expect(posts()).toHaveLength(1);
    expect(posts()[0]![1]!.body).toEqual({
      kind: 'ai_concept',
      version_id: V,
      title: 'Warm living room',
      statement_version: 'ai-concept-1',
      statement_accepted: true,
      display_name: 'Asha K.',
    });
    expect(screen.getByText(C.published_body())).toBeTruthy();
    expect(screen.getByTestId('publish-whatsapp')).toBeTruthy();
    await press('publish-withdraw');
    await act(async () => {
      fireEvent.press(screen.getAllByText(C.withdraw).at(-1)!);
      await Promise.resolve();
    });
    await flush();
    expect(mockRequest.mock.calls.some(([p]) => p === `/publications/${PUB}/withdraw`)).toBe(true);
    expect(screen.getByTestId('publish-submit')).toBeTruthy();
  });

  it('a lost connection keeps the words and the same key', async () => {
    answer = () => Promise.reject(new Error('lost'));
    await open();
    await fill();
    await press('publish-submit');
    expect(screen.getByText(C.failed)).toBeTruthy();
    expect(screen.getByLabelText(C.title_label).props.value).toBe('Warm living room');
    await press('publish-submit');
    const keys = posts().map(([, o]) => o!.idempotencyKey);
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBe(keys[1]);
  });

  it('says so while the picture is still being checked', async () => {
    answer = () => Promise.reject(new ApiError('AI_OUTPUT_UNDER_REVIEW', 409, 'r', {}));
    await open();
    await fill();
    await press('publish-submit');
    expect(screen.getByText(C.checking)).toBeTruthy();
  });

  it('opens on the page it already has', async () => {
    mine = [publication];
    await open();
    expect(screen.getByTestId('publish-live')).toBeTruthy();
  });

  it('sits in Save and share only while publishing is on, and waits for the check', () => {
    const none = { saved: true, onKeep: null, onProject: null, onShare: null, onDownload: null };
    expect(saveShareRows({ ...none, checking: false }).map((r) => r.id)).not.toContain('publish');
    const row = (checking: boolean) =>
      saveShareRows({ ...none, checking, onPublish: jest.fn() }).find((r) => r.id === 'publish');
    expect(row(false)?.disabled).toBe(false);
    expect(row(true)?.disabled).toBe(true);
  });
});

describe('what anyone sees', () => {
  beforeEach(() => {
    Object.defineProperty(AppState, 'currentState', { value: 'active', configurable: true });
  });

  it('shows the picture with its label, what it is not, and the chosen name', async () => {
    mockRequest.mockImplementation(() =>
      Promise.resolve({
        id: PUB,
        kind: 'ai_concept',
        title: 'Warm living room',
        display_name: 'Asha K.',
        published_at: T,
        items: [{ kind: 'picture', label: 'Made with Tatva AI', ...image }],
      }),
    );
    wrap(<PublishedConceptScreen id={PUB} />);
    await flush();
    expect(screen.getByLabelText('Warm living room. Made with Tatva AI')).toBeTruthy();
    expect(screen.getByTestId('published-concept-label')).toHaveTextContent('Made with Tatva AI');
    expect(screen.getByText('Level 1: Visual idea only')).toBeTruthy();
    expect(screen.getByText(C.statement)).toBeTruthy();
    expect(screen.getByText('Published by Asha K.')).toBeTruthy();
    // PT-10 FR-1: reported by the page's id, with nobody to block.
    fireEvent.press(screen.getByTestId('published-concept-report'));
    expect(screen.getByText('Report this page')).toBeTruthy();
    expect(screen.queryByText(/Also block/)).toBeNull();
    fireEvent.press(screen.getByText('Spam'));
    fireEvent.press(screen.getByText('Send report'));
    await flush();
    expect(mockRequest.mock.calls.find(([p]) => p === '/reports')?.[1]?.body).toMatchObject({
      target_type: 'publication',
      target_id: PUB,
      reason: 'spam',
    });
  });

  const page = {
    id: PUB,
    kind: 'ai_concept',
    title: 'Warm living room',
    display_name: 'Asha K.',
    published_at: T,
    items: [{ kind: 'picture', label: 'Made with Tatva AI', ...image }],
  };

  it('offers Report on every page but your own', async () => {
    let own: { id: string }[] = [{ id: PUB }];
    mockRequest.mockImplementation((path) =>
      Promise.resolve(path === '/publications?kind=ai_concept' ? { data: own } : page),
    );
    const mine = wrap(<PublishedConceptScreen id={PUB} />);
    await flush();
    expect(screen.getByTestId('published-concept')).toBeTruthy();
    expect(screen.queryByTestId('published-concept-report')).toBeNull();
    mine.unmount();
    own = [{ id: V }];
    wrap(<PublishedConceptScreen id={PUB} />);
    await flush();
    expect(screen.getByTestId('published-concept-report')).toBeTruthy();
  });

  it('closes an open page after its owner withdraws it, and keeps it when a check only fails', async () => {
    jest.useFakeTimers();
    try {
      let answer = () => Promise.resolve<unknown>(page);
      mockRequest.mockImplementation((path) =>
        path.endsWith('/public') ? answer() : Promise.resolve({ data: [] }),
      );
      wrap(<PublishedConceptScreen id={PUB} />);
      await act(() => jest.advanceTimersByTimeAsync(0));
      expect(screen.getByTestId('published-concept')).toBeTruthy();
      answer = () => Promise.reject(new Error('no network'));
      await act(() => jest.advanceTimersByTimeAsync(PAGE_CHECK_MS));
      expect(screen.getByTestId('published-concept')).toBeTruthy();
      answer = () => Promise.reject(new ApiError('NOT_FOUND', 404, 'r', {}));
      await act(() => jest.advanceTimersByTimeAsync(PAGE_CHECK_MS * 2));
      expect(screen.queryByTestId('published-concept')).toBeNull();
      expect(screen.getByText(C.page_gone)).toBeTruthy();
    } finally {
      jest.useRealTimers();
    }
  });

  it('says it is private or has expired once it is withdrawn', async () => {
    mockRequest.mockImplementation(() => Promise.reject(new ApiError('NOT_FOUND', 404, 'r', {})));
    wrap(<PublishedConceptScreen id={PUB} />);
    await flush();
    expect(screen.getByText(C.page_gone)).toBeTruthy();
  });

  it('puts members first in the collection, then the library, then the rest of theirs', async () => {
    mockRequest.mockImplementation((path) => {
      if (path.startsWith('/studio/tatva-ai')) {
        const second = path.includes('cursor=lib2');
        return Promise.resolve({
          data: [design(second ? 2 : 1)],
          next_cursor: second ? null : 'lib2',
        });
      }
      const second = path.includes('cursor=mem2');
      return Promise.resolve({
        data: [concept(second ? 2 : 1)],
        next_cursor: second ? null : 'mem2',
      });
    });
    const { result } = renderHook(() => useTatvaAiConcepts(true, null, true));
    await waitFor(() => expect(result.current.items).toHaveLength(2));
    act(() => result.current.more());
    await waitFor(() => expect(result.current.items).toHaveLength(3));
    act(() => result.current.more());
    await waitFor(() => expect(result.current.items).toHaveLength(4));
    expect(result.current.items.map((i) => i.id)).toEqual(
      [concept(1), design(1), design(2), concept(2)].map((x) => x.id),
    );
    expect(result.current.status).toBe('end');
  });

  it("asks for no one's pictures while publishing is off, and keeps the library if theirs fail", async () => {
    mockRequest.mockImplementation((path) =>
      path.startsWith('/studio/tatva-ai')
        ? Promise.resolve({ data: [design(1)], next_cursor: null })
        : Promise.reject(new Error('off')),
    );
    const off = renderHook(() => useTatvaAiConcepts(true, null, false));
    await waitFor(() => expect(off.result.current.items).toHaveLength(1));
    expect(mockRequest.mock.calls.some(([p]) => p.startsWith('/publications'))).toBe(false);
    const on = renderHook(() => useTatvaAiConcepts(true, null, true));
    await waitFor(() => expect(on.result.current.items).toHaveLength(1));
  });
});

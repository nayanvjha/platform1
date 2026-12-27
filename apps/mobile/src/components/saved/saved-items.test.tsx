import { act, fireEvent, screen } from '@testing-library/react-native';
import type { Me } from '@tatva/contracts';
import { router } from 'expo-router';
import type * as ApiModule from '@/lib/api';
import { resetAppFlags } from '@/lib/boards';
import { ProjectsTabScreen } from '../projects/ProjectsTabScreen';
import { flush, wrap } from '../project-record/testing';

/** UX-06 FR-1: Saved's Ideas and Products, and an empty Saved. TEST FIXTURES only. */
type Opts = { method?: string; body?: unknown };
const mockRequest = jest.fn<Promise<unknown>, [string, Opts?]>();
jest.mock('@/lib/api', () => {
  const actual = jest.requireActual<typeof ApiModule>('@/lib/api');
  return { ...actual, api: { request: (path: string, o?: Opts) => mockRequest(path, o) } };
});
let mockParams: { segment?: string } = {};
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<{ useEffect: (f: () => void, d: unknown[]) => void }>(
    'react',
  );
  return {
    Redirect: () => null,
    router: { push: jest.fn(), navigate: jest.fn(), setParams: jest.fn() },
    usePathname: () => '/projects',
    useLocalSearchParams: () => mockParams,
    useFocusEffect: (cb: () => void) => useEffect(cb, [cb]),
  };
});
const mockFiles = new Map<string, string>();
jest.mock('expo-file-system', () => ({
  Paths: { cache: {} },
  File: class {
    name: string;
    constructor(_dir: object, name: string) {
      this.name = name;
    }
    get exists() {
      return mockFiles.has(this.name);
    }
    create() {}
    write(text: string) {
      mockFiles.set(this.name, text);
    }
    delete() {
      mockFiles.delete(this.name);
    }
    text() {
      return Promise.resolve(mockFiles.get(this.name) ?? '');
    }
  },
}));
let mockOn: string[] = [];
jest.mock('@/lib/features', () => {
  const read = () => Object.fromEntries(mockOn.map((id) => [id, { state: 'on', missing: [] }]));
  return {
    ...jest.requireActual<object>('@/lib/features'),
    useFeatures: read,
    useFeatureSnapshot: read,
  };
});
const mockAuth = {
  state: {
    kind: 'signed_in',
    me: { active_role: 'homeowner', status: 'active', suspension: null } as Me,
  },
};
jest.mock('@/lib/auth', () => ({ useAuth: () => mockAuth }));

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const T = '2026-12-22T10:00:00.000Z';
const snapshot = (title: string) => ({
  title,
  professional_name: 'Kavya Rao',
  placeholder_hash: null,
  w: 800,
  h: 600,
});
const base = (n: number, title: string) => ({
  id: uuid(n),
  state: 'ok',
  idea: null,
  design: null,
  product: null,
  snapshot: snapshot(title),
  board: { id: uuid(90), name: 'Our bedroom' },
  board_count: 1,
  saved_at: T,
});
const idea = (n: number, title: string, over: object = {}) => ({
  ...base(n, title),
  kind: 'idea',
  idea: {
    portfolio_image_id: uuid(100 + n),
    project_id: uuid(300),
    professional: { id: uuid(400), slug: 'kavya-rao', display_name: 'Kavya Rao' },
    image: {
      file_id: uuid(500 + n),
      url: 'https://img.test/1',
      width: 800,
      height: 600,
      alt: title,
    },
  },
  ...over,
});
const gone = (n: number, title: string, kind: string) => ({
  ...base(n, title),
  kind,
  state: 'unavailable',
});

let pages: Record<string, () => unknown> = {};
beforeEach(() => {
  resetAppFlags();
  mockFiles.clear();
  mockParams = {};
  mockOn = ['collections', 'inspiration_feed', 'catalogue', 'project_spine'];
  pages = {};
  jest.mocked(router.push).mockClear();
  jest.mocked(router.navigate).mockClear();
  mockRequest.mockReset().mockImplementation((path) =>
    Promise.resolve().then(() => {
      const hit = pages[path];
      if (hit) return hit();
      if (path.startsWith('/boards?') || path === '/boards') return { data: [], next_cursor: null };
      throw new Error(`unexpected ${path}`);
    }),
  );
});
// eslint-disable-next-line @typescript-eslint/no-require-imports
const netinfo = () => require('@react-native-community/netinfo') as { __emit: (s: object) => void };
const net = (up: boolean) =>
  act(() => netinfo().__emit({ isConnected: up, isInternetReachable: up }));
const open = async (segment: string) => {
  mockParams = { segment };
  const view = wrap(<ProjectsTabScreen />);
  net(true);
  await flush();
  return view;
};
const press = async (name: string | RegExp) => {
  fireEvent.press(screen.getByLabelText(name));
  await flush();
};

describe('Saved: Ideas', () => {
  it('shows what is on the boards, says which board, and opens the idea', async () => {
    pages['/boards/saved?kind=idea'] = () => ({
      data: [idea(1, 'Warm bedroom', { board_count: 3 }), gone(2, 'Old kitchen', 'idea')],
      next_cursor: null,
    });
    await open('ideas');
    expect(screen.getByText('2 saved, across your boards')).toBeTruthy();
    await press(/^Warm bedroom, Kavya R\., On Our bedroom and 2 more boards/);
    expect(router.push).toHaveBeenLastCalledWith(`/ideas/${uuid(101)}`);
    // No longer published: its words stay and it opens the board that holds it.
    await press('Old kitchen, No longer on Tatva, On Our bedroom');
    expect(router.push).toHaveBeenLastCalledWith(`/boards/${uuid(90)}`);
  });

  it('carries on where the first page stopped', async () => {
    pages['/boards/saved?kind=idea'] = () => ({ data: [idea(1, 'One')], next_cursor: 'next' });
    pages['/boards/saved?kind=idea&cursor=next'] = () => ({
      data: [idea(2, 'Two')],
      next_cursor: null,
    });
    await open('ideas');
    expect(screen.getByText('1+ saved, across your boards')).toBeTruthy();
    await press('Show more');
    expect(screen.getByText('2 saved, across your boards')).toBeTruthy();
    expect(screen.queryByLabelText('Show more')).toBeNull();
  });

  it('with no answer shows the last copy, or says so with a way to try again', async () => {
    pages['/boards/saved?kind=idea'] = () => ({ data: [idea(1, 'One')], next_cursor: 'next' });
    (await open('ideas')).unmount();
    delete pages['/boards/saved?kind=idea'];
    (await open('ideas')).unmount();
    await open('ideas');
    expect(screen.getByText('Saved copy')).toBeTruthy();
    expect(screen.getByLabelText(/^One, /)).toBeTruthy();
    screen.unmount();
    mockFiles.clear();
    await open('ideas');
    expect(screen.getByText('We could not load your saves')).toBeTruthy();
    pages['/boards/saved?kind=idea'] = () => ({ data: [idea(1, 'One')], next_cursor: null });
    await press('Try again');
    expect(screen.getByLabelText(/^One, /)).toBeTruthy();
  });
});

describe('Saved: Products', () => {
  it('reads the products and is absent while the catalogue is off', async () => {
    pages['/boards/saved?kind=product'] = () => ({
      data: [gone(3, 'Walnut bed', 'product')],
      next_cursor: null,
    });
    await open('products');
    expect(
      screen.getByLabelText(
        'Walnut bed, This product is no longer listed on Tatva., On Our bedroom',
      ),
    ).toBeTruthy();
    screen.unmount();
    mockOn = mockOn.filter((f) => f !== 'catalogue');
    await open('boards');
    expect(screen.queryByText('Products')).toBeNull();
    expect(screen.getByText('Ideas')).toBeTruthy();
  });
});

describe('an empty Saved', () => {
  it('says so, with the three ways to begin', async () => {
    mockOn = [...mockOn, 'ai_workspace', 'mvx_ai_designer_entry'];
    await open('boards');
    expect(screen.getByText('You have not saved anything yet')).toBeTruthy();
    await press('Find ideas');
    expect(router.navigate).toHaveBeenLastCalledWith('/canvas');
    await press('Describe a room');
    expect(router.push).toHaveBeenLastCalledWith('/ai/designer');
    await press('Find professionals');
    expect(router.navigate).toHaveBeenCalledTimes(2);
    expect(screen.getByLabelText('Create a board')).toBeTruthy();
  });

  it('leaves "Describe a room" out while Tatva AI cannot open there', async () => {
    pages['/boards/saved?kind=idea'] = () => ({ data: [], next_cursor: null });
    await open('ideas');
    expect(screen.getByText('You have not saved any ideas yet')).toBeTruthy();
    expect(screen.queryByLabelText('Describe a room')).toBeNull();
  });
});

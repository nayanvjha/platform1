import { act, fireEvent, screen } from '@testing-library/react-native';
import type { BoardProductItem, CatalogueCard, CatalogueItemPage, Me } from '@tatva/contracts';
import { router } from 'expo-router';
import BoardQuotesRoute from '@/app/boards/[id]/quotes';
import { flushEvents } from '@/lib/analytics';
import type * as ApiModule from '@/lib/api';
import { resetAppFlags } from '@/lib/boards';
import { JOURNEY_PATHS } from '@/lib/journey-links';
import { isReturnPath, signInFlow } from '@/lib/sign-in-flow';
import { flush, isDisabled, wrap } from '../project-record/testing';
import { BoardDetailScreen } from './BoardDetailScreen';
import { liveProducts } from './BoardJourney';
import { askedByProduct } from './BoardQuotesScreen';

/** SMC-26 part B: from a board to a project, a comparison and its suppliers. TEST FIXTURES only. */
type Opts = { method?: string; body?: unknown };
const mockRequest = jest.fn<Promise<unknown>, [string, Opts?]>();
jest.mock('@/lib/api', () => {
  const actual = jest.requireActual<typeof ApiModule>('@/lib/api');
  return { ...actual, api: { request: (path: string, o?: Opts) => mockRequest(path, o) } };
});
const { ApiError } = jest.requireActual<typeof ApiModule>('@/lib/api');
let mockParams: { id?: string; do?: string } = {};
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<{ useEffect: (f: () => void, d: unknown[]) => void }>(
    'react',
  );
  return {
    router: {
      push: jest.fn(),
      replace: jest.fn(),
      back: jest.fn(),
      setParams: jest.fn(),
      canGoBack: () => true,
    },
    useLocalSearchParams: () => mockParams,
    useFocusEffect: (cb: () => void) => useEffect(cb, [cb]),
  };
});
const mockFiles = new Map<string, string>();
jest.mock('expo-file-system', () => ({
  Paths: { cache: {} },
  File: class {
    name: string;
    constructor(_d: unknown, name: string) {
      this.name = name;
    }
    get exists() {
      return mockFiles.has(this.name);
    }
    create() {
      mockFiles.set(this.name, '');
    }
    write(t: string) {
      mockFiles.set(this.name, t);
    }
    text() {
      return Promise.resolve(mockFiles.get(this.name) ?? '');
    }
    textSync() {
      return mockFiles.get(this.name) ?? '';
    }
    delete() {
      mockFiles.delete(this.name);
    }
  },
}));
const mockAuth = { state: { kind: 'signed_in', me: {} as Me } as { kind: string; me?: Me } };
jest.mock('@/lib/auth', () => ({
  useAuth: () => ({ ...mockAuth, forget: () => Promise.resolve() }),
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
const B = uuid(0xb1);
const P = uuid(0xa1);
const T = '2026-12-10T06:00:00.000Z';
const card = (n: number): CatalogueCard => ({
  id: uuid(n),
  name: `TEST Lamp ${n}`,
  brand: 'TEST Acme Living',
  brand_slug: 'test-acme',
  category: 'bed',
  styles: [],
  materials: [],
  colours: [],
  cover: null,
  data_state: 'verified',
  size: {
    min_width_mm: 300,
    max_width_mm: 300,
    min_depth_mm: 300,
    max_depth_mm: 300,
    min_height_mm: 500,
    max_height_mm: 500,
  },
  size_count: 1,
});
const saved = (n: number, listed = true): BoardProductItem => ({
  id: uuid(0x900 + n),
  board_id: B,
  kind: 'product',
  state: listed ? 'ok' : 'unavailable',
  sort_order: n,
  product_id: uuid(n),
  product: listed ? card(n) : null,
  snapshot: {
    title: `TEST Lamp ${n}`,
    professional_name: null,
    placeholder_hash: null,
    w: null,
    h: null,
  },
  created_at: T,
});
const page = (n: number, takes = true) =>
  ({
    card: card(n),
    supplier: { name: `TEST Supplier ${n}`, takes_enquiries: takes },
  }) as unknown as CatalogueItemPage;
const enquiry = (id: number, product: number) => ({
  id: uuid(id),
  status: 'open',
  product_id: uuid(product),
  product_name: `TEST Lamp ${product}`,
  other_party: 'TEST Supplier',
  last_message_at: T,
  unread: false,
  created_at: T,
});
const project = { id: P, name: 'Our flat', role: 'owner', invite_id: null };

type Handler = (o?: Opts) => unknown;
let routes: Record<string, Handler> = {};
let products: BoardProductItem[] = [];
const ALL = [
  'boards',
  'collections',
  'project_spine',
  'plan_generation',
  'catalogue',
  'smc_journey',
];
beforeEach(() => {
  mockFiles.clear();
  resetAppFlags();
  signInFlow.reset();
  mockParams = {};
  mockOn = ALL;
  mockAuth.state = {
    kind: 'signed_in',
    me: { active_role: 'homeowner', status: 'active', suspension: null } as Me,
  };
  products = [saved(1), saved(2)];
  for (const f of [router.push, router.replace, router.setParams]) jest.mocked(f).mockClear();
  routes = {
    [`GET /boards/${B}`]: () => ({
      id: B,
      name: 'Living room',
      room_type: 'living',
      cover: null,
      cover_kind: 'empty',
      cover_swatches: [],
      thumbs: [],
      item_count: 2,
      tag: null,
      last_edited_at: T,
      items: [],
      palette: [],
      shares: { conversation_count: 0, link_active: false },
    }),
    [`GET /boards/${B}/products`]: () => ({ board_id: B, product_items: products }),
    'GET /me/supplier-enquiries': () => ({ data: [] }),
    'GET /me/projects': () => ({ data: [] }),
  };
  mockRequest.mockReset().mockImplementation((path, o) => {
    const key = `${o?.method ?? 'GET'} ${path}`;
    const hit = Object.keys(routes).find((k) => key === k || key.startsWith(`${k}?`));
    if (!hit) return Promise.reject(new Error(`unexpected ${key}`));
    return Promise.resolve().then(() => routes[hit]!(o));
  });
});
const calls = (method: string, path: string) =>
  mockRequest.mock.calls.filter(([p, o]) => p.startsWith(path) && (o?.method ?? 'GET') === method);
// eslint-disable-next-line @typescript-eslint/no-require-imports
const netinfo = () => require('@react-native-community/netinfo') as { __emit: (s: object) => void };
const board = async () => {
  wrap(<BoardDetailScreen id={B} />);
  act(() => netinfo().__emit({ isConnected: true, isInternetReachable: true }));
  await flush();
};
const menu = async () => {
  fireEvent.press(screen.getByLabelText('More actions'));
  await flush();
};
const went = () => jest.mocked(router.push).mock.calls.map(([to]) => to);

describe('Use in project', () => {
  it('with no home project, starts one with the board in it and opens it', async () => {
    routes['POST /home-projects'] = () => project;
    routes[`POST /home-projects/${P}/assets`] = () => ({});
    await board();
    await menu();
    fireEvent.press(screen.getByText('Use in project'));
    await flush();
    expect(screen.getByText(/You have no home project yet/)).toBeTruthy();
    fireEvent.press(screen.getByText('Start project'));
    await flush();
    fireEvent.changeText(screen.getByTestId('new-project-name'), 'Our flat');
    fireEvent.press(screen.getByTestId('new-project-create'));
    await flush();
    expect(calls('POST', `/home-projects/${P}/assets`)[0]![1]!.body).toEqual({
      kind: 'board',
      board_id: B,
    });
    expect(went()).toEqual([`/home-projects/${P}`]);
  });

  it('a project made without the board says so, and is not made twice', async () => {
    let made = false;
    routes['POST /home-projects'] = () => {
      made = true;
      return project;
    };
    routes['GET /me/projects'] = () => ({ data: made ? [project] : [] });
    routes[`GET /home-projects/${P}/assets`] = () => ({
      data: [],
      next_cursor: null,
      counts: {},
      viewer_role: 'owner',
    });
    routes[`POST /home-projects/${P}/assets`] = () => {
      throw new Error('down');
    };
    await board();
    await menu();
    fireEvent.press(screen.getByText('Use in project'));
    await flush();
    fireEvent.press(screen.getByText('Start project'));
    await flush();
    fireEvent.changeText(screen.getByTestId('new-project-name'), 'Our flat');
    fireEvent.press(screen.getByTestId('new-project-create'));
    await flush();
    expect(
      screen.getByText(
        'Our flat is ready, but this board was not added. Tap the project to add it.',
      ),
    ).toBeTruthy();
    expect(screen.getByTestId(`board-project-${P}`)).toBeTruthy();
    expect(screen.queryByText('Start project')).toBeNull();
    expect(went()).toEqual([]);
  });

  it('offers no "Start project" where projects cannot be made', async () => {
    mockOn = ALL.filter((k) => k !== 'plan_generation');
    await board();
    await menu();
    fireEvent.press(screen.getByText('Use in project'));
    await flush();
    expect(screen.queryByText('Start project')).toBeNull();
    expect(screen.getByText('You have no project you can add to yet.')).toBeTruthy();
  });
});

describe('Save to a project on the board itself (INT-01 AC-6)', () => {
  const other = { id: uuid(0xa2), name: 'Parents home', role: 'viewer', invite_id: null };
  const link = (projectId: string) => ({ id: uuid(0xc1), project_id: projectId, ref_id: B });
  beforeEach(() => {
    mockOn = [...ALL, 'mvx_project_context'];
    routes['GET /me/projects'] = () => ({ data: [other, project] });
    routes['GET /me/library'] = () => ({ data: [], next_cursor: null });
  });

  it('one tap puts the board in the project the member may edit, and says so', async () => {
    routes[`POST /home-projects/${P}/assets`] = () => ({});
    await board();
    fireEvent.press(screen.getByRole('button', { name: 'Save to Our flat' }));
    await flush();
    expect(calls('POST', `/home-projects/${P}/assets`).map(([, o]) => o!.body)).toEqual([
      { kind: 'board', board_id: B },
    ]);
    expect(screen.getByText('Saved in Our flat')).toBeTruthy();
    expect(screen.queryByTestId('board-save-to-project')).toBeNull();
  });

  it('a save that fails says so and can be pressed again, with the same key', async () => {
    let down = true;
    routes[`POST /home-projects/${P}/assets`] = () => {
      if (down) throw new Error('down');
      return {};
    };
    await board();
    fireEvent.press(screen.getByTestId('board-save-to-project'));
    await flush();
    expect(screen.getByText('That did not work. Try again.')).toBeTruthy();
    down = false;
    fireEvent.press(screen.getByTestId('board-save-to-project'));
    await flush();
    expect(screen.getByText('Saved in Our flat')).toBeTruthy();
    const keys = calls('POST', `/home-projects/${P}/assets`).map(
      ([, o]) => (o as { idempotencyKey?: string }).idempotencyKey,
    );
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBe(keys[1]);
  });

  it('a board already in a project names it, and offers no second save', async () => {
    routes['GET /me/library'] = () => ({ data: [link(P)], next_cursor: null });
    await board();
    expect(screen.getByText('Saved in Our flat')).toBeTruthy();
    expect(screen.queryByTestId('board-save-to-project')).toBeNull();
  });

  it('with no project to save into, or the switch off, nothing is drawn', async () => {
    routes['GET /me/projects'] = () => ({ data: [other] });
    await board();
    expect(screen.queryByTestId('board-save-to-project')).toBeNull();
    screen.unmount();
    mockOn = ALL;
    routes['GET /me/projects'] = () => ({ data: [project] });
    await board();
    expect(screen.queryByTestId('board-save-to-project')).toBeNull();
  });
});

describe('Compare materials', () => {
  it('opens the compare screen with the board’s listed products', async () => {
    products = [saved(1), saved(2), saved(3, false)];
    await board();
    fireEvent.press(screen.getByTestId('board-compare'));
    expect(went()).toEqual([`/products/compare?ids=${uuid(1)},${uuid(2)}`]);
  });

  it('with more than three, the member picks, and a fourth cannot be picked', async () => {
    products = [1, 2, 3, 4].map((n) => saved(n));
    await board();
    fireEvent.press(screen.getByTestId('board-compare'));
    expect(went()).toEqual([]);
    expect(isDisabled(screen.getByTestId('board-compare-go'))).toBe(true);
    const box = (n: number) => screen.getByRole('checkbox', { name: `TEST Lamp ${n}` });
    for (const n of [4, 1, 2]) fireEvent.press(box(n));
    expect(isDisabled(box(3))).toBe(true);
    fireEvent.press(screen.getByTestId('board-compare-go'));
    expect(went()).toEqual([`/products/compare?ids=${uuid(4)},${uuid(1)},${uuid(2)}`]);
  });

  it('is not offered for one listed product; a board with none offers neither row', async () => {
    products = [saved(1), saved(2, false)];
    await board();
    expect(screen.queryByTestId('board-compare')).toBeNull();
    expect(screen.getByTestId('board-quotes')).toBeTruthy();
    screen.unmount();
    products = [saved(2, false)];
    await board();
    expect(screen.queryByTestId('board-quotes')).toBeNull();
  });

  it('a product saved twice counts once', () => {
    expect(liveProducts([saved(1), { ...saved(1), id: uuid(77) }])).toHaveLength(1);
  });
});

describe('Request supplier quotes', () => {
  const quotes = async () => {
    mockParams = { id: B };
    wrap(<BoardQuotesRoute />);
    await flush();
  };

  it('asks one supplier at a time, with the words shown and the box never ticked', async () => {
    let sent: { body?: string; consent?: boolean } | undefined;
    routes[`GET /catalogue/items/${uuid(1)}`] = () => page(1);
    routes['GET /me/supplier-enquiries'] = () => ({ data: sent ? [enquiry(0x50, 1)] : [] });
    routes[`POST /catalogue/items/${uuid(1)}/enquiries`] = (o) => {
      sent = o!.body as typeof sent;
      return { enquiry: enquiry(0x50, 1), messages: [], can_reply: true };
    };
    await board();
    fireEvent.press(screen.getByTestId('board-quotes'));
    expect(went()).toEqual([`/boards/${B}/quotes`]);
    screen.unmount();
    await quotes();
    // Nothing about a supplier is read until a row is pressed.
    expect(calls('GET', '/catalogue/items/')).toHaveLength(0);
    fireEvent.press(screen.getByTestId(`quote-${uuid(1)}`));
    await flush();
    expect(screen.getByDisplayValue('Please send me a quote for TEST Lamp 1.')).toBeTruthy();
    fireEvent.press(screen.getByTestId('ask-send'));
    await flush();
    expect(sent).toBeUndefined();
    fireEvent.press(screen.getByRole('checkbox'));
    fireEvent.press(screen.getByTestId('ask-send'));
    await flush();
    expect(sent).toMatchObject({ body: 'Please send me a quote for TEST Lamp 1.', consent: true });
    expect(calls('POST', '/catalogue/items/')).toHaveLength(1);
    // The row now opens that question instead of asking twice.
    expect(screen.getByText('You have asked about this. See your question')).toBeTruthy();
    jest.mocked(router.push).mockClear();
    fireEvent.press(screen.getByTestId(`quote-${uuid(1)}`));
    expect(went()).toEqual([`/products/enquiries/${uuid(0x50)}`]);
  });

  it('says why a row cannot be asked about: no questions, gone, or a failed read', async () => {
    products = [1, 2, 3].map((n) => saved(n));
    routes[`GET /catalogue/items/${uuid(1)}`] = () => page(1, false);
    routes[`GET /catalogue/items/${uuid(2)}`] = () => {
      throw new ApiError('NOT_FOUND', 404, 'r');
    };
    await quotes();
    for (const n of [1, 2, 3]) {
      fireEvent.press(screen.getByTestId(`quote-${uuid(n)}`));
      await flush();
    }
    expect(screen.getByText('This supplier cannot take questions on Tatva yet.')).toBeTruthy();
    expect(screen.getByText('No longer listed on Tatva')).toBeTruthy();
    expect(screen.getByText('That didn’t open. Try again.')).toBeTruthy();
    routes[`GET /catalogue/items/${uuid(3)}`] = () => page(3);
    fireEvent.press(screen.getByTestId(`quote-${uuid(3)}`));
    await flush();
    expect(screen.getByText('Ask TEST Supplier 3')).toBeTruthy();
  });

  it('the hourly limit partway leaves what was asked, and says so in the sheet', async () => {
    routes['GET /me/supplier-enquiries'] = () => ({ data: [enquiry(0x50, 1)] });
    routes[`GET /catalogue/items/${uuid(2)}`] = () => page(2);
    routes[`POST /catalogue/items/${uuid(2)}/enquiries`] = () => {
      throw new ApiError('RATE_LIMITED', 429, 'r');
    };
    await quotes();
    fireEvent.press(screen.getByTestId(`quote-${uuid(2)}`));
    await flush();
    fireEvent.press(screen.getByRole('checkbox'));
    fireEvent.press(screen.getByTestId('ask-send'));
    await flush();
    expect(screen.getByText(/You have asked a lot of questions in the last hour/)).toBeTruthy();
    expect(screen.getByText('You have asked about this. See your question')).toBeTruthy();
  });

  it('shows no price anywhere and has empty and failed states', async () => {
    await quotes();
    expect(screen.queryByText(/₹|Rs|lakh/)).toBeNull();
    screen.unmount();
    products = [];
    await quotes();
    expect(screen.getByText('No products on this board yet')).toBeTruthy();
    screen.unmount();
    delete routes[`GET /boards/${B}/products`];
    await quotes();
    expect(screen.getByText('We couldn’t load this board’s products')).toBeTruthy();
  });

  it('the newest question about a product is the one opened', () => {
    const list = [enquiry(0x52, 1), enquiry(0x50, 1)] as never;
    expect(askedByProduct(list).get(uuid(1))).toBe(uuid(0x52));
  });
});

describe('links', () => {
  it('?do=project opens the project sheet once, and writes nothing', async () => {
    mockParams = { id: B, do: 'project' };
    routes['GET /me/projects'] = () => ({ data: [] });
    await board();
    expect(screen.getByText(/You have no home project yet/)).toBeTruthy();
    expect(jest.mocked(router.setParams)).toHaveBeenCalledWith({ do: undefined });
    // The app's own usage events leave on a timer, so on a slow machine they can leave here.
    await act(() => flushEvents());
    const writes = mockRequest.mock.calls.filter(([, o]) => (o?.method ?? 'GET') !== 'GET');
    expect(writes.map(([path]) => path).filter((path) => path !== '/events')).toEqual([]);
  });

  it('?do=compare opens the comparison, or says what is missing', async () => {
    mockParams = { id: B, do: 'compare' };
    await board();
    expect(went()).toEqual([`/products/compare?ids=${uuid(1)},${uuid(2)}`]);
    screen.unmount();
    jest.mocked(router.push).mockClear();
    products = [saved(1)];
    await board();
    expect(went()).toEqual([]);
    expect(
      screen.getByText('Save two or more products to this board to compare them.'),
    ).toBeTruthy();
  });

  it('?do=compare waits for the board’s products before it says anything', async () => {
    mockParams = { id: B, do: 'compare' };
    let arrive!: (v: unknown) => void;
    routes[`GET /boards/${B}/products`] = () => new Promise((r) => (arrive = r));
    await board();
    expect(jest.mocked(router.setParams)).not.toHaveBeenCalled();
    expect(
      screen.queryByText('Save two or more products to this board to compare them.'),
    ).toBeNull();
    arrive({ board_id: B, product_items: products });
    await flush();
    expect(went()).toEqual([`/products/compare?ids=${uuid(1)},${uuid(2)}`]);
  });

  it.each([
    ['project', JOURNEY_PATHS.boardToProject(B)],
    ['compare', JOURNEY_PATHS.compareBoard(B)],
  ])('a guest on ?do=%s signs in and comes back to the same link', async (action, path) => {
    mockAuth.state = { kind: 'signed_out' };
    mockParams = { id: B, do: action };
    await board();
    expect(jest.mocked(router.replace)).toHaveBeenCalledWith('/sign-in');
    expect(signInFlow.takeReturn()).toBe(path);
    expect(screen.queryByText(/You have no home project yet/)).toBeNull();
  });

  it('a guest on the quotes page signs in and comes back', async () => {
    mockAuth.state = { kind: 'signed_out' };
    mockParams = { id: B };
    wrap(<BoardQuotesRoute />);
    await flush();
    expect(signInFlow.takeReturn()).toBe(JOURNEY_PATHS.boardQuotes(B));
  });

  it('only the known links may be returned to', () => {
    for (const f of Object.values(JOURNEY_PATHS)) expect(isReturnPath(f(B))).toBe(true);
    expect(isReturnPath(`/boards/${B}?do=delete`)).toBe(false);
    expect(isReturnPath(`/boards/${B}?do=project&x=1`)).toBe(false);
    expect(isReturnPath(`/canvases/${B}?do=project`)).toBe(false);
  });
});

describe('with the switch off', () => {
  beforeEach(() => {
    mockOn = ALL.filter((k) => k !== 'smc_journey');
  });
  it('the board is as it was and a link only opens the board', async () => {
    mockParams = { id: B, do: 'project' };
    await board();
    expect(jest.mocked(router.setParams)).not.toHaveBeenCalled();
    expect(calls('GET', '/me/projects')).toEqual([]);
    expect(screen.queryByTestId('board-compare')).toBeNull();
    expect(screen.queryByTestId('board-quotes')).toBeNull();
    await menu();
    expect(screen.queryByText('Use in project')).toBeNull();
    // UX-06 AC-7: the older row (MVP-T15) is not the conversion. It attaches this one board to a
    // project the member already has, through the project's own assets, and offers no new one.
    routes['GET /me/projects'] = () => ({ data: [project] });
    routes[`GET /home-projects/${P}/assets`] = () => ({ data: [], next_cursor: null });
    routes[`POST /home-projects/${P}/assets`] = () => ({});
    await act(async () => {
      fireEvent.press(screen.getByText('Add to a home project'));
      await Promise.resolve();
    });
    await flush();
    await act(async () => {
      fireEvent.press(screen.getByTestId(`board-project-${P}`));
      await Promise.resolve();
    });
    await flush();
    const posts = mockRequest.mock.calls.filter(([, o]) => o?.method === 'POST').map(([p]) => p);
    expect(posts.filter((p) => p !== '/events')).toEqual([`/home-projects/${P}/assets`]);
    expect(screen.queryByTestId('board-start-project')).toBeNull();
  });
  it('the quotes page is not available', async () => {
    mockParams = { id: B };
    wrap(<BoardQuotesRoute />);
    await flush();
    expect(screen.getByText("This part of Tatva isn't available yet.")).toBeTruthy();
    mockOn = ['smc_journey'];
    screen.unmount();
    wrap(<BoardQuotesRoute />);
    await flush();
    expect(screen.getByText("This part of Tatva isn't available yet.")).toBeTruthy();
  });
});

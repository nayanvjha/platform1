import { act, fireEvent, screen, within } from '@testing-library/react-native';
import type { Me } from '@tatva/contracts';
import { router } from 'expo-router';
import type * as ApiModule from '@/lib/api';
import { resetAppFlags } from '@/lib/boards';
import { livePublicationFor, publishProblemOf, whatsAppUrl } from '@/lib/publications';
import { BoardDetailScreen } from '../boards/BoardDetailScreen';
import { flush, isDisabled, wrap } from '../project-record/testing';
import { PUBLISH } from './publish-copy';
import { PublishBoardScreen } from './PublishBoardScreen';

/**
 * PT-08 SCR-17 on the phone: Publish sits in the board menu only while both switches are on,
 * nothing is ticked by default, the button stays off until 3 items, the statement and a name, the
 * request carries one idempotency key per attempt, a refusal is shown on its item, and a published
 * board offers WhatsApp, Copy link and Withdraw. TEST FIXTURES only.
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
const B = uuid(0xb1);
const PUB = uuid(0xa8);
const T = '2026-12-19T06:00:00.000Z';
const snap = { title: null, professional_name: null, placeholder_hash: null, w: null, h: null };
const item = (n: number, kind: string, extra: object = {}) => ({
  id: uuid(0x100 + n),
  board_id: B,
  kind,
  state: 'ok',
  sort_order: n,
  idea: null,
  note_text: null,
  swatch: null,
  snapshot: snap,
  created_at: T,
  is_sample: false,
  ...extra,
});
const ITEMS = [
  item(1, 'note', { note_text: 'TEST keep the window wall clear' }),
  item(2, 'colour_swatch', { swatch: { hex: '#d9cbb0', name: 'Warm sand' } }),
  item(3, 'note', { note_text: 'TEST low seating' }),
  item(4, 'note', { note_text: 'TEST brass handles' }),
  item(5, 'own_photo'),
];
const boardBody = () => ({
  id: B,
  name: 'Living room',
  room_type: 'living',
  cover: null,
  cover_kind: 'empty',
  cover_swatches: [],
  thumbs: [],
  item_count: ITEMS.length,
  tag: null,
  last_edited_at: T,
  items: ITEMS,
  palette: [],
  shares: { conversation_count: 0, link_active: false },
});
const publication = (status = 'published') => ({
  id: PUB,
  kind: 'board',
  item_id: B,
  status,
  title: 'Living room',
  display_name: 'Asha K.',
  item_count: 3,
  statement_version: 'member-board-1',
  published_at: T,
  withdrawn_at: null,
  share_path: `/p/${PUB}`,
});
let routes: Record<string, (o?: Opts) => unknown>;
beforeEach(() => {
  resetAppFlags();
  mockOn = ['mvx_publish_v2', 'mvx_member_publish'];
  jest.mocked(router.push).mockClear();
  routes = {
    [`GET /boards/${B}`]: () => boardBody(),
    [`GET /boards/${B}/products`]: () => ({ board_id: B, product_items: [] }),
    'GET /publications': () => ({ data: [] }),
  };
  mockRequest.mockReset().mockImplementation((path, o) => {
    const key = `${o?.method ?? 'GET'} ${path}`;
    const hit = Object.keys(routes).find((k) => key === k || key.startsWith(`${k}?`));
    if (!hit) return Promise.reject(new Error(`unexpected ${key}`));
    return Promise.resolve().then(() => routes[hit]!(o));
  });
});
// eslint-disable-next-line @typescript-eslint/no-require-imports
const netinfo = () => require('@react-native-community/netinfo') as { __emit: (s: object) => void };
const open = async () => {
  wrap(<PublishBoardScreen id={B} />);
  act(() => netinfo().__emit({ isConnected: true, isInternetReachable: true }));
  await flush();
};
const posts = () =>
  mockRequest.mock.calls.filter(([p, o]) => p === '/publications' && o?.method === 'POST');
const submit = () => screen.getByTestId('publish-submit');

describe('PT-08 publish a board on the phone', () => {
  it('Publish is in the board menu only while both switches are on', async () => {
    for (const on of [[], ['mvx_publish_v2'], ['mvx_publish_v2', 'mvx_member_publish']]) {
      mockOn = on;
      const r = wrap(<BoardDetailScreen id={B} />);
      act(() => netinfo().__emit({ isConnected: true, isInternetReachable: true }));
      await flush();
      fireEvent.press(screen.getByLabelText('More actions'));
      await flush();
      expect(screen.queryByText(PUBLISH.menu) !== null).toBe(on.length === 2);
      r.unmount();
    }
  });

  it('ticks nothing by default and keeps Publish off until 3 items, the statement and a name', async () => {
    await open();
    expect(screen.getByText(PUBLISH.picked(0))).toBeTruthy();
    expect(isDisabled(submit())).toBe(true);
    expect(screen.getByText(PUBLISH.not_yet(1))).toBeTruthy();
    for (const t of ['TEST keep the window wall clear', 'Colour: Warm sand', 'TEST low seating']) {
      fireEvent.press(screen.getByText(t));
    }
    await flush();
    expect(isDisabled(submit())).toBe(true);
    fireEvent.press(screen.getByText(PUBLISH.statement_tick));
    await flush();
    expect(screen.getByDisplayValue('Asha K.')).toBeTruthy();
    expect(isDisabled(submit())).toBe(false);
    fireEvent.changeText(screen.getByDisplayValue('Asha K.'), 'Asha 9876543210');
    await flush();
    expect(isDisabled(submit())).toBe(true);
    expect(screen.getAllByText(PUBLISH.name_problem).length).toBeGreaterThan(0);
  });

  it('publishes the ticked items with one key, then offers Share and Withdraw', async () => {
    routes['POST /publications'] = () => publication();
    routes[`POST /publications/${PUB}/withdraw`] = () => ({
      ...publication('withdrawn'),
      withdrawn_at: T,
    });
    await open();
    for (const t of ['TEST keep the window wall clear', 'TEST low seating', 'TEST brass handles']) {
      fireEvent.press(screen.getByText(t));
    }
    fireEvent.press(screen.getByText(PUBLISH.statement_tick));
    await flush();
    fireEvent.press(submit());
    await flush();
    expect(posts()).toHaveLength(1);
    const [, o] = posts()[0]!;
    expect(o?.idempotencyKey).toBeTruthy();
    expect(o?.body).toMatchObject({
      kind: 'board',
      board_id: B,
      item_ids: [uuid(0x101), uuid(0x103), uuid(0x104)],
      statement_version: 'member-board-1',
      statement_accepted: true,
      display_name: 'Asha K.',
    });
    expect(screen.getByTestId('publish-live')).toBeTruthy();
    expect(screen.getByText(PUBLISH.whatsapp)).toBeTruthy();
    expect(screen.getByText(PUBLISH.copy)).toBeTruthy();
    fireEvent.press(screen.getByTestId('publish-withdraw'));
    await flush();
    fireEvent.press(screen.getAllByText(PUBLISH.withdraw).at(-1)!);
    await flush();
    expect(
      mockRequest.mock.calls.some(
        ([p, o2]) => p === `/publications/${PUB}/withdraw` && o2?.method === 'POST',
      ),
    ).toBe(true);
    expect(screen.queryByTestId('publish-live')).toBeNull();
  });

  it('shows a refusal on its item and asks for a new choice', async () => {
    routes['POST /publications'] = () => {
      throw new ApiError('CANNOT_PUBLISH', 422, 'r', {
        reason: 'ineligible',
        items: [{ item_id: uuid(0x101), reason: 'not_yours' }],
      });
    };
    await open();
    for (const t of ['TEST keep the window wall clear', 'TEST low seating', 'TEST brass handles']) {
      fireEvent.press(screen.getByText(t));
    }
    fireEvent.press(screen.getByText(PUBLISH.statement_tick));
    await flush();
    fireEvent.press(submit());
    await flush();
    expect(screen.getAllByText(PUBLISH.refused('not_yours')).length).toBeGreaterThan(0);
  });

  const publishThree = async () => {
    await open();
    for (const t of ['TEST keep the window wall clear', 'TEST low seating', 'TEST brass handles']) {
      fireEvent.press(screen.getByText(t));
    }
    fireEvent.press(screen.getByText(PUBLISH.statement_tick));
    await flush();
    fireEvent.press(submit());
    await flush();
  };

  it('says the board name must change when the title is refused (PT-08 AC-5)', async () => {
    routes['POST /publications'] = () => {
      throw new ApiError('VALIDATION_FAILED', 400, 'r', {
        fields: [{ path: 'title', code: 'contact_detail' }],
      });
    };
    await publishThree();
    expect(screen.getByText(PUBLISH.title_problem)).toBeTruthy();
    expect(screen.queryByTestId('publish-live')).toBeNull();
  });

  it('shows the contact detail refusal on its own item (PT-08 AC-5)', async () => {
    routes['POST /publications'] = () => {
      throw new ApiError('CANNOT_PUBLISH', 422, 'r', {
        reason: 'ineligible',
        items: [{ item_id: uuid(0x103), reason: 'contact_detail' }],
      });
    };
    await publishThree();
    const copy = 'Take out phone numbers, emails, links and addresses. Anyone can read this page.';
    // Under the refused item's own tick box, and under no other one.
    const row = (label: string) => screen.getByRole('checkbox', { name: new RegExp(label) });
    expect(within(row('TEST low seating')).getByText(copy)).toBeTruthy();
    expect(within(row('TEST brass handles')).queryByText(copy)).toBeNull();
  });

  it('a retry keeps its key; a changed choice gets a new one', async () => {
    routes['POST /publications'] = () => {
      throw new ApiError('INTERNAL_ERROR', 500, 'r');
    };
    await open();
    for (const t of ['TEST keep the window wall clear', 'TEST low seating', 'TEST brass handles']) {
      fireEvent.press(screen.getByText(t));
    }
    fireEvent.press(screen.getByText(PUBLISH.statement_tick));
    await flush();
    fireEvent.press(submit());
    await flush();
    fireEvent.press(submit());
    await flush();
    fireEvent.press(screen.getByText('Colour: Warm sand'));
    await flush();
    fireEvent.press(submit());
    await flush();
    const keys = posts().map(([, o]) => o?.idempotencyKey);
    expect(keys).toHaveLength(3);
    expect(keys[1]).toBe(keys[0]);
    expect(keys[2]).not.toBe(keys[0]);
  });

  it('opens on the published state when the board already has a live page', async () => {
    routes['GET /publications'] = () => ({ data: [publication('held')] });
    await open();
    expect(screen.getByText(PUBLISH.held)).toBeTruthy();
    expect(screen.queryByText(PUBLISH.whatsapp)).toBeNull();
  });
});

describe('PT-08 publishing helpers', () => {
  it('finds only a live page for this board', () => {
    const p = publication() as never;
    expect(livePublicationFor([p], B)).toBe(p);
    expect(livePublicationFor([{ ...(p as object), status: 'withdrawn' } as never], B)).toBeNull();
    expect(livePublicationFor([p], uuid(1))).toBeNull();
  });
  it('reads refusals and limits into plain problems', () => {
    expect(publishProblemOf(new ApiError('RATE_LIMITED', 429, 'r')).kind).toBe('limit');
    expect(
      publishProblemOf(new ApiError('CANNOT_PUBLISH', 422, 'r', { reason: 'too_few_items' })).kind,
    ).toBe('too_few');
  });
  it('builds a WhatsApp address with the message encoded', () => {
    expect(whatsAppUrl('Living room on Tatva https://x.test/p/1')).toBe(
      'https://wa.me/?text=Living%20room%20on%20Tatva%20https%3A%2F%2Fx.test%2Fp%2F1',
    );
  });

  it('changes what a published page shows: ticked again from nothing, same link (FR-8)', async () => {
    routes['GET /publications'] = () => ({ data: [publication()] });
    routes[`PUT /publications/${PUB}/items`] = () => ({ ...publication(), item_count: 4 });
    await open();
    fireEvent.press(screen.getByTestId('publish-edit'));
    await flush();
    // Nothing is carried over: every item and the statement are ticked again.
    expect(screen.getByText(PUBLISH.edit_intro)).toBeTruthy();
    expect(screen.getByText(PUBLISH.picked(0))).toBeTruthy();
    expect(isDisabled(submit())).toBe(true);
    for (const t of [
      'TEST keep the window wall clear',
      'Colour: Warm sand',
      'TEST low seating',
      'TEST brass handles',
    ]) {
      fireEvent.press(screen.getByText(t));
    }
    await flush();
    expect(isDisabled(submit())).toBe(true);
    fireEvent.press(screen.getByText(PUBLISH.statement_tick));
    await flush();
    fireEvent.press(submit());
    await flush();
    const puts = mockRequest.mock.calls.filter(([, o]) => o?.method === 'PUT');
    expect(puts).toHaveLength(1);
    expect(puts[0]![0]).toBe(`/publications/${PUB}/items`);
    expect(puts[0]![1]!.idempotencyKey).toBeTruthy();
    expect(puts[0]![1]!.body).toEqual({
      item_ids: [uuid(0x101), uuid(0x102), uuid(0x103), uuid(0x104)],
      statement_version: 'member-board-1',
      statement_accepted: true,
      display_name: 'Asha K.',
    });
    expect(posts()).toHaveLength(0);
    expect(screen.getByTestId('publish-live')).toBeTruthy();
    expect(screen.getByText(PUBLISH.published_body(4))).toBeTruthy();
  });

  it('keeps the page and the choices when an update fails, and can be left without a change (FR-8)', async () => {
    routes['GET /publications'] = () => ({ data: [publication()] });
    routes[`PUT /publications/${PUB}/items`] = () => {
      throw new ApiError('INTERNAL_ERROR', 500, 'r');
    };
    await open();
    fireEvent.press(screen.getByTestId('publish-edit'));
    await flush();
    for (const t of ['TEST keep the window wall clear', 'TEST low seating', 'TEST brass handles']) {
      fireEvent.press(screen.getByText(t));
    }
    fireEvent.press(screen.getByText(PUBLISH.statement_tick));
    await flush();
    fireEvent.press(submit());
    await flush();
    expect(screen.getByText(PUBLISH.edit_failed)).toBeTruthy();
    expect(screen.getByText(PUBLISH.picked_ok(3))).toBeTruthy();
    fireEvent.press(screen.getByTestId('publish-edit-cancel'));
    await flush();
    expect(screen.getByTestId('publish-live')).toBeTruthy();
  });

  it('a held page offers no change (FR-8)', async () => {
    routes['GET /publications'] = () => ({ data: [publication('held')] });
    await open();
    expect(screen.queryByTestId('publish-edit')).toBeNull();
  });
});

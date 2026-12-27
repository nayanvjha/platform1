import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { SHOP_COPY, SHOP_PICTURE_CONSENT_VERSION, ShopTheLook } from '@tatva/contracts';
import type { ReactNode } from 'react';
import { Share } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { wsId } from '@/lib/testing/workspace-fixtures';
import type { WsResult } from '@/lib/workspace';
import { ASK_APP } from '@/components/products/copy';
import { ApiError } from '@/lib/api';
import { ShopTheLookSheet, itemsFor } from './ShopTheLook';
import { WS, t } from './workspace-copy';

// AI-09 "Shop the look" on the phone. Every product and line here is a TEST FIXTURE.

const mockItem = jest.fn();
const mockRequest = jest.fn();
const mockProjects = jest.fn();
const mockAttach = jest.fn();
const mockBoardOpen = jest.fn();
const mockPrefs = jest.fn();
const mockSavePrefs = jest.fn();
const mockCache = new Map<string, unknown>();
let mockSpine = true;
let mockFlags: Record<string, { state: string }> = {};
const mockChoose = jest.fn();

jest.mock('@/lib/api', () => {
  const actual = jest.requireActual<object>('@/lib/api');
  return { ...actual, api: { request: (...a: unknown[]): unknown => mockRequest(...a) } };
});
jest.mock('@/components/ai/PrivateImage', () => ({ PrivateImage: () => null }));
jest.mock('@/components/canvas/SaveToBoard', () => ({
  useSaveToBoard: () => ({ open: mockBoardOpen, sheet: null }),
}));
jest.mock('@/lib/features', () => ({
  ...jest.requireActual<object>('@/lib/features'),
  useFeatureSnapshot: () => mockFlags,
}));
jest.mock('@/lib/project-spine', () => ({
  spineOn: () => mockSpine,
  spineApi: {
    projects: (): unknown => mockProjects(),
    attach: (...a: unknown[]): unknown => mockAttach(...a),
  },
}));
jest.mock('@/lib/ai-selections', () => ({
  ...jest.requireActual<object>('@/lib/ai-selections'),
  aiSelectionsApi: { choose: (...a: unknown[]): unknown => mockChoose(...a) },
}));
jest.mock('@/lib/products', () => {
  const actual = jest.requireActual<{ productsApi: object }>('@/lib/products');
  return {
    ...actual,
    productsApi: { ...actual.productsApi, item: (id: string): unknown => mockItem(id) },
  };
});
jest.mock('@/lib/workspace', () => ({
  ...jest.requireActual<object>('@/lib/workspace'),
  workspaceApi: {
    shopPreferences: (): unknown => mockPrefs(),
    saveShopPreferences: (b: unknown): unknown => mockSavePrefs(b),
  },
}));
jest.mock('@/lib/offline-cache', () => ({
  ...jest.requireActual<object>('@/lib/offline-cache'),
  writeCache: (k: string, v: unknown) => mockCache.set(k, v),
  readCache: (k: string) =>
    Promise.resolve(
      mockCache.has(k) ? { value: mockCache.get(k), savedAt: '2026-12-22T09:30:00.000Z' } : null,
    ),
}));

beforeEach(() => {
  jest.clearAllMocks();
  mockCache.clear();
  mockSpine = true;
  mockFlags = {};
  mockPrefs.mockResolvedValue({ ok: true, data: { notify_when_listed: false } });
  mockSavePrefs.mockResolvedValue({ ok: true, data: { notify_when_listed: true } });
});

const metrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};
const wrap = (node: ReactNode) =>
  render(<SafeAreaProvider initialMetrics={metrics}>{node}</SafeAreaProvider>);
const flush = async () => {
  await act(async () => {
    for (let i = 0; i < 8; i += 1) await Promise.resolve();
  });
};

const card = (n: number, category: string) => ({
  id: wsId(600 + n),
  name: `TEST product ${n}`,
  brand: 'TEST Maker',
  brand_slug: 'test-maker',
  category,
  styles: ['japandi'],
  materials: ['cane_rattan'],
  colours: [],
  cover: null,
  data_state: 'verified',
  size: {
    min_width_mm: 1600,
    max_width_mm: 1600,
    min_depth_mm: 2000,
    max_depth_mm: 2000,
    min_height_mm: 400,
    max_height_mm: 400,
  },
  size_count: 1,
});
const hit = (n: number, category: string, label: string) => ({
  label: 'similar',
  category,
  category_label: label,
  reasons: ['style'],
  product: card(n, category),
});
const data = (items: unknown[], matching: 'on' | 'off' = 'on') => {
  const r = ShopTheLook.safeParse({
    output_id: wsId(41),
    matching,
    items,
    price_display: 'not_shown',
  });
  if (!r.success) throw new Error(r.error.message);
  return r.data;
};
const ok = (d: ShopTheLook): WsResult<ShopTheLook> => ({ ok: true, data: d }) as never;
const bad = (): WsResult<ShopTheLook> => ({ ok: false, status: 404 }) as never;

const TWO = data([
  { category: 'bed', label: 'Beds', products: [hit(1, 'bed', 'Beds')] },
  { category: 'side_table', label: 'Side tables', products: [] },
]);

describe('AI-09 Shop the look sheet', () => {
  it('lists each item with its similar products, the note, and no price', async () => {
    wrap(
      <ShopTheLookSheet
        load={() => Promise.resolve(ok(TWO))}
        onOpenProduct={jest.fn()}
        onClose={jest.fn()}
      />,
    );
    await flush();
    expect(screen.getByTestId('ws-shop-item-bed')).toBeTruthy();
    expect(screen.getByText('TEST product 1')).toBeTruthy();
    expect(screen.getByText(t('ws.details.similar_label'))).toBeTruthy();
    expect(screen.getByText(t('ws.details.similar_style'))).toBeTruthy();
    expect(screen.getByText(t('ws.shop.none_item'))).toBeTruthy();
    expect(screen.getByTestId('ws-shop-note')).toBeTruthy();
    expect(JSON.stringify(screen.toJSON())).not.toMatch(/₹|\bRs\.? ?\d|add to cart/i);
  });

  // AI-09 AC-4: ten sheets with one to three matches of different furniture each.
  const KINDS = ['bed', 'sofa', 'side_table', 'rug', 'coffee_table', 'tv_unit'];
  it.each(Array.from({ length: 10 }, (_, i) => i + 1))(
    'screen %i of 10: every match carries the similar tag, and the note is shown',
    async (screenNo) => {
      const count = 1 + (screenNo % 3);
      const items = Array.from({ length: count }, (_, i) => {
        const category = KINDS[(screenNo + i) % KINDS.length]!;
        return {
          category,
          label: `Group ${i}`,
          products: [hit(screenNo * 10 + i, category, `Group ${i}`)],
        };
      });
      wrap(
        <ShopTheLookSheet
          load={() => Promise.resolve(ok(data(items)))}
          onOpenProduct={jest.fn()}
          onClose={jest.fn()}
        />,
      );
      await flush();
      expect(screen.getAllByText(t('ws.details.similar_label'))).toHaveLength(count);
      expect(screen.getByTestId('ws-shop-note')).toHaveTextContent(SHOP_COPY.note);
    },
  );

  // AI-09 AC-7: twenty cards. Only a `verified` card (every size confirmed by the maker) says one.
  it.each(
    Array.from(
      { length: 20 },
      (_, i) =>
        [
          i + 1,
          (['verified', 'indicative', 'unverified', 'unavailable'] as const)[i % 4]!,
        ] as const,
    ),
  )('card %i (%s): a size only when the maker confirmed it', async (n, dataState) => {
    const one = data([
      {
        category: 'bed',
        label: 'Beds',
        products: [
          {
            ...hit(n, 'bed', 'Beds'),
            product: { ...card(n, 'bed'), data_state: dataState },
          },
        ],
      },
    ]);
    wrap(
      <ShopTheLookSheet
        load={() => Promise.resolve(ok(one))}
        onOpenProduct={jest.fn()}
        onClose={jest.fn()}
      />,
    );
    await flush();
    const row = screen.getByTestId(`ws-shop-product-${wsId(600 + n)}`);
    if (dataState === 'verified') {
      expect(row.props.accessibilityLabel).toMatch(/160 x D 200 x H 40 cm/);
    } else {
      expect(row.props.accessibilityLabel).toContain(SHOP_COPY.sizeUnknown);
      expect(row.props.accessibilityLabel).not.toMatch(/160|200 x/);
    }
  });

  it('opens the product page on a tap', async () => {
    const open = jest.fn();
    wrap(
      <ShopTheLookSheet
        load={() => Promise.resolve(ok(TWO))}
        onOpenProduct={open}
        onClose={jest.fn()}
      />,
    );
    await flush();
    fireEvent.press(screen.getByTestId(`ws-shop-product-${wsId(601)}`));
    expect(open).toHaveBeenCalledWith(wsId(601));
  });

  it('narrows to one item with the chips', async () => {
    wrap(
      <ShopTheLookSheet
        load={() => Promise.resolve(ok(TWO))}
        onOpenProduct={jest.fn()}
        onClose={jest.fn()}
      />,
    );
    await flush();
    fireEvent.press(screen.getByLabelText('Side tables'));
    expect(screen.queryByTestId('ws-shop-item-bed')).toBeNull();
    expect(screen.getByTestId('ws-shop-item-side_table')).toBeTruthy();
    expect(itemsFor(TWO.items, 'bed').map((i) => i.category)).toEqual(['bed']);
  });

  it('says so when nothing matches, when matching is off, and offers Retry on a failure', async () => {
    const none = data([{ category: 'bed', label: 'Beds', products: [] }]);
    const a = wrap(
      <ShopTheLookSheet
        load={() => Promise.resolve(ok(none))}
        onOpenProduct={jest.fn()}
        onClose={jest.fn()}
      />,
    );
    await flush();
    expect(screen.getByTestId('ws-shop-none')).toBeTruthy();
    a.unmount();
    const b = wrap(
      <ShopTheLookSheet
        load={() => Promise.resolve(ok(data([], 'off')))}
        onOpenProduct={jest.fn()}
        onClose={jest.fn()}
      />,
    );
    await flush();
    expect(screen.getByTestId('ws-shop-off')).toBeTruthy();
    b.unmount();
    const load = jest.fn().mockResolvedValueOnce(bad()).mockResolvedValueOnce(ok(TWO));
    wrap(<ShopTheLookSheet load={load} onOpenProduct={jest.fn()} onClose={jest.fn()} />);
    await flush();
    expect(screen.getByTestId('ws-shop-failed')).toBeTruthy();
    fireEvent.press(screen.getByTestId('ws-shop-retry'));
    await flush();
    expect(screen.getByTestId('ws-shop-item-bed')).toBeTruthy();
  });

  const ID1 = wsId(601);
  const PICTURE = { outputId: wsId(41), fileId: wsId(42), segments: [] };
  const sheet = (over: Partial<Parameters<typeof ShopTheLookSheet>[0]> = {}) =>
    wrap(
      <ShopTheLookSheet
        load={() => Promise.resolve(ok(TWO))}
        onOpenProduct={jest.fn()}
        onClose={jest.fn()}
        picture={PICTURE}
        {...over}
      />,
    );
  const more = async () => {
    await flush();
    fireEvent.press(screen.getByTestId(`ws-shop-more-${ID1}`));
  };

  it('says the size only when the maker confirmed it, and reads the row as one name', async () => {
    const unconfirmed = data([
      {
        category: 'bed',
        label: 'Beds',
        products: [
          {
            ...hit(1, 'bed', 'Beds'),
            product: { ...card(1, 'bed'), data_state: 'indicative' },
          },
        ],
      },
    ]);
    const a = sheet({ load: () => Promise.resolve(ok(unconfirmed)) });
    await flush();
    expect(screen.getByTestId(`ws-shop-size-${ID1}`)).toHaveTextContent(SHOP_COPY.sizeUnknown);
    a.unmount();
    sheet();
    await flush();
    expect(screen.getByTestId(`ws-shop-size-${ID1}`)).toHaveTextContent(/W 160 x D 200 x H 40 cm/);
    expect(screen.getByTestId(`ws-shop-product-${ID1}`).props.accessibilityLabel).toMatch(
      /^Similar product, TEST product 1, .*160/,
    );
  });

  it('saves to a moodboard with the product, and to the one project once per press', async () => {
    mockProjects.mockResolvedValue({
      data: [
        { id: wsId(1), name: 'TEST home', role: 'owner', invite_id: null },
        { id: wsId(2), name: 'TEST viewed', role: 'viewer', invite_id: null },
      ],
    });
    mockAttach.mockRejectedValueOnce(new Error('lost')).mockResolvedValue({});
    sheet();
    await more();
    fireEvent.press(screen.getByTestId(`ws-shop-project-${ID1}`));
    await waitFor(() => screen.getByText(SHOP_COPY.projectFailed));
    fireEvent.press(screen.getByTestId(`ws-shop-project-${ID1}`));
    await waitFor(() => screen.getByText(SHOP_COPY.savedProject.replace('{name}', 'TEST home')));
    const calls = mockAttach.mock.calls as [string, unknown, string][];
    expect(calls.map((c) => c[0])).toEqual([wsId(1), wsId(1)]);
    expect(calls[0]![1]).toEqual({ kind: 'product', catalogue_product_id: ID1 });
    // The retry carries the same key, so a lost answer never saves it twice.
    expect(calls[1]![2]).toBe(calls[0]![2]);
    fireEvent.press(screen.getByTestId(`ws-shop-save-${ID1}`));
    // FR-4: the saved product says where it was found.
    expect(mockBoardOpen).toHaveBeenCalledWith(
      expect.objectContaining({ productId: ID1, source: 'shop_the_look' }),
    );
  });

  it('INT-02 FR-2: records the product as chosen for the room in the picture', async () => {
    mockFlags = { mvx_ai_project_records: { state: 'on' } };
    mockProjects.mockResolvedValue({
      data: [{ id: wsId(1), name: 'TEST home', role: 'owner', invite_id: null }],
    });
    mockChoose.mockResolvedValue({});
    sheet({ roomType: 'living' });
    await more();
    fireEvent.press(screen.getByTestId(`ws-shop-project-${ID1}`));
    await waitFor(() => screen.getByText(SHOP_COPY.savedProject.replace('{name}', 'TEST home')));
    expect(mockChoose).toHaveBeenCalledWith(wsId(1), {
      catalogue_product_id: ID1,
      role: 'product',
      room_key: 't:living',
    });
    expect(mockAttach).not.toHaveBeenCalled();
  });

  it('offers no project while projects are off', async () => {
    mockSpine = false;
    sheet();
    await more();
    expect(screen.queryByTestId(`ws-shop-project-${ID1}`)).toBeNull();
  });

  it('asks the maker; the picture goes only when ticked', async () => {
    mockItem.mockResolvedValue({ supplier: { name: 'TEST Woodline', takes_enquiries: true } });
    mockRequest.mockRejectedValue(new Error('lost'));
    sheet();
    await more();
    fireEvent.press(screen.getByTestId(`ws-shop-ask-${ID1}`));
    await waitFor(() => screen.getByTestId('ask-text'));
    const boxes = screen.getAllByRole('checkbox');
    expect(boxes).toHaveLength(2);
    for (const b of boxes) expect(b).not.toBeChecked();
    const send = async () => {
      fireEvent.press(screen.getByText('Send question'));
      await flush();
      return (mockRequest.mock.calls.at(-1) as [string, { body: Record<string, unknown> }])[1].body;
    };
    fireEvent.press(boxes[1]!);
    expect(await send()).not.toHaveProperty('context');
    fireEvent.press(screen.getAllByRole('checkbox')[0]!);
    expect((await send()).context).toEqual({
      kind: 'concept_match',
      output_id: PICTURE.outputId,
      share_picture: true,
      consent_version: SHOP_PICTURE_CONSENT_VERSION,
    });
  });

  // AI-09 AC-6: ten trials in which the send happens with no tap that leaves the picture box
  // ticked. Every trial counts the enquiries it sent, so none can pass on an earlier request.
  describe('the picture is not shared without the consent tap (AI-09 AC-6)', () => {
    const MAKER = ASK_APP.consent('TEST Woodline');
    const ID2 = wsId(602);
    const BOTH = data([
      { category: 'bed', label: 'Beds', products: [hit(1, 'bed', 'Beds'), hit(2, 'bed', 'Beds')] },
    ]);
    const lost = () => Promise.reject(new Error('lost'));
    const sent = () =>
      (mockRequest.mock.calls as [string, { method: string; body: Record<string, unknown> }][]).map(
        ([path, o]) => ({ path, method: o.method, body: o.body }),
      );
    beforeEach(() => {
      mockItem.mockReset();
      mockItem.mockResolvedValue({ supplier: { name: 'TEST Woodline', takes_enquiries: true } });
      mockRequest.mockReset();
      mockRequest.mockImplementation(lost);
    });

    const openAsk = async (id = ID1) => {
      // A row already opened stays open when the question sheet closes.
      if (!screen.queryByTestId(`ws-shop-ask-${id}`)) {
        fireEvent.press(screen.getByTestId(`ws-shop-more-${id}`));
      }
      fireEvent.press(screen.getByTestId(`ws-shop-ask-${id}`));
      await waitFor(() => screen.getByTestId('ask-text'));
    };
    const start = async (over: Partial<Parameters<typeof ShopTheLookSheet>[0]> = {}) => {
      sheet({ load: () => Promise.resolve(ok(BOTH)), ...over });
      await flush();
      await openAsk();
    };
    const tick = (label: string) => fireEvent.press(screen.getByRole('checkbox', { name: label }));
    const picture = () => tick(SHOP_COPY.sharePicture);
    const maker = () => tick(MAKER);
    const send = async () => {
      fireEvent.press(screen.getByTestId('ask-send'));
      await flush();
    };
    const close = async () => {
      fireEvent.press(screen.getByLabelText('Close'));
      await flush();
      expect(screen.queryByTestId('ask-text')).toBeNull();
    };
    const expectNoPicture = (requests: number, from = 0) => {
      const calls = sent().slice(from);
      expect(calls).toHaveLength(requests);
      for (const c of calls) {
        expect(c.method).toBe('POST');
        expect(c.path).toMatch(/\/enquiries$/);
        expect(c.body).toHaveProperty('body', SHOP_COPY.askStart);
        expect(c.body).not.toHaveProperty('context');
        expect(JSON.stringify(c.body)).not.toContain(PICTURE.outputId);
      }
    };

    const TRIALS: [string, () => Promise<void>][] = [
      [
        'the picture box is never ticked',
        async () => {
          await start();
          maker();
          await send();
          expectNoPicture(1);
        },
      ],
      [
        'ticked then unticked',
        async () => {
          await start();
          picture();
          expect(screen.getByRole('checkbox', { name: SHOP_COPY.sharePicture })).toBeChecked();
          picture();
          maker();
          await send();
          expectNoPicture(1);
        },
      ],
      [
        'sent before the maker consent, then with only that consent ticked',
        async () => {
          await start();
          await send();
          expectNoPicture(0);
          maker();
          await send();
          expectNoPicture(1);
        },
      ],
      [
        'the sheet is closed after ticking and opened again',
        async () => {
          await start();
          picture();
          expect(screen.getByRole('checkbox', { name: SHOP_COPY.sharePicture })).toBeChecked();
          maker();
          await close();
          await openAsk();
          maker();
          await send();
          expectNoPicture(1);
        },
      ],
      [
        'sent again after a failed send',
        async () => {
          await start();
          maker();
          await send();
          await send();
          expectNoPicture(2);
        },
      ],
      [
        'unticked after a failed send that had it ticked',
        async () => {
          await start();
          picture();
          maker();
          await send();
          expect(sent()[0]!.body).toHaveProperty('context');
          picture();
          await send();
          expectNoPicture(1, 1);
        },
      ],
      [
        'sent again after the picture was held back',
        async () => {
          mockRequest.mockImplementationOnce(() =>
            Promise.reject(new ApiError('AI_OUTPUT_UNDER_REVIEW', 409, 'r', { state: 'held' })),
          );
          await start();
          picture();
          maker();
          await send();
          expect(sent()[0]!.body).toHaveProperty('context');
          expect(screen.getByText(SHOP_COPY.pictureHeld)).toBeTruthy();
          await send();
          expectNoPicture(1, 1);
        },
      ],
      [
        'a second question about another product after one that shared it',
        async () => {
          await start();
          picture();
          maker();
          await send();
          expect(sent()[0]!.body).toHaveProperty('context');
          await close();
          await openAsk(ID2);
          maker();
          await send();
          expectNoPicture(1, 1);
          expect(sent()[1]!.path).toContain(ID2);
        },
      ],
      [
        'asked again after a question that was sent with the picture',
        async () => {
          mockRequest.mockResolvedValueOnce({ enquiry: { id: wsId(700) } });
          await start();
          picture();
          maker();
          await send();
          expect(sent()[0]!.body).toHaveProperty('context');
          await close();
          await openAsk();
          maker();
          await send();
          expectNoPicture(1, 1);
        },
      ],
      [
        'a sheet with no picture to share',
        async () => {
          await start({ picture: null });
          expect(screen.queryByRole('checkbox', { name: SHOP_COPY.sharePicture })).toBeNull();
          maker();
          await send();
          expectNoPicture(1);
        },
      ],
    ];
    it('has ten trials', () => expect(TRIALS).toHaveLength(10));
    it.each(TRIALS)('%s', (_, trial) => trial());
  });

  it('says so when the maker takes no questions', async () => {
    mockItem.mockResolvedValue({ supplier: null });
    sheet();
    await more();
    fireEvent.press(screen.getByTestId(`ws-shop-ask-${ID1}`));
    await waitFor(() => screen.getByText(SHOP_COPY.askNotTaken));
  });

  it('shares the list without a price', async () => {
    const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction' });
    sheet();
    await flush();
    fireEvent.press(screen.getByTestId('ws-shop-share'));
    const text = (share.mock.calls[0]![0] as { message: string }).message;
    expect(text).toContain('TEST product 1');
    expect(text).toContain(SHOP_COPY.note);
    expect(text).not.toMatch(/₹|\bRs\b/);
  });

  it('keeps the choice to be told when nothing is listed, and undoes it when it is not kept', async () => {
    mockSavePrefs.mockResolvedValueOnce({ ok: false });
    sheet({
      load: () => Promise.resolve(ok(data([{ category: 'bed', label: 'Beds', products: [] }]))),
    });
    await flush();
    fireEvent.press(screen.getByRole('checkbox'));
    expect(mockSavePrefs).toHaveBeenCalledWith({ notify_when_listed: true });
    await flush();
    expect(screen.getByRole('checkbox').props.accessibilityState).toMatchObject({ checked: false });
  });

  it('reads the last list offline with its time, but never after a refusal', async () => {
    const a = sheet({ cacheKey: 'k' });
    await flush();
    a.unmount();
    const lost = { ok: false, status: 0 } as never;
    const b = sheet({ cacheKey: 'k', load: () => Promise.resolve(lost) });
    await flush();
    expect(screen.getByTestId('ws-shop-cached')).toBeTruthy();
    expect(screen.getByTestId('ws-shop-item-bed')).toBeTruthy();
    b.unmount();
    sheet({ cacheKey: 'k', load: () => Promise.resolve(bad()) });
    await flush();
    expect(screen.getByTestId('ws-shop-failed')).toBeTruthy();
  });

  it('a tap on an object narrows the list; on anything else it says so and keeps the list', async () => {
    // One row, two columns: the bed on the left half, a window on the right half.
    const seg = (label: string, x0: number, runs: number[]) => ({
      label,
      score: 0.9,
      bounds: { x0, y0: 0, x1: x0 + 0.5, y1: 1 },
      hit_grid: { cols: 2, rows: 1, runs },
    });
    sheet({
      picture: {
        ...PICTURE,
        segments: [seg('bed', 0, [0, 1, 1]), seg('window', 0.5, [1, 1])] as never,
      },
    });
    await flush();
    const pic = screen.getByTestId('ws-shop-picture', { includeHiddenElements: true });
    fireEvent(pic, 'layout', { nativeEvent: { layout: { width: 200, height: 100 } } });
    fireEvent.press(pic, { nativeEvent: { locationX: 20, locationY: 50 } });
    expect(screen.queryByTestId('ws-shop-item-side_table')).toBeNull();
    fireEvent.press(pic, { nativeEvent: { locationX: 180, locationY: 50 } });
    expect(screen.getByTestId('ws-shop-item-side_table')).toBeTruthy();
    expect(screen.getByTestId('ws-shop-tap')).toHaveTextContent(SHOP_COPY.tapUnknown);
  });

  it('copy has no price, no buy words and no em dash, and says similar', () => {
    const copy = Object.entries(WS)
      .filter(([k]) => k.startsWith('ws.shop.'))
      .map(([, v]): string => v)
      .concat(Object.values(SHOP_COPY))
      .join(' ');
    expect(copy).not.toMatch(/—/);
    expect(copy).not.toMatch(/\bbuy\b|₹|Rs\.? ?\d/i);
    expect(SHOP_COPY.note).toContain('does not show these exact items');
  });
});

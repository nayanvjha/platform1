import { act, fireEvent, screen } from '@testing-library/react-native';
import {
  CATALOGUE_DATA_STATE_LABEL,
  type CatalogueCard,
  type CatalogueItemPage,
  type Me,
} from '@tatva/contracts';
import type * as ReactModule from 'react';
import type * as Zod from 'zod';
import { COMPARE } from '@/components/products/compare-copy';
import { PRODUCTS_APP } from '@/components/products/copy';
import { ProductCompareScreen } from '@/components/products/ProductCompareScreen';
import { ProductScreen } from '@/components/products/ProductScreen';
import { resetFeatures } from '@/lib/features';
import { compareStore, comparePath, parseCompareIds } from '@/lib/product-compare';
import { baseMe, emitConnection, show } from '@/lib/testing/fixtures';

/**
 * Design parity P2.14 (screens 069 and 070): "Compare products". The real API client runs
 * (`@/lib/api` is the actual module, so every reply is parsed by the shared `CatalogueItemPage`
 * contract); only HTTP is replaced, by a `fetch` that answers per method and path and records each
 * call. Every name is a TEST FIXTURE.
 */

type Reply = { status: number; body?: unknown };
const mockRoutes: Record<string, () => Reply> = {};
const mockCalls: { method: string; path: string }[] = [];
jest.mock('@/lib/api', () => {
  global.fetch = ((input: string, init?: { method?: string }) => {
    const path = new URL(input).pathname.replace('/api/v1', '');
    const method = init?.method ?? 'GET';
    mockCalls.push({ method, path });
    const r = mockRoutes[`${method} ${path}`];
    if (!r) return new Promise(() => undefined);
    const out = r();
    if (out.status === 0) return Promise.reject(new TypeError('Network request failed'));
    return Promise.resolve(
      new Response(JSON.stringify(out.body), {
        status: out.status,
        headers: { 'content-type': 'application/json' },
      }),
    );
  }) as unknown as typeof fetch;
  return jest.requireActual<Record<string, unknown>>('@/lib/api');
});
jest.mock('@/lib/analytics', () => ({ track: jest.fn(), useScreenView: () => undefined }));
const mockPush = jest.fn<void, unknown[]>();
jest.mock('expo-router', () => {
  const React = jest.requireActual<typeof ReactModule>('react');
  return {
    router: { push: (...a: unknown[]) => mockPush(...a), replace: jest.fn(), back: jest.fn() },
    Redirect: () => null,
    useLocalSearchParams: () => ({}),
    useFocusEffect: (cb: () => void | (() => void)) => React.useEffect(cb, [cb]),
  };
});
const mockAuth = { state: { kind: 'signed_in', me: null as unknown as Me } };
jest.mock('@/lib/auth', () => {
  const { z } = jest.requireActual<typeof Zod>('zod');
  return { useAuth: () => mockAuth, NoContent: z.undefined() };
});
jest.mock('@/lib/sign-in-flow', () => ({
  homeFor: () => '/',
  useSignInFlow: () => ({ browsing: true }),
  signInFlow: { startGated: jest.fn() },
}));

const A = '00000000-0000-4000-8000-000000214001';
const B = '00000000-0000-4000-8000-000000214002';
const C = '00000000-0000-4000-8000-000000214003';

const card = (id: string, name: string, over: Partial<CatalogueCard> = {}): CatalogueCard => ({
  id,
  name,
  brand: 'TEST Acme Living',
  brand_slug: 'test-acme',
  category: 'bed',
  styles: ['japandi'],
  materials: ['solid_wood'],
  colours: ['walnut'],
  cover: {
    image: { file_id: id, url: `https://img.test/${id}`, width: 800, height: 600, alt: name },
    credit: null,
  },
  data_state: 'verified',
  size: {
    min_width_mm: 1620,
    max_width_mm: 1620,
    min_depth_mm: 2100,
    max_depth_mm: 2100,
    min_height_mm: 900,
    max_height_mm: 900,
  },
  size_count: 1,
  ...over,
});

const variant = (id: string, finish: string) => ({
  id,
  code: `v-${finish}`,
  label: 'TEST Queen',
  width_mm: 1620,
  depth_mm: 2100,
  height_mm: 900,
  front_access: 'none' as const,
  size_provenance: 'supplier_stated' as const,
  legacy_library_id: null,
  finishes: [{ slug: finish, label: finish, swatch_hex: '#7D5D2E', is_default: true }],
});

const item = (
  id: string,
  name: string,
  finish: string,
  over: Partial<CatalogueItemPage> = {},
): CatalogueItemPage => {
  const vid = id.replace(/2140(\d\d)$/, '2141$1');
  return {
    card: card(id, name),
    description: null,
    gallery: [],
    variants: [variant(vid, finish)],
    availability: [
      {
        variant_id: vid,
        city: 'gurugram',
        status: 'made_to_order',
        as_of: '2026-11-02',
        source: 'TEST FIXTURE supplier sheet',
      },
    ],
    supplier: {
      name: 'TEST FIXTURE supplier',
      city: 'gurugram',
      verified_on: '2026-11-02',
      slug: 'test-supplier',
      public_url: null,
      takes_enquiries: false,
    },
    similar: [],
    related: [],
    price_display: 'not_shown',
    ...over,
  };
};

const ok = (body: unknown) => () => ({ status: 200, body });
const notFound = () => ({
  status: 404,
  body: { error: { code: 'NOT_FOUND', message: 'x', details: {}, request_id: 'r' } },
});
const serve = (routes: Record<string, () => Reply>) => {
  for (const k of Object.keys(mockRoutes)) delete mockRoutes[k];
  Object.assign(mockRoutes, routes);
};
const gets = (id: string) =>
  mockCalls.filter((c) => c.method === 'GET' && c.path === `/catalogue/items/${id}`).length;
const flush = async (n = 20) => {
  await act(async () => {
    for (let i = 0; i < n; i += 1) await new Promise((r) => setTimeout(r, 0));
  });
};
const press = async (testID: string) => {
  await act(async () => {
    fireEvent.press(screen.getByTestId(testID));
    await Promise.resolve();
  });
  await flush();
};

beforeEach(() => {
  mockCalls.length = 0;
  mockPush.mockReset();
  compareStore.clear();
  resetFeatures();
  mockAuth.state = { kind: 'signed_in', me: baseMe };
  emitConnection(true, true);
});

/** Nothing on screen claims a price or stock the record does not hold (D-EC-0601). */
const noFalseClaims = () =>
  expect(screen.queryByText(/₹|\bRs\b|in stock|price on request/i)).toBeNull();

describe('helpers', () => {
  it('reads well-formed, distinct ids, at most three', () => {
    expect(
      parseCompareIds(`${A},${A.toUpperCase()},nope,${B},${C},${A.replace('1', '9')}`),
    ).toEqual([A, B, C]);
    expect(parseCompareIds(undefined)).toEqual([]);
    expect(comparePath([A, B])).toBe(`/products/compare?ids=${A},${B}`);
  });

  it('the compare list holds three products at most', () => {
    expect(compareStore.add({ id: A, name: 'a' })).toBe(true);
    expect(compareStore.add({ id: A, name: 'a' })).toBe(false);
    compareStore.add({ id: B, name: 'b' });
    compareStore.add({ id: C, name: 'c' });
    expect(compareStore.add({ id: A.replace('1', '9'), name: 'd' })).toBe(false);
    expect(compareStore.list().map((p) => p.id)).toEqual([A, B, C]);
  });
});

describe('070 Compare products', () => {
  it('shows two products side by side from the product route, marking only the rows that differ', async () => {
    serve({
      [`GET /catalogue/items/${A}`]: ok(item(A, 'TEST Matte bed', 'Matte')),
      [`GET /catalogue/items/${B}`]: ok(item(B, 'TEST Satin bed', 'Satin')),
    });
    show(<ProductCompareScreen ids={[A, B]} />);
    await flush();

    expect(gets(A)).toBe(1);
    expect(gets(B)).toBe(1);
    expect(screen.getByText(COMPARE.count(2))).toBeTruthy();
    expect(screen.getByText('TEST Matte bed')).toBeTruthy();
    expect(screen.getByText('TEST Satin bed')).toBeTruthy();
    // Values straight from the record, the same in both columns.
    expect(screen.getAllByText('Beds')).toHaveLength(2);
    expect(screen.getAllByText('W 1,620 × D 2,100 × H 900 mm')).toHaveLength(2);
    expect(
      screen.getAllByText(
        'Made to order in Gurugram, as of Mon 2 Nov 2026, from TEST FIXTURE supplier sheet',
      ),
    ).toHaveLength(2);
    expect(screen.getAllByText('TEST FIXTURE supplier, Gurugram')).toHaveLength(2);
    expect(screen.getAllByText(CATALOGUE_DATA_STATE_LABEL.verified)).toHaveLength(2);
    expect(screen.getAllByText(PRODUCTS_APP.price)).toHaveLength(2);
    // Only finishes differ.
    expect(screen.getByText('Matte')).toBeTruthy();
    expect(screen.getByText('Satin')).toBeTruthy();
    expect(screen.getByTestId('compare-diff-finishes')).toBeTruthy();
    for (const key of ['category', 'sizes', 'availability', 'supplier', 'data_state', 'price'])
      expect(screen.queryByTestId(`compare-diff-${key}`)).toBeNull();
    expect(screen.getAllByText(COMPARE.different)).toHaveLength(1);

    noFalseClaims();

    await press(`compare-open-${B}`);
    expect(mockPush).toHaveBeenCalledWith(`/products/${B}`);
  });

  it('removing one of three updates the view without loading again', async () => {
    serve({
      [`GET /catalogue/items/${A}`]: ok(item(A, 'TEST Matte bed', 'Matte')),
      [`GET /catalogue/items/${B}`]: ok(item(B, 'TEST Satin bed', 'Satin')),
      [`GET /catalogue/items/${C}`]: ok(
        item(C, 'TEST Oak sofa', 'Matte', {
          card: card(C, 'TEST Oak sofa', { category: 'sofa', data_state: 'indicative' }),
        }),
      ),
    });
    compareStore.add({ id: C, name: 'TEST Oak sofa' });
    show(<ProductCompareScreen ids={[A, B, C]} />);
    await flush();

    expect(screen.getByText(COMPARE.count(3))).toBeTruthy();
    expect(screen.getByText('Sofas')).toBeTruthy();
    expect(screen.getByTestId('compare-diff-category')).toBeTruthy();
    expect(screen.getByTestId('compare-diff-data_state')).toBeTruthy();
    noFalseClaims();

    await press(`compare-remove-${C}`);
    expect(screen.getByText(COMPARE.count(2))).toBeTruthy();
    expect(screen.queryByText('TEST Oak sofa')).toBeNull();
    expect(screen.queryByText('Sofas')).toBeNull();
    expect(screen.queryByTestId('compare-diff-category')).toBeNull();
    expect(screen.getByTestId('compare-diff-finishes')).toBeTruthy();
    // The phone's compare list follows, and nothing was fetched again.
    expect(compareStore.has(C)).toBe(false);
    expect(gets(A) + gets(B) + gets(C)).toBe(3);

    await press(`compare-remove-${B}`);
    expect(screen.getByText(COMPARE.oneLeft)).toBeTruthy();
    expect(screen.queryByText(COMPARE.different)).toBeNull();

    await press(`compare-remove-${A}`);
    expect(screen.getByText(COMPARE.empty)).toBeTruthy();
    fireEvent.press(screen.getByText(COMPARE.browse));
    expect(mockPush).toHaveBeenCalledWith('/products/browse');
  });

  it('names each size on availability for a product with more than one size, and re-letters after a removal', async () => {
    const q = '00000000-0000-4000-8000-000000214111';
    const k = '00000000-0000-4000-8000-000000214112';
    const two = item(B, 'TEST Two size bed', 'Matte', {
      variants: [
        { ...variant(q, 'Matte'), label: 'TEST Queen' },
        { ...variant(k, 'Matte'), code: 'v-k', label: 'TEST King', width_mm: 1930 },
      ],
      availability: [
        {
          variant_id: q,
          city: 'gurugram',
          status: 'available',
          as_of: '2026-11-02',
          source: 'TEST sheet',
        },
        {
          variant_id: k,
          city: 'gurugram',
          status: 'not_available',
          as_of: '2026-11-02',
          source: 'TEST sheet',
        },
      ],
    });
    serve({
      [`GET /catalogue/items/${A}`]: ok(item(A, 'TEST Matte bed', 'Matte')),
      [`GET /catalogue/items/${B}`]: ok(two),
    });
    show(<ProductCompareScreen ids={[A, B]} />);
    await flush();
    expect(
      screen.getByText(
        'Available in Gurugram (TEST Queen), as of Mon 2 Nov 2026, from TEST sheet\n' +
          'Not available in Gurugram (TEST King), as of Mon 2 Nov 2026, from TEST sheet',
      ),
    ).toBeTruthy();
    expect(
      screen.getByText(
        'TEST Queen: W 1,620 × D 2,100 × H 900 mm\nTEST King: W 1,930 × D 2,100 × H 900 mm',
      ),
    ).toBeTruthy();
    expect(screen.getByTestId('compare-diff-sizes')).toBeTruthy();
    expect(screen.getByLabelText(COMPARE.column('B', 'TEST Two size bed'))).toBeTruthy();
    await press(`compare-remove-${A}`);
    expect(screen.getByLabelText(COMPARE.column('A', 'TEST Two size bed'))).toBeTruthy();
  });

  it('a product that is no longer listed keeps its column; the rest still compare', async () => {
    serve({
      [`GET /catalogue/items/${A}`]: ok(item(A, 'TEST Matte bed', 'Matte')),
      [`GET /catalogue/items/${B}`]: notFound,
      [`GET /catalogue/items/${C}`]: ok(item(C, 'TEST Satin bed', 'Satin')),
    });
    show(<ProductCompareScreen ids={[A, B, C]} />);
    await flush();
    expect(screen.getByText(COMPARE.gone)).toBeTruthy();
    expect(screen.queryByTestId(`compare-open-${B}`)).toBeNull();
    expect(screen.getByTestId('compare-diff-finishes')).toBeTruthy();
    await press(`compare-remove-${B}`);
    expect(screen.queryByText(COMPARE.gone)).toBeNull();
  });

  it('a failed load offers a retry that loads again', async () => {
    serve({
      [`GET /catalogue/items/${A}`]: () => ({
        status: 500,
        body: { error: { code: 'INTERNAL', message: 'x', details: {}, request_id: 'r' } },
      }),
      [`GET /catalogue/items/${B}`]: ok(item(B, 'TEST Satin bed', 'Satin')),
    });
    show(<ProductCompareScreen ids={[A, B]} />);
    await flush(60);
    expect(screen.getByText(COMPARE.failed)).toBeTruthy();
    serve({
      [`GET /catalogue/items/${A}`]: ok(item(A, 'TEST Matte bed', 'Matte')),
      [`GET /catalogue/items/${B}`]: ok(item(B, 'TEST Satin bed', 'Satin')),
    });
    fireEvent.press(screen.getByText(COMPARE.tryAgain));
    await flush(60);
    expect(screen.getByText('TEST Matte bed')).toBeTruthy();
  });
});

describe('069 the product page compare control', () => {
  it('adds the product, then offers "Compare now" once two are picked', async () => {
    serve({
      'GET /app/features': ok({ flags: {} }),
      'GET /app/flags': ok({ canvas: false, boards: false, canvas_prefs: false, ai: false }),
      [`GET /catalogue/items/${A}`]: ok(item(A, 'TEST Matte bed', 'Matte')),
    });
    show(<ProductScreen id={A} />);
    await flush();
    expect(screen.getByText(COMPARE.addHelp)).toBeTruthy();

    await press('product-compare');
    expect(compareStore.has(A)).toBe(true);
    expect(screen.getByText(COMPARE.added)).toBeTruthy();

    act(() => {
      compareStore.add({ id: B, name: 'TEST Satin bed' });
    });
    expect(screen.getByText('TEST Matte bed and TEST Satin bed')).toBeTruthy();
    await press('product-compare-now');
    expect(mockPush).toHaveBeenCalledWith(`/products/compare?ids=${A},${B}`);
  });

  it('a full compare list says why this product cannot be added', async () => {
    serve({
      'GET /app/features': ok({ flags: {} }),
      'GET /app/flags': ok({ canvas: false, boards: false, canvas_prefs: false, ai: false }),
      [`GET /catalogue/items/${A}`]: ok(item(A, 'TEST Matte bed', 'Matte')),
    });
    compareStore.add({ id: B, name: 'b' });
    compareStore.add({ id: C, name: 'c' });
    compareStore.add({ id: A.replace('1', '9'), name: 'd' });
    show(<ProductScreen id={A} />);
    await flush();
    expect(screen.getByText(COMPARE.full)).toBeTruthy();
    await press('product-compare');
    expect(compareStore.has(A)).toBe(false);
    // No dead end: the three picked can still be compared from this page.
    await press('product-compare-now');
    expect(mockPush).toHaveBeenCalledWith(comparePath([B, C, A.replace('1', '9')]));
    expect(compareStore.has(A)).toBe(false);
  });
});

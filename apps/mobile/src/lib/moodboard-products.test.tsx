import type { CanvasElement, CanvasOp } from '@tatva/contracts';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { BoardHub } from '@/components/canvas/board/BoardHub';
import { PRODUCT_WORDS as W } from '@/components/canvas/board/products-copy';
import { wrap } from '@/components/canvas/test-utils';
import { browsePath } from './products';

/** MB-06 on the phone. Every product and maker is a TEST FIXTURE. */
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
jest.mock('@/lib/features', () => ({
  ...jest.requireActual<object>('@/lib/features'),
  useFeatures: () => ({}),
  featureOn: (_f: unknown, name: string) =>
    ['mvx_moodboard_products', 'canvas_interior_tools'].includes(name),
}));
const mockRequest = jest.fn<Promise<unknown>, [string, { method?: string; body?: object }]>();
jest.mock('@/lib/api', () => {
  class ApiError extends Error {
    code = 'NOT_FOUND';
  }
  return {
    ApiError,
    NetworkError: class extends Error {},
    api: { request: (p: string, o: { method?: string; body?: object }) => mockRequest(p, o) },
  };
});
jest.mock('expo-crypto', () => ({ randomUUID: () => 'key' }));
jest.mock('@/components/canvas/CanvasImage', () => ({ CanvasImage: () => null }));
const mockAsk = jest.fn();
jest.mock('@/components/products/AskSupplierSheet', () => ({
  ...jest.requireActual<object>('@/components/products/AskSupplierSheet'),
  AskSupplierSheet: (p: object) => {
    mockAsk(p);
    return null;
  },
}));

const variant = (n: number, o: object = {}) => ({
  id: uuid(n),
  code: `v${n}`,
  label: `Size ${n}`,
  width_mm: 1000 + n * 100,
  depth_mm: 900,
  height_mm: 800,
  front_access: 'none',
  size_provenance: 'demo_template',
  legacy_library_id: null,
  finishes: [
    { slug: 'walnut', label: 'Walnut', swatch_hex: '#553322', is_default: true },
    { slug: 'oak', label: 'Oak', swatch_hex: '#ccaa77', is_default: false },
  ],
  ...o,
});
const card = {
  id: uuid(50),
  name: 'TEST sofa',
  brand: 'TEST Maker',
  brand_slug: 'test',
  category: 'sofa',
  styles: [],
  materials: ['solid_wood'],
  colours: ['walnut'],
  cover: null,
  data_state: 'sample',
  size: {},
  size_count: 2,
};
const item = (o: object = {}) => ({
  card,
  description: null,
  gallery: [],
  variants: [variant(1), variant(2, { size_provenance: 'manufacturer_confirmed' })],
  availability: [],
  supplier: { name: 'TEST Supplier', takes_enquiries: true },
  similar: [],
  related: [],
  price_display: 'not_shown',
  ...o,
});
const row = (n: number, o: object = {}) => ({
  element_id: uuid(n),
  product_id: uuid(50),
  variant_id: null,
  name: `TEST sofa ${n}`,
  maker: 'TEST Maker',
  status: 'active',
  size_provenance: 'demo_template',
  size_label: 'Sample size, not confirmed by the maker',
  size_line: null,
  variants: [],
  materials: ['solid_wood'],
  colours: ['walnut'],
  room: null,
  ...o,
});
const el: CanvasElement = {
  id: uuid(10),
  type: 'product',
  parent_id: null,
  z: 1,
  x: 0,
  y: 0,
  w: 240,
  h: 320,
  rotation: 0,
  locked: false,
  version: 1,
  file_id: null,
  props: { product_id: uuid(50), name: 'TEST sofa', file_id: uuid(99) },
};
const mockApply = jest.fn<void, [CanvasOp[]]>();
const mockFilled = jest.fn();
const hub = (o: { offline?: boolean; selected?: string[]; el?: CanvasElement } = {}) =>
  wrap(
    <BoardHub
      id={uuid(80)}
      offline={o.offline ?? false}
      selected={o.selected ?? []}
      canvas={
        {
          doc: { scene: new Map([[uuid(10), o.el ?? el]]), files: new Map(), version: 1 },
          declared: new Map(),
          canEdit: true,
          apply: mockApply,
          filled: mockFilled,
        } as unknown as React.ComponentProps<typeof BoardHub>['canvas']
      }
    />,
  );
let answers: Record<string, unknown>;
beforeEach(() => {
  jest.clearAllMocks();
  answers = {
    [`/canvas/documents/${uuid(80)}/products`]: {
      items: [row(10), row(11, { room: 'Bedroom', status: 'retired' })],
      price_note: 'Price not shown on Tatva yet',
    },
    [`/catalogue/items/${uuid(50)}`]: item(),
    '/catalogue/browse': { data: [card], page: 1, total: 1 },
    '/catalogue/browse?fits_room=living': { data: [], page: 1, total: 0 },
    [`/canvas/documents/${uuid(80)}/import`]: { version: 2, merged: false, elements: [] },
  };
  mockRequest.mockImplementation((p) =>
    p in answers ? Promise.resolve(answers[p]) : Promise.reject(new Error(p)),
  );
});
const noPrice = () => expect(JSON.stringify(screen.toJSON())).not.toMatch(/₹|\$\d|Rs\.? ?\d/);

it('lists what is on the board by room, says what is withdrawn, and shows no price', async () => {
  hub();
  fireEvent.press(screen.getByTestId('hub-products'));
  await screen.findByTestId('moodboard-products');
  expect(screen.getByText('Bedroom (1)')).toBeOnTheScreen();
  expect(screen.getByText('Other (1)')).toBeOnTheScreen();
  expect(
    screen.getByLabelText(
      'Product TEST sofa 11 by TEST Maker, solid wood, walnut, No longer available',
    ),
  ).toBeOnTheScreen();
  // Only what can still be bought has a maker to ask.
  expect(screen.getAllByText(W.ask)).toHaveLength(1);
  expect(screen.getByText('Price not shown on Tatva yet')).toBeOnTheScreen();
  noPrice();
});

// MB-06 AC-4: ten trials, with a different number of previews thrown away before applying.
it.each(Array.from({ length: 10 }, (_, i) => i + 1))(
  'a size and finish are previewed, then applied as one change with the honest size words (trial %i)',
  async (trial) => {
    hub({ selected: [uuid(10)] });
    fireEvent.press(screen.getByTestId('hub-product'));
    await screen.findByTestId('product-detail');
    expect(screen.getByText('Sample size, not confirmed by the maker')).toBeOnTheScreen();
    fireEvent.press(screen.getByLabelText('Size 2'));
    fireEvent.press(screen.getByLabelText('Oak'));
    expect(screen.getByText('Size confirmed by the maker')).toBeOnTheScreen();
    expect(screen.getByText(W.preview)).toBeOnTheScreen();
    // MB-06 FR-3: the preview says what it would be, in the colour chosen.
    expect(screen.getByText('TEST sofa, Size 2, Oak')).toBeOnTheScreen();
    expect(screen.getByTestId('product-preview-colour')).toHaveStyle({
      backgroundColor: '#ccaa77',
    });
    expect(mockApply).not.toHaveBeenCalled();
    for (let again = 0; again < ((trial - 1) % 3) + 1; again += 1) {
      fireEvent.press(screen.getByText(W.reset));
      expect(screen.getByText('Sample size, not confirmed by the maker')).toBeOnTheScreen();
      fireEvent.press(screen.getByLabelText('Size 2'));
      fireEvent.press(screen.getByLabelText('Oak'));
    }
    fireEvent.press(screen.getByText(W.apply));
    expect(mockApply).toHaveBeenCalledTimes(1);
    expect(mockApply.mock.calls[0]![0]).toEqual([
      {
        op: 'update',
        id: uuid(10),
        fields: {
          props: {
            ...el.props,
            variant_id: uuid(2),
            size_line: '120 x 90 x 80 cm · From the maker',
            finish: 'Oak',
          },
        },
      },
    ]);
    noPrice();
  },
);

it('the photo on a product page says what it is of (QA-07 FR-3)', async () => {
  const key = Object.keys(answers).find((k) => (answers[k] as { card?: unknown })?.card)!;
  answers[key] = item({ gallery: [{ image: { url: 'https://test.invalid/sofa.jpg' } }] });
  hub({ selected: [uuid(10)] });
  fireEvent.press(screen.getByTestId('hub-product'));
  expect(await screen.findByLabelText('Photo of TEST sofa')).toBeOnTheScreen();
});

it('the picker filters by room, and says so when nothing fits', async () => {
  hub();
  fireEvent.press(screen.getByTestId('hub-products'));
  fireEvent.press(await screen.findByText(W.add));
  await screen.findByTestId(`product-tile-${uuid(50)}`);
  fireEvent.press(screen.getByTestId('product-filters'));
  fireEvent.press(screen.getByLabelText('Living room'));
  fireEvent.press(screen.getByText(W.showResults));
  expect(await screen.findByText(W.noMatch)).toBeOnTheScreen();
  fireEvent.press(screen.getByText(W.clear));
  fireEvent.press(await screen.findByTestId(`product-tile-${uuid(50)}`));
  await screen.findByTestId('product-detail');
  await act(async () => {
    fireEvent.press(screen.getByTestId('product-add'));
    await Promise.resolve();
  });
  const add = mockRequest.mock.calls.find((c) => c[1].method === 'POST')!;
  expect(add[1].body).toMatchObject({ source: 'catalogue_product', product_id: uuid(50) });
  await waitFor(() => expect(mockFilled).toHaveBeenCalled());
});

it('asking opens the enquiry with the question written; nothing is sent; a maker who does not answer says so', async () => {
  hub();
  fireEvent.press(screen.getByTestId('hub-products'));
  fireEvent.press(await screen.findByText(W.ask));
  await waitFor(() =>
    expect(mockAsk).toHaveBeenCalledWith(
      expect.objectContaining({
        visible: true,
        supplierName: 'TEST Supplier',
        initialText: W.question('TEST sofa 10', ''),
      }),
    ),
  );
  expect(mockRequest.mock.calls.every((c) => !c[1].method)).toBe(true);
});

it('a maker who does not take questions says so', async () => {
  answers[`/catalogue/items/${uuid(50)}`] = item({ supplier: null });
  hub();
  fireEvent.press(screen.getByTestId('hub-products'));
  fireEvent.press(await screen.findByText(W.ask));
  expect(await screen.findByText(W.askNone)).toBeOnTheScreen();
  expect(mockAsk).not.toHaveBeenCalled();
});

it('offline the maker cannot be asked and nothing can be added', async () => {
  hub({ offline: true });
  fireEvent.press(screen.getByTestId('hub-products'));
  await screen.findByTestId('moodboard-products');
  expect(screen.getByText(W.askOffline)).toBeOnTheScreen();
  expect(screen.getByLabelText(`${W.ask}, TEST sofa 10`)).toBeDisabled();
});

it('the room filter goes to the server under its own name', () => {
  expect(browsePath({ category: 'sofa', fits_room: 'living' })).toBe(
    '/catalogue/browse?category=sofa&fits_room=living',
  );
});

// @vitest-environment jsdom
import type { scene } from '@tatva/core';
import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { seriousViolations } from '@/components/plan-studio/a11y/axe-check';

/** MB-06 on the web. Every product and maker is a TEST FIXTURE. */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const client = vi.hoisted(() => ({
  readMoodboardProducts: vi.fn(),
  readProduct: vi.fn(),
  browseProducts: vi.fn(),
  importCandidates: vi.fn(),
}));
vi.mock('./canvas-client', async (real) => ({ ...(await real<object>()), ...client }));
const { MoodboardListDialog } = await import('./MoodboardListDialog');
const { ProductSheet } = await import('./ProductSheet');
const { ImportPanel } = await import('./ImportPanel');

const row = (n: string, o: object = {}) => ({
  element_id: n,
  product_id: `p${n}`,
  variant_id: null,
  name: `TEST sofa ${n}`,
  maker: 'TEST Maker',
  status: 'active',
  size_provenance: 'demo_template',
  size_label: 'Sample size, not confirmed by the maker',
  size_line: null,
  variants: [
    { id: 'v1', code: 'a', label: 'Small', size_provenance: 'demo_template' },
    { id: 'v2', code: 'b', label: 'Large', size_provenance: 'manufacturer_confirmed' },
  ],
  materials: [],
  colours: [],
  room: null,
  ...o,
});
let root: Root;
let box: HTMLElement;
beforeEach(() => {
  box = document.createElement('div');
  document.body.append(box);
  root = createRoot(box);
});
afterEach(() => {
  act(() => root.unmount());
  box.remove();
  vi.clearAllMocks();
});
const show = (ui: ReactElement) =>
  act(async () => {
    root.render(ui);
    await Promise.resolve();
  });
const choose = (el: HTMLSelectElement, value: string) =>
  act(async () => {
    el.value = value;
    el.dispatchEvent(new Event('change', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 0));
  });

it('rows are grouped by room, each opens its product, and a withdrawn one has nothing to press', async () => {
  client.readMoodboardProducts.mockResolvedValue({
    ok: true,
    data: {
      items: [row('1'), row('2', { room: 'Bedroom', status: 'retired' })],
      price_note: 'Price not shown on Tatva yet',
    },
  });
  const onOpen = vi.fn();
  await show(<MoodboardListDialog docId="d" canEdit onOpen={onOpen} onClose={() => {}} />);
  expect([...box.querySelectorAll('h3')].map((h) => h.textContent)).toEqual([
    'Bedroom (1)',
    'Other (1)',
  ]);
  expect(box.querySelectorAll('a')).toHaveLength(1);
  expect(box.textContent).not.toMatch(/₹|Rs/);
  expect(await seriousViolations(box)).toEqual([]);
  const open = [...box.querySelectorAll('li button')];
  expect(open.map((b) => b.getAttribute('aria-label'))).toEqual(['Size and finish, TEST sofa 1']);
  act(() => (open[0] as HTMLElement).click());
  expect(onOpen).toHaveBeenCalledExactlyOnceWith('1');
});

describe('the sheet of a product on the moodboard (MB-06 FR-2, FR-3)', () => {
  const variant = (n: number, o: object = {}) => ({
    id: `v${n}`,
    label: `Size ${n}`,
    width_mm: 1000 + n * 100,
    depth_mm: 900,
    height_mm: 800,
    size_provenance: 'demo_template',
    finishes: [
      { slug: 'walnut', label: 'Walnut', swatch_hex: '#553322', is_default: true },
      { slug: 'oak', label: 'Oak', swatch_hex: '#CCAA77', is_default: false },
    ],
    ...o,
  });
  const item = {
    card: {
      id: 'p1',
      name: 'TEST sofa',
      brand: 'TEST Maker',
      materials: [],
      colours: [],
      cover: null,
    },
    gallery: [],
    variants: [variant(1), variant(2, { size_provenance: 'manufacturer_confirmed' })],
  };
  const element = {
    id: 'e1',
    type: 'product',
    props: { product_id: 'p1', name: 'TEST sofa', variant_id: 'v1', size_line: 'old' },
  } as unknown as scene.SceneElement;
  const radio = (label: string) =>
    [...box.querySelectorAll('label')]
      .find((l) => l.textContent === label)!
      .querySelector('input')!;
  const button = (label: string) =>
    [...box.querySelectorAll('button')].find((b) => b.textContent === label);
  const press = (el: HTMLElement) => act(() => el.click());

  it('a size and finish are previewed, put back, then applied as one change', async () => {
    client.readProduct.mockResolvedValue({ ok: true, data: item });
    const onApply = vi.fn();
    await show(<ProductSheet element={element} onApply={onApply} onClose={() => {}} />);
    expect(box.textContent).toContain('Sample size, not confirmed by the maker');
    expect(button('Apply')).toBeUndefined();
    press(radio('Size 2'));
    press(radio('Oak'));
    expect(box.querySelector('[data-testid=product-sheet-preview]')!.textContent).toContain(
      'TEST sofa, Size 2, Oak',
    );
    expect(box.textContent).toContain('Size confirmed by the maker');
    expect(await seriousViolations(box)).toEqual([]);
    press(button('Reset')!);
    expect(radio('Size 1').checked).toBe(true);
    expect(radio('Walnut').checked).toBe(true);
    expect(button('Apply')).toBeUndefined();
    press(radio('Size 2'));
    press(radio('Oak'));
    expect(onApply).not.toHaveBeenCalled();
    press(button('Apply')!);
    expect(onApply).toHaveBeenCalledExactlyOnceWith({
      product_id: 'p1',
      name: 'TEST sofa',
      variant_id: 'v2',
      finish: 'Oak',
      size_line: '120 x 90 x 80 cm · From the maker',
    });
    expect(box.textContent).toContain('Changed. Undo takes it back.');
    expect(box.textContent).not.toMatch(/₹|Rs/);
  });

  it('someone who may only look sees the product and changes nothing', async () => {
    client.readProduct.mockResolvedValue({ ok: true, data: item });
    await show(<ProductSheet element={element} onClose={() => {}} />);
    expect(box.querySelector('h2')!.textContent).toBe('TEST sofa');
    expect(box.querySelector('input')).toBeNull();
    expect(box.querySelector('a')!.getAttribute('aria-label')).toBe('Ask the maker, TEST sofa');
  });

  it('says when it is withdrawn, and tries again when it only failed', async () => {
    client.readProduct.mockResolvedValueOnce({ ok: false, status: 404, code: 'NOT_FOUND' });
    await show(<ProductSheet element={element} onClose={() => {}} />);
    expect(box.textContent).toContain('No longer available');
    act(() => root.render(<p />));
    client.readProduct.mockResolvedValueOnce({ ok: false, status: 0, code: 'NETWORK' });
    client.readProduct.mockResolvedValueOnce({ ok: true, data: item });
    await show(<ProductSheet element={element} onClose={() => {}} />);
    expect(box.textContent).toContain('The product could not load.');
    await act(async () => {
      button('Try again')!.click();
      await Promise.resolve();
    });
    expect(box.textContent).toContain('Sample size, not confirmed by the maker');
  });
});

it('the Add panel filters the catalogue by room and adds what is picked', async () => {
  client.browseProducts.mockResolvedValue({
    ok: true,
    data: { data: [{ id: 'c1', name: 'TEST bed', brand: 'TEST Maker', cover: null }], total: 1 },
  });
  const place = vi.fn(() => Promise.resolve(null));
  await show(
    <ImportPanel
      docId="d"
      interior
      inProject={false}
      first="catalogue"
      products
      where={() => ({ x: 1, y: 2 })}
      place={place}
      onClose={() => {}}
    />,
  );
  expect(client.importCandidates).not.toHaveBeenCalled();
  await choose(box.querySelector('select')!, 'bedroom');
  expect(client.browseProducts).toHaveBeenLastCalledWith({ fits_room: 'bedroom' }, 1);
  await act(async () => {
    box.querySelector<HTMLButtonElement>('[data-source=catalogue_product]')!.click();
    await Promise.resolve();
  });
  expect(place).toHaveBeenCalledWith({ source: 'catalogue_product', product_id: 'c1', x: 1, y: 2 });
  expect(box.textContent).toContain('TEST bed added.');
});

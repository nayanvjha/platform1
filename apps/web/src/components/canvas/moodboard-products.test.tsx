// @vitest-environment jsdom
import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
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

it('rows are grouped by room, a size change is one change, and a withdrawn product has no way to ask', async () => {
  client.readMoodboardProducts.mockResolvedValue({
    ok: true,
    data: {
      items: [row('1'), row('2', { room: 'Bedroom', status: 'retired' })],
      price_note: 'Price not shown on Tatva yet',
    },
  });
  client.readProduct.mockResolvedValue({
    ok: true,
    data: {
      variants: [
        {
          id: 'v2',
          label: 'Large',
          width_mm: 2000,
          depth_mm: 900,
          height_mm: 800,
          size_provenance: 'manufacturer_confirmed',
        },
      ],
    },
  });
  const onSize = vi.fn();
  await show(<MoodboardListDialog docId="d" onSize={onSize} onClose={() => {}} />);
  expect([...box.querySelectorAll('h3')].map((h) => h.textContent)).toEqual([
    'Bedroom (1)',
    'Other (1)',
  ]);
  expect(box.querySelectorAll('a')).toHaveLength(1);
  expect(box.textContent).not.toMatch(/₹|Rs/);
  expect(await seriousViolations(box)).toEqual([]);
  await choose(box.querySelector('select')!, 'v2');
  expect(onSize).toHaveBeenCalledExactlyOnceWith('1', 'v2', '200 x 90 x 80 cm · From the maker');
  expect(box.textContent).toContain('Size confirmed by the maker');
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

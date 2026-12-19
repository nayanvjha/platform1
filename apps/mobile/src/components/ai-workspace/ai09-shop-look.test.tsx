import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { ShopTheLook } from '@tatva/contracts';
import type { ReactNode } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { wsId } from '@/lib/testing/workspace-fixtures';
import type { WsResult } from '@/lib/workspace';
import { ShopTheLookSheet, itemsFor } from './ShopTheLook';
import { WS, t } from './workspace-copy';

// AI-09 "Shop the look" on the phone. Every product and line here is a TEST FIXTURE.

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

  it('copy has no price, no buy words and no em dash, and says similar', () => {
    const copy = Object.entries(WS)
      .filter(([k]) => k.startsWith('ws.shop.'))
      .map(([, v]) => v)
      .join(' ');
    expect(copy).not.toMatch(/—/);
    expect(copy).not.toMatch(/\bbuy\b|₹|Rs\.? ?\d/i);
    expect(t('ws.shop.note')).toContain('does not show these exact items');
  });
});

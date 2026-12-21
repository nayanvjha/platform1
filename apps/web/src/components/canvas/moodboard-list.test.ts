import { describe, expect, it } from 'vitest';
import { productLine } from '@/components/canvas/MoodboardListDialog';

/** MB-06: a product row says the size in words, flags a retired product and never shows a price. */
const item = (o: Record<string, unknown>) =>
  ({
    element_id: 'a',
    product_id: 'b',
    variant_id: null,
    name: 'Linen sofa',
    maker: 'Atelier',
    status: 'active',
    size_provenance: 'demo_template',
    size_label: 'Sample size, not confirmed by the maker',
    size_line: null,
    variants: [],
    materials: ['solid_wood'],
    colours: ['walnut'],
    room: null,
    ...o,
  }) as never;
describe('productLine', () => {
  it('reads name, maker, material, colour and the size words', () => {
    expect(productLine(item({}))).toBe(
      'Linen sofa by Atelier, solid wood, walnut, Sample size, not confirmed by the maker',
    );
  });
  it('says a retired product is no longer available and has no price', () => {
    const line = productLine(item({ status: 'retired' }));
    expect(line).toContain('No longer available');
    expect(line).not.toMatch(/₹|\$|price/i);
  });
});

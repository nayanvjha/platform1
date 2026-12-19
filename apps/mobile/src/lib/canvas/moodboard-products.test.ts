import { groupByRoom, productRowText } from './moodboard-products';

/** MB-06: the row says the size in words, flags a retired product, never shows a price; rooms group. */
const item = (o: Record<string, unknown>) =>
  ({
    element_id: 'e',
    product_id: 'p',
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

describe('moodboard products', () => {
  it('reads name, maker, material, colour and the size words', () => {
    expect(productRowText(item({}))).toBe(
      'Linen sofa by Atelier, solid wood, walnut, Sample size, not confirmed by the maker',
    );
    expect(productRowText(item({ size_label: 'Size confirmed by the maker' }))).toContain(
      'Size confirmed by the maker',
    );
  });
  it('a retired product says it is no longer available, and no row has a price', () => {
    const t = productRowText(item({ status: 'retired' }));
    expect(t).toContain('No longer available');
    expect(t).not.toMatch(/₹|\$|price/i);
  });
  it('groups by room with Other last', () => {
    const g = groupByRoom([
      item({ room: null }),
      item({ room: 'Living' }),
      item({ room: 'Bedroom' }),
    ]);
    expect(g.map((x) => x.room)).toEqual(['Bedroom', 'Living', 'Other']);
  });
});

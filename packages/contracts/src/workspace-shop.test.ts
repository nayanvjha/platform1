import { describe, expect, it } from 'vitest';
import type { CatalogueCard } from './catalogue-browse';
import {
  SHOP_COPY,
  shopCategoryOf,
  shopListText,
  shopSizeLine,
  type ConceptShopItem,
} from './workspace-rr';

const card = (over: object = {}) =>
  ({
    id: '00000000-0000-4000-8000-000000000001',
    name: 'TEST FIXTURE Oak bed',
    brand: 'TEST FIXTURE Woods',
    materials: ['teak'],
    data_state: 'unverified',
    size: {
      min_width_mm: 1620,
      max_width_mm: 1980,
      min_depth_mm: 2100,
      max_depth_mm: 2100,
      min_height_mm: 900,
      max_height_mm: 900,
    },
    ...over,
  }) as unknown as CatalogueCard;
const item = (category: string, label: string, products: CatalogueCard[] = []) =>
  ({
    category,
    label,
    products: products.map((product) => ({ product, label: 'similar', reasons: ['style'] })),
  }) as unknown as ConceptShopItem;

describe('AI-09 shop the look words', () => {
  it('shows a size only when the maker confirmed it', () => {
    expect(shopSizeLine(card())).toBe(SHOP_COPY.sizeUnknown);
    expect(shopSizeLine(card())).not.toMatch(/\d/);
    expect(shopSizeLine(card({ data_state: 'verified' }))).toBe(
      'W 162 to 198 x D 210 x H 90 cm, confirmed by the maker',
    );
  });

  it('reads the tapped object as an item on the sheet, or says it cannot', () => {
    const items = [
      item('coffee_table', 'Coffee tables'),
      item('sofa', 'Sofas'),
      item('side_table', 'Side tables'),
    ];
    expect(shopCategoryOf('coffee table', items)).toBe('coffee_table');
    expect(shopCategoryOf('Couch', items)).toBe('sofa');
    expect(shopCategoryOf('nightstand', items)).toBe('side_table');
    expect(shopCategoryOf('window', items)).toBeNull();
    expect(shopCategoryOf('sofabed frame', items)).toBeNull();
    expect(shopCategoryOf('rug', items)).toBeNull();
  });

  it('shares a list that says similar and holds no price', () => {
    const text = shopListText([item('bed', 'Beds', [card()]), item('rug', 'Rugs')]);
    expect(text).toContain(SHOP_COPY.note);
    expect(text).toContain('TEST FIXTURE Oak bed, by TEST FIXTURE Woods');
    expect(text).toContain(SHOP_COPY.similar);
    expect(text).not.toContain('Rugs');
    expect(text).not.toMatch(/\u20b9|Rs|price|\u2014/i);
  });
});

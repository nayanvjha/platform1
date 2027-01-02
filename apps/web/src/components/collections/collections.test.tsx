import type { CollectionItemCard } from '@tatva/contracts';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/web-events', () => ({ webEvent: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));

const { CardGrid, CollectionCard, shapeOf } = await import('./CollectionCard');
const { DesignPicture } = await import('./DesignPicture');
const { pageNumbers } = await import('./Pager');
const { COVERS_SHOWN, CoverTiles } = await import('./CoverTiles');
const { listingMetadata } = await import('./Listing');
const { ShowMoreGrid, showMoreHref, appendCards } = await import('./ShowMore');
const web = await import('@/lib/web-collections');
const seo = await import('@/lib/seo');

const card = (o: Partial<CollectionItemCard> = {}): CollectionItemCard => ({
  id: '00000000-0000-4000-8000-0000000000a1',
  design_id: '00000000-0000-4000-8000-0000000000d1',
  title: 'Sage L-shaped kitchen with a quartz counter',
  file_id: '00000000-0000-4000-8000-0000000000f1',
  made_with_ai: false,
  credit: 'Photo: Tatva Environment',
  source: 'library',
  pinned: false,
  slug: 'sage-l-shaped-kitchen-with-a-quartz-counter',
  chips: ['12 x 10 ft · Estimated', 'Japandi'],
  portfolio_image_id: null,
  ...o,
});

describe("The picture on a design's own page", () => {
  const html = (width?: number, height?: number) =>
    renderToStaticMarkup(
      <DesignPicture
        item={card(width && height ? { picture: { width, height, light: false } } : {})}
        alt="A room"
      />,
    );

  it('shows an upright or square picture whole, and fills the box with a wide one', () => {
    expect(html(1080, 1920)).toContain('data-ratio="portrait"');
    expect(html(1080, 1920)).toMatch(/<figure class="[^"]*whole/);
    expect(html(1000, 1000)).toMatch(/<figure class="[^"]*whole/);
    expect(html(1248, 832)).not.toContain('whole');
    expect(html()).toContain('data-ratio="landscape"');
    expect(html()).not.toContain('whole');
  });
});

describe('CollectionCard (07 section 5)', () => {
  it('shows the credit line, two chips, one link to the design, and never a price or rating', () => {
    const html = renderToStaticMarkup(<CollectionCard item={card()} saveOn />);
    expect(html).toContain('Photo: Tatva Environment');
    expect(html).toContain('12 x 10 ft · Estimated');
    expect(html).toContain(
      'href="/designs/00000000-0000-4000-8000-0000000000a1/sage-l-shaped-kitchen-with-a-quartz-counter"',
    );
    expect(html).toContain('Save Sage L-shaped kitchen');
    expect(html).not.toMatch(/₹|\bRs\b|price|rating|stars/i);
  });

  it('marks a Tatva AI original "Made with Tatva AI" (chip and alt text) with no credit and no save button', () => {
    const html = renderToStaticMarkup(
      <CollectionCard
        item={card({ made_with_ai: true, source: 'ai_concept', credit: null })}
        saveOn
      />,
    );
    expect(html).toContain('Made with Tatva AI');
    expect(html).toContain('alt="Made with Tatva AI. Sage');
    expect(html).not.toContain('Photo: Tatva');
    expect(html).not.toContain('Save Sage');
  });
});

describe('Design Library: picture shapes and covers', () => {
  const picture = { width: 1600, height: 900, light: true };
  it('keeps a known shape and offers the light sizes; an older answer keeps the fixed ratio', () => {
    expect(shapeOf({ ...picture, width: 800, height: 1200 })).toBe('portrait');
    expect(shapeOf({ ...picture, width: 1000, height: 1000 })).toBe('square');
    const html = renderToStaticMarkup(<CollectionCard item={card({ picture })} saveOn={false} />);
    expect(html).toContain('data-ratio="landscape"');
    expect(html).toContain('/w400 400w');
    const old = renderToStaticMarkup(<CollectionCard item={card()} saveOn={false} />);
    expect(old).toContain('data-ratio="portrait"');
    expect(old).not.toContain('w400');
  });

  it('stands cards in columns only when every shape is known, one block for each 24', () => {
    const many = Array.from({ length: 30 }, (_, i) => card({ id: `id-${i}`, picture }));
    const html = renderToStaticMarkup(<CardGrid items={many} saveOn={false} label="All" />);
    expect(html).toContain('data-layout="columns"');
    expect(html.match(/role="presentation"/g)).toHaveLength(2);
    expect(html.match(/role="listitem"/g)).toHaveLength(30);
    const mixed = renderToStaticMarkup(
      <CardGrid items={[card({ picture }), card({ id: 'x' })]} saveOn={false} label="All" />,
    );
    expect(mixed).toContain('<ul');
  });

  it('shortens a long page list and keeps a short one whole', () => {
    expect(pageNumbers(1, 52)).toEqual([1, 2, 3, 0, 52]);
    expect(pageNumbers(20, 52)).toEqual([1, 0, 18, 19, 20, 21, 22, 0, 52]);
    expect(pageNumbers(3, 6)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('folds a long section after its first covers and never hides one or two', () => {
    const tiles = (n: number) =>
      Array.from({ length: n }, (_, i) => ({ path: `c/s-${i}`, title: `Set ${i}`, count: 12 }));
    const draw = (n: number) =>
      renderToStaticMarkup(
        <CoverTiles tiles={tiles(n)} covers={new Map([['c/s-0', 'f1']])} what="collections" />,
      );
    expect(draw(38)).toContain('Show all 38 collections');
    expect(draw(38)).toContain('/images/f1/');
    expect(draw(COVERS_SHOWN + 2)).not.toContain('Show all');
  });
});

describe('filters in the query string', () => {
  it('reads known filters, drops unknown values, and writes them back in a stable order', () => {
    const f = web.filtersFromSearch({
      style: ['japandi', 'Bad Value', 'boho'],
      colour: 'greens',
      room_size: 'huge',
      sort: 'price',
      hide_ai: 'true',
      x: 'y',
    });
    expect(f).toEqual({ style: ['boho', 'japandi'], colour: ['greens'], hide_ai: true });
    expect(web.filterQuery(f)).toBe('style=boho&style=japandi&colour=greens&hide_ai=true');
    expect(
      web.filtersFromSearch(Object.fromEntries(new URLSearchParams(web.filterQuery(f)).entries())),
    ).toMatchObject({ colour: ['greens'], hide_ai: true });
    expect(web.pageFrom({ page: '3' })).toBe(3);
    expect(web.pageFrom({ page: '-1' })).toBe(1);
  });

  it('reads typed words from the address, trimmed and capped', () => {
    expect(web.filtersFromSearch({ q: '  velvet sofa ' })).toEqual({ q: 'velvet sofa' });
    expect(web.filtersFromSearch({ q: '   ' })).toEqual({});
    expect(web.filtersFromSearch({ q: 'a'.repeat(300) }).q).toHaveLength(100);
    expect(web.filterQuery({ q: 'velvet sofa' })).toBe('q=velvet+sofa');
  });

  it('a filtered or cursor view is noindex, follow and canonical to the unfiltered page; page 2 is self-canonical', () => {
    const filtered = listingMetadata('/collections/rooms/kitchen', 'Kitchen', 'd', {
      style: 'japandi',
    });
    expect(filtered.robots).toEqual({ index: false, follow: true });
    expect(String(filtered.alternates?.canonical as string)).toMatch(
      /\/collections\/rooms\/kitchen$/,
    );
    const p2 = listingMetadata('/collections/rooms/kitchen', 'Kitchen', 'd', { page: '2' });
    expect(p2.robots).toBeUndefined();
    expect(String(p2.alternates?.canonical as string)).toMatch(
      /\/collections\/rooms\/kitchen\?page=2$/,
    );
    expect(String(p2.title && (p2.title as { absolute: string }).absolute)).toBe(
      'Kitchen designs and ideas | Tatva',
    );
  });
});

describe('structured data (07 section 13)', () => {
  it('collection and design graphs pass the allow-list and hold no rating, review or offer', () => {
    const g1 = seo.collectionGraph(
      'https://t.example',
      '/collections/rooms/kitchen',
      'Kitchen',
      [{ name: 'A', path: '/designs/x/a' }],
      [
        { name: 'Collections', path: '/collections' },
        { name: 'Kitchen', path: '/collections/rooms/kitchen' },
      ],
    );
    const g2 = seo.designGraph(
      'https://t.example',
      '/designs/x/a',
      'A',
      { fileId: '00000000-0000-4000-8000-0000000000f1', credit: 'Photo: Tatva' },
      [{ name: 'Collections', path: '/collections' }],
    );
    for (const g of [g1, g2]) {
      expect(seo.jsonLdProblems(g)).toEqual([]);
      expect(seo.serializeJsonLd(g)).not.toMatch(/AggregateRating|Review|Offer|price/);
    }
    expect(seo.serializeJsonLd(g2)).toContain('"creditText":"Photo: Tatva"');
  });
});

describe('"Show more" in place (G-07 gap)', () => {
  it('keeps the filters in the no-script link and never shows a card twice', () => {
    expect(showMoreHref('/collections/rooms/kitchen', 'style=japandi', 'c2')).toBe(
      '/collections/rooms/kitchen?style=japandi&cursor=c2',
    );
    expect(showMoreHref('/collections/rooms/kitchen', '', 'c2')).toBe(
      '/collections/rooms/kitchen?cursor=c2',
    );
    const a = card();
    const b = card({ id: '00000000-0000-4000-8000-0000000000a2' });
    expect(appendCards([a], [a, b]).map((c) => c.id)).toEqual([a.id, b.id]);
  });

  it('draws the first page with a real link to the next one, and none on the last page', () => {
    const props = {
      label: 'Kitchens',
      saveOn: false,
      slug: 'kitchens',
      apiQuery: 'style=japandi&limit=24',
      path: '/collections/rooms/kitchen',
      pageQuery: 'style=japandi',
    };
    const html = renderToStaticMarkup(<ShowMoreGrid {...props} items={[card()]} nextCursor="c2" />);
    expect(html).toContain('href="/collections/rooms/kitchen?style=japandi&amp;cursor=c2"');
    expect(html).toContain('data-testid="show-more"');
    expect(
      renderToStaticMarkup(<ShowMoreGrid {...props} items={[card()]} nextCursor={null} />),
    ).not.toContain('show-more');
  });
});

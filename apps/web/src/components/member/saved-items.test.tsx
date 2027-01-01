// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** UX-08 FR-3: Saved's Ideas and Products, read from the member's own boards (TEST FIXTURES). */
const memberFetch = vi.hoisted(() => vi.fn());
vi.mock('@/lib/member-api', () => ({ memberFetch }));
const { SavedItemsList, SAVED_ITEMS } = await import('./SavedItemsList');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const base = (id: string, over: object) => ({
  id,
  kind: 'idea',
  state: 'ok',
  idea: null,
  design: null,
  product: null,
  snapshot: { title: null, professional_name: null, placeholder_hash: null, w: null, h: null },
  board: { id: 'b1', name: 'Living room' },
  board_count: 1,
  saved_at: '2026-12-20T10:00:00.000Z',
  ...over,
});
const image = { file_id: 'f1', url: '/x', width: 4, height: 3, alt: 'A bright room' };
const idea = base('s1', {
  idea: {
    portfolio_image_id: 'i1',
    project_id: 'p1',
    professional: { id: 'u1', slug: 'asha', display_name: 'Asha Rao' },
    image,
  },
  snapshot: {
    title: 'Bright living room',
    professional_name: 'Asha Rao',
    placeholder_hash: null,
    w: 4,
    h: 3,
  },
  board_count: 3,
});
const design = (label: string) =>
  base('s2', {
    kind: 'library_design',
    design: { id: 'd1', title: 'Calm bedroom', source_name: 'Tatva', label, image },
  });
const gone = base('s3', {
  state: 'unavailable',
  snapshot: {
    title: 'Old kitchen',
    professional_name: 'Ravi Sen',
    placeholder_hash: null,
    w: null,
    h: null,
  },
});
const page = (data: object[], next_cursor: string | null = null) => ({
  ok: true,
  data: { data, next_cursor },
});

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  memberFetch.mockReset();
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});
const show = (kind: 'idea' | 'product', canFind = true) =>
  act(async () => {
    root.render(<SavedItemsList kind={kind} canFind={canFind} />);
    await Promise.resolve();
  });
const rows = () => [...host.querySelectorAll('li')];
const press = (words: string) =>
  act(async () => {
    [...host.querySelectorAll('button')].find((b) => b.textContent.includes(words))!.click();
    await new Promise((r) => setTimeout(r, 0));
  });

describe('SavedItemsList', () => {
  it('opens each idea on its page and says which boards it is on', async () => {
    memberFetch.mockResolvedValue(page([idea, design('ai_concept'), gone]));
    await show('idea');
    expect(memberFetch.mock.calls[0]![0]).toBe('/boards/saved?kind=idea');
    const [a, b, c] = rows();
    expect(a!.querySelector('a')!.getAttribute('href')).toBe('/ideas/i1');
    expect(a!.textContent).toContain('Bright living room');
    expect(a!.textContent).toContain('Asha Rao');
    expect(a!.textContent).toContain('On Living room and 2 more boards');
    expect(b!.querySelector('a')!.getAttribute('href')).toBe('/ideas/tatva-ai/d1');
    expect(b!.querySelector('[data-honesty-kind="ai_concept"]')).not.toBeNull();
    // What is gone keeps its words and opens its board.
    expect(c!.querySelector('a')!.getAttribute('href')).toBe('/boards/b1');
    expect(c!.textContent).toContain('Old kitchen');
    expect(c!.textContent).toContain(SAVED_ITEMS.gone);
  });

  it('with the Ideas pages off, an idea opens the board it is on, never a missing page', async () => {
    memberFetch.mockResolvedValue(page([idea, design('ai_concept')]));
    await show('idea', false);
    for (const row of rows())
      expect(row.querySelector('a')!.getAttribute('href')).toBe('/boards/b1');
  });

  it('a licensed photo has no page here, so it opens its board with no Tatva AI label', async () => {
    memberFetch.mockResolvedValue(page([design('licensed_photo')]));
    await show('idea');
    expect(rows()[0]!.querySelector('a')!.getAttribute('href')).toBe('/boards/b1');
    expect(host.querySelector('[data-honesty-kind]')).toBeNull();
  });

  it('opens a saved product, and shows more on asking without repeating one', async () => {
    const product = (id: string, name: string) =>
      base(id, { kind: 'product', product: { id, name, brand: 'Oak and Co', cover: null } });
    memberFetch.mockResolvedValueOnce(page([product('p1', 'Oak table')], 'next one'));
    await show('product');
    expect(rows()[0]!.querySelector('a')!.getAttribute('href')).toBe('/products/item/p1');
    expect(host.textContent).toContain('1+ saved');
    memberFetch.mockResolvedValueOnce({ ok: false, status: 500 });
    await press(SAVED_ITEMS.more);
    expect(host.querySelector('[role="alert"]')!.textContent).toBe(SAVED_ITEMS.failed);
    memberFetch.mockResolvedValueOnce(page([product('p1', 'Oak table'), product('p2', 'Lamp')]));
    await press(SAVED_ITEMS.more);
    expect(memberFetch.mock.calls[2]![0]).toBe('/boards/saved?kind=product&cursor=next%20one');
    expect(rows()).toHaveLength(2);
    expect(host.querySelector('[role="alert"]')).toBeNull();
  });

  it('empty: says so, with the way to find some only while that page is on', async () => {
    memberFetch.mockResolvedValue(page([]));
    await show('product');
    expect(host.textContent).toContain(SAVED_ITEMS.emptyProducts);
    expect(host.querySelector('a')!.getAttribute('href')).toBe('/products');
    await show('product', false);
    expect(host.querySelector('a')).toBeNull();
  });

  it('a failed read can be tried again', async () => {
    memberFetch.mockResolvedValueOnce({ ok: false, status: 500 });
    await show('idea');
    expect(host.textContent).toContain(SAVED_ITEMS.failed);
    memberFetch.mockResolvedValueOnce(page([idea]));
    await press('Retry');
    expect(rows()).toHaveLength(1);
  });
});

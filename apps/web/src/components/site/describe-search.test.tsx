// @vitest-environment jsdom
import type { Idea, SearchParseResult } from '@tatva/contracts';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SEARCH_COPY } from '@/content/site/search';
import { siteFeaturesFrom } from '@/lib/site-features';
import { DescribeSearch } from './DescribeSearch';

vi.mock('next/link', () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const C = SEARCH_COPY.describe;
const SAID = 'calm kitchen in teak under 3 lakh zzyzx';
const PARSED: SearchParseResult = {
  chips: [
    { kind: 'room', slug: 'kitchen', label: 'Kitchen', source: 'exact' },
    { kind: 'material', slug: 'teak', label: 'Teak', source: 'exact' },
    { kind: 'style', slug: 'japandi', label: 'Japandi', source: 'tatva_ai' },
  ],
  not_understood: [
    { text: '3 lakh', reason: 'amount' },
    { text: 'zzyzx', reason: 'unknown' },
  ],
  mode: 'tatva_ai',
};
const idea = (n: number): Idea => ({
  id: `00000000-0000-4000-8000-00000000000${n}`,
  project_id: '00000000-0000-4000-8000-000000000101',
  project_title: 'Warm kitchen',
  professional: {
    id: '00000000-0000-4000-8000-000000000201',
    slug: 'meera',
    display_name: 'Meera Shah',
    verified: true,
  },
  image: {
    file_id: '00000000-0000-4000-8000-000000000301',
    display: 'https://x.example/d.jpg',
    thumb: null,
    w400: null,
    w800: null,
    width: 800,
    height: 600,
    placeholder_hash: null,
    alt: `Kitchen ${n}`,
  },
  room_type: 'kitchen',
  styles: [],
  caption: null,
  is_main: true,
  pair: null,
  published_at: '2026-11-01T00:00:00.000Z',
  is_sample: false,
});
const found = (data: Idea[], next_cursor: string | null = null) => ({
  data,
  next_cursor,
  meta: {
    thin_supply: false,
    styles_active: true,
    interpreted: [],
    residual: '',
    result_count: data.length,
    truncated: false,
  },
});

const call = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
const answer = (body: unknown, status = 200) =>
  call.mockResolvedValueOnce(new Response(JSON.stringify(body), { status }));
const sent = (n: number) => JSON.parse(call.mock.calls[n]![1].body as string) as unknown;

let host: HTMLDivElement;
let root: Root;
const buttons = () => [...host.querySelectorAll('button')];
const named = (name: string) =>
  buttons().find((b) => (b.getAttribute('aria-label') ?? b.textContent) === name);
const press = (name: string) =>
  act(async () => {
    named(name)!.click();
    await Promise.resolve();
  });
const status = () => [...host.querySelectorAll('[role=status]')].map((s) => s.textContent).join('');

async function describeIt(sentence = SAID) {
  await press(C.toggle);
  const box = host.querySelector<HTMLInputElement>('#describe-q')!;
  box.value = sentence;
  await act(async () => {
    box.form!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await new Promise((r) => setTimeout(r, 0));
  });
}

beforeEach(() => {
  vi.stubGlobal('fetch', call.mockReset());
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  act(() => root.render(<DescribeSearch products />));
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe('SMC-10 "Describe it" on the website', () => {
  it('is not in the page the server sends, so without script the page is unchanged', () => {
    expect(renderToString(<DescribeSearch products />)).toBe('');
  });

  it('follows its own switch and Ideas', () => {
    const on = { state: 'on' };
    const read = (flags: Record<string, { state: string }>) =>
      siteFeaturesFrom({ flags }, {}).describeSearch;
    expect(read({ inspiration_feed: on, smc_nl_search: on })).toBe(true);
    expect(read({ inspiration_feed: on })).toBe(false);
    expect(read({ smc_nl_search: on })).toBe(false);
  });

  it('a band from an amount says how many quotations it rests on', async () => {
    const basis = { quotation_count: 1, as_of: '2026-12-01T00:00:00.000Z' };
    answer({
      chips: [{ kind: 'budget', slug: 'comfort', label: 'Comfort', source: 'amount_band', basis }],
      not_understood: [],
      mode: 'words_only',
    });
    await describeIt();
    const [band] = host.querySelectorAll('[data-chip]');
    expect(document.getElementById(band!.getAttribute('aria-describedby')!)!.textContent).toBe(
      C.fromAmount,
    );
    expect(status()).toContain('From your amount, using 1 Tatva quotation as of 1 December 2026');
  });

  it('shows the filters and what was left out, and searches nothing yet', async () => {
    answer(PARSED);
    await describeIt();
    expect(call).toHaveBeenCalledTimes(1);
    expect(call.mock.calls[0]![0]).toBe('/api/v1/search/parse');
    expect(sent(0)).toEqual({ q: SAID, surface: 'ideas' });
    const chips = [...host.querySelectorAll('[data-chip]')];
    expect(chips.map((c) => c.getAttribute('aria-label'))).toEqual([
      'Remove Kitchen',
      'Remove Teak',
      'Remove Japandi',
    ]);
    const from = (c: Element) =>
      document.getElementById(c.getAttribute('aria-describedby')!)!.textContent;
    expect(chips.map(from)).toEqual([C.fromWords, C.fromWords, C.fromTatvaAi]);
    expect(status()).toContain(`${C.amount}: 3 lakh`);
    expect(status()).toContain(`${C.unknown}: zzyzx`);
    expect(status()).not.toContain(C.simple);
    expect(document.activeElement).toBe(chips[0]);
  });

  it('moves on when a filter is removed, and searches with the ones that are kept', async () => {
    answer(PARSED);
    await describeIt();
    await press('Remove Teak');
    expect(document.activeElement).toBe(named('Remove Japandi'));
    answer(found([idea(1)], 'next'));
    await press(C.show);
    expect(call.mock.calls[1]![0]).toBe('/api/v1/ideas/search');
    expect(sent(1)).toEqual({ filters: { room: ['kitchen'], style: ['japandi'] } });
    expect(host.querySelectorAll('img')).toHaveLength(1);
    expect(status()).toContain(C.count(1, true));

    answer(found([idea(2)]));
    await press(C.more);
    expect(sent(2)).toMatchObject({ cursor: 'next' });
    expect(host.querySelectorAll('img')).toHaveLength(2);

    // The results belonged to the filters that were there, so they go with a filter.
    await press('Remove Japandi');
    expect(host.querySelectorAll('img')).toHaveLength(0);
    await press('Remove Kitchen');
    expect(document.activeElement).toBe(named(C.show));
    expect(host.textContent).toContain(C.nothing);
    answer(found([idea(3)]));
    await press(C.show);
    expect(sent(3)).toEqual({ q: SAID });
  });

  it('says a simple search was used when Tatva AI did not read the words', async () => {
    answer({ ...PARSED, mode: 'words_only', reason: 'guest' });
    await describeIt();
    expect(status()).toContain(C.simple);
  });

  it('offers products when no idea matches', async () => {
    answer(PARSED);
    await describeIt();
    answer(found([]));
    await press(C.show);
    expect(status()).toContain(C.empty);
    expect(host.querySelector('a[href="/products/search"]')!.textContent).toBe(C.products);
  });

  it('PT-06: names the words of a budget band and offers a search that finds something', async () => {
    act(() => root.render(<DescribeSearch products={false} scoped />));
    const band = { kind: 'budget', slug: 'premium', label: 'Premium', source: 'synonym' };
    answer({
      ...PARSED,
      chips: [...PARSED.chips, band],
      scope_chips: [{ key: 'budget', value: 'premium', label: 'Premium', words: 'high end' }],
    });
    await describeIt();
    expect(sent(0)).toEqual({ q: SAID, surface: 'ideas', scope: 'ideas' });
    expect(host.querySelector('[data-chip="budget:premium"]')!.textContent).toContain(
      C.fromSaid('high end'),
    );
    answer(found([]));
    answer({ counts: [0, 4, 24, 1] });
    await press(C.show);
    await act(() => new Promise((r) => setTimeout(r, 0)));
    expect(call.mock.calls[2]![0]).toBe('/api/v1/ideas/search/counts');
    const { searches } = sent(2) as { searches: unknown[] };
    expect(searches).toHaveLength(4);
    const offers = buttons().filter((b) => / to see \d+ more$/.test(b.textContent));
    expect(offers.map((b) => b.textContent)).toEqual([
      'Remove Japandi to see 24 more',
      'Remove Teak to see 4 more',
      'Remove Premium to see 1 more',
    ]);
    // Taking one runs the very search that was counted.
    answer(found([idea(1)]));
    await press('Remove Japandi to see 24 more');
    expect(sent(3)).toEqual(searches[2]);
    expect(host.querySelectorAll('img')).toHaveLength(1);
  });

  it('PT-06: without the switch nothing is counted', async () => {
    answer(PARSED);
    await describeIt();
    answer(found([]));
    await press(C.show);
    expect(call).toHaveBeenCalledTimes(2);
  });

  it.each([
    [400, C.refused],
    [429, C.busy],
    [500, C.failed],
  ])('says what to do after a %s', async (code, words) => {
    answer({ error: { code: 'X', message: 'x', details: {}, request_id: 'r' } }, code);
    await describeIt();
    expect(status()).toBe(words);
    expect(named(C.show)).toBeUndefined();
  });

  it('says so when there is no connection', async () => {
    call.mockRejectedValueOnce(new TypeError('offline'));
    await describeIt();
    expect(status()).toBe(C.offline);
  });
});

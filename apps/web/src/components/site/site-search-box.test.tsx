import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import SearchPage from '@/app/site/search/page';
import { SEARCH_COPY } from '@/content/site/search';
import { siteFeaturesFrom, type SiteFeatures } from '@/lib/site-features';
import { suggestFor } from './SiteSearchBox';

const features = vi.hoisted(() => ({ searchSuggest: false, ideas: false, productSearch: false }));
vi.mock('@/lib/site-editorial', () => ({ requireEditorial: () => Promise.resolve(features) }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('@/lib/web-events', () => ({ webEvent: vi.fn() }));
vi.mock('next/headers', () => ({ cookies: () => Promise.resolve({ get: () => undefined }) }));
vi.mock('@/lib/public-api', () => ({
  publicOrigin: () => 'https://tatva.test',
  publicRead: () => Promise.resolve({ kind: 'gone' }),
  publicPost: () => Promise.resolve({ kind: 'gone' }),
}));

const call = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
const answer = (body: unknown, status = 200) =>
  call.mockResolvedValue(new Response(JSON.stringify(body), { status }));
beforeEach(() => vi.stubGlobal('fetch', call.mockReset()));
afterEach(() => vi.unstubAllGlobals());
const signal = new AbortController().signal;

describe('SMC-07 search suggestions on the website', () => {
  it('asks the word-list route with letters only, and a number is never sent', async () => {
    answer({
      data: [
        { kind: 'room', slug: 'living', label: 'Living room' },
        { kind: 'studio_category', slug: 'living', label: 'Living' },
      ],
    });
    expect(await suggestFor('liv', signal)).toEqual([
      { id: 'room:living', label: 'Living room' },
      { id: 'studio_category:living', label: 'Living' },
    ]);
    expect(call.mock.calls[0]![0]).toBe('/api/v1/studio/search/suggest?q=liv');
    expect(call.mock.calls[0]![1].signal).toBe(signal);
    call.mockClear();
    for (const typed of ['98123 45678', 'sofa @home', 'x'.repeat(41)])
      expect(await suggestFor(typed, signal)).toEqual([]);
    expect(call).not.toHaveBeenCalled();
  });

  it('a refusal or an answer it cannot read is no suggestions', async () => {
    answer({ error: {} }, 429);
    expect(await suggestFor('liv', signal)).toEqual([]);
    answer({ data: [{ label: 'x' }] });
    expect(await suggestFor('liv', signal)).toEqual([]);
  });

  const page = async () =>
    renderToStaticMarkup(await SearchPage({ searchParams: Promise.resolve({ q: 'pooja' }) }));

  it('the page keeps its plain form either way; the switch chooses the box', async () => {
    features.searchSuggest = false;
    const off = await page();
    expect(off).toContain(SEARCH_COPY.placeholder);
    expect(off).not.toContain(SEARCH_COPY.placeholderSuggest);
    features.searchSuggest = true;
    const on = await page();
    expect(on).toContain(SEARCH_COPY.placeholderSuggest);
    for (const html of [off, on]) {
      const form = /<form[^>]*>/.exec(html)![0];
      for (const part of ['action="/search"', 'method="get"', 'role="search"'])
        expect(form).toContain(part);
      const box = /<input[^>]*>/.exec(html)![0];
      for (const part of ['id="site-q"', 'name="q"', 'value="pooja"', 'maxLength="100"'])
        expect(box).toContain(part);
    }
  });

  it('follows its own switch and Ideas, and is off when the switches cannot be read', () => {
    const read = (flags: Record<string, { state: string }>): SiteFeatures =>
      siteFeaturesFrom({ flags }, {});
    const on = { state: 'on' };
    expect(read({ inspiration_feed: on, smc_search_suggest: on }).searchSuggest).toBe(true);
    expect(read({ inspiration_feed: on }).searchSuggest).toBe(false);
    expect(read({ smc_search_suggest: on }).searchSuggest).toBe(false);
    expect(siteFeaturesFrom(null, {}).searchSuggest).toBe(false);
  });
});

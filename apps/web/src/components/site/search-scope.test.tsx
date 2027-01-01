// @vitest-environment jsdom
import type { ReactElement } from 'react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import SearchPage from '@/app/site/search/page';
import { SEARCH_COPY as C } from '@/content/site/search';
import { carriedWords, carryWords, scopeFrom, scopeOfPath, searchHref } from '@/lib/search-scope';
import { siteFeaturesFrom } from '@/lib/site-features';
import { BoardsSearch } from './BoardsSearch';
import { ScopeLinks } from './ScopeLinks';
import { SearchCards } from './SearchCards';
import { SearchLink } from './SearchLink';
import { groupedSuggestions, SiteSearchBox } from './SiteSearchBox';

/** PT-06 (`mvx_search_v2`): the website's one search page, with a scope. */

const h = vi.hoisted(() => {
  const popular: { kind: string; data?: unknown } = { kind: 'gone' };
  return {
    features: Object.create(null) as Record<string, boolean>,
    member: false,
    popular,
    path: '/',
    push: vi.fn<(href: string) => void>(),
    post: vi.fn<(path: string, body: Record<string, unknown>) => Promise<unknown>>(),
  };
});
vi.mock('@/lib/site-editorial', () => ({ requireEditorial: () => Promise.resolve(h.features) }));
vi.mock('@/lib/web-events', () => ({ webEvent: vi.fn() }));
vi.mock('@/lib/signed-in', () => ({
  signedIn: () => Promise.resolve(h.member),
  visitorPost: (path: string, body: Record<string, unknown>) => h.post(path, body),
}));
vi.mock('@/lib/public-api', () => ({
  publicRead: () => Promise.resolve(h.popular),
  publicPost: (path: string, body: Record<string, unknown>) => h.post(path, body),
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: h.push }),
  usePathname: () => h.path,
}));
vi.mock('next/link', () => ({
  default: ({ prefetch: _p, ...rest }: { prefetch?: boolean; href: string }) => <a {...rest} />,
}));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const nothing = (meta: object = {}) => ({
  kind: 'ok',
  data: {
    data: [],
    next_cursor: null,
    meta: { interpreted: [], residual: '', result_count: 0, truncated: false, ...meta },
  },
});
const page = async (params: Record<string, string>) =>
  renderToStaticMarkup(await SearchPage({ searchParams: Promise.resolve(params) }));

describe('PT-06 FR-4: a sentence in the professionals scope', () => {
  const parsed = (over: object = {}) => ({
    kind: 'ok',
    data: {
      chips: [{ kind: 'trade', slug: 'carpenters', label: 'Carpenter', source: 'exact' }],
      not_understood: [
        { text: 'who', reason: 'unknown' },
        { text: 'hindi', reason: 'unknown' },
      ],
      mode: 'words_only',
      scope_chips: [
        { key: 'trade', value: 'carpenters', label: 'Carpenter' },
        { key: 'budget_band', value: '5_to_15l', label: '5 to 15 lakh', words: 'under 8 lakh' },
        { key: 'language', value: 'hi', label: 'Hindi' },
      ],
      scope_not_used: [],
      ...over,
    },
  });
  const found = {
    kind: 'ok',
    data: {
      data: [
        {
          id: id(7),
          slug: 'asha',
          display_name: 'Asha',
          business_name: null,
          primary_category: { id: id(8), slug: 'carpenters', name: 'Carpenter' },
          is_sample: true,
        },
      ],
      next_cursor: null,
      meta: null,
    },
  };
  const Q = 'carpenter who speaks hindi under 8 lakh';

  it('asks the directory with those filters, says what was read, and links to the same list', async () => {
    h.features.describeSearch = true;
    h.post.mockImplementation((path) =>
      Promise.resolve(path === '/search/parse' ? parsed() : found),
    );
    const html = await page({ q: Q, scope: 'professionals' });
    expect(h.post.mock.calls.map((c) => c[0])).toEqual([
      '/search/parse',
      '/professionals/directory',
    ]);
    const body = h.post.mock.calls[1]![1];
    expect(body).toMatchObject({
      category: 'carpenters',
      budget_band: '5_to_15l',
      languages: ['hi'],
    });
    expect(body).not.toHaveProperty('q');
    expect(html).toContain(
      'Searched for: Carpenter; 5 to 15 lakh rupees, from &quot;under 8 lakh&quot;; Hindi.',
    );
    expect(html).toContain('/professionals?budget=5_to_15l&amp;lang=hi&amp;trade=carpenters');
    expect(html).toContain('Asha');
  });

  it('keeps an unknown place as words to search for, and then offers no link that would drop it', async () => {
    h.features.describeSearch = true;
    h.post.mockImplementation((path) =>
      Promise.resolve(
        path === '/search/parse'
          ? parsed({ not_understood: [{ text: 'delhi', reason: 'unknown' }] })
          : found,
      ),
    );
    const html = await page({ q: Q, scope: 'professionals' });
    expect(h.post.mock.calls[1]![1]).toMatchObject({ q: 'delhi', category: 'carpenters' });
    expect(html).not.toContain('/professionals?budget');
  });

  it('with nobody found, offers the list without the filter that hides most', async () => {
    h.features.describeSearch = true;
    const none = {
      kind: 'ok',
      data: {
        data: [],
        next_cursor: null,
        meta: {
          result_count: 0,
          relax: [
            { filter: 'languages', count: 2 },
            { filter: 'category', count: 9 },
          ],
        },
      },
    };
    h.post.mockImplementation((path) =>
      Promise.resolve(path === '/search/parse' ? parsed() : none),
    );
    const html = await page({ q: Q, scope: 'professionals' });
    expect(html).toContain('href="/professionals?budget=5_to_15l&amp;lang=hi"');
    expect(html).toMatch(/Remove [^<]+ to see 9 more[^]*Remove [^<]+ to see 2 more/);
  });

  it('with nobody found and words left over, offers the list without those words', async () => {
    h.features.describeSearch = true;
    h.post.mockImplementation((path, body) =>
      Promise.resolve(
        path === '/search/parse'
          ? parsed({ not_understood: [{ text: 'delhi', reason: 'unknown' }] })
          : {
              kind: 'ok',
              data: {
                data: [],
                next_cursor: null,
                meta: { result_count: body.q ? 0 : 4, relax: [{ filter: 'category', count: 9 }] },
              },
            },
      ),
    );
    const html = await page({ q: Q, scope: 'professionals' });
    expect(html).toContain('Remove delhi to see 4 more');
    expect(html).not.toContain('to see 9 more');
  });

  it('searches for a name as typed, and never reads a sentence while that switch is off', async () => {
    h.features.describeSearch = true;
    h.post.mockImplementation((path) =>
      Promise.resolve(path === '/search/parse' ? parsed({ chips: [], scope_chips: [] }) : found),
    );
    await page({ q: 'asha rao', scope: 'professionals' });
    expect(h.post.mock.calls.at(-1)![0]).toBe('/professionals/search');
    h.post.mockClear();
    h.features.describeSearch = false;
    await page({ q: Q, scope: 'professionals' });
    expect(h.post.mock.calls.map((c) => c[0])).toEqual(['/professionals/search']);
  });
});

const call = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
let host: HTMLDivElement;
let root: Root;
const draw = (ui: ReactElement) => act(() => root.render(ui));
const settle = () => act(() => new Promise((r) => setTimeout(r, 0)));

beforeEach(() => {
  h.features = { ideas: true, searchV2: true, searchPros: true, boardCollab: true };
  h.member = false;
  h.popular = { kind: 'gone' };
  h.path = '/';
  h.push.mockReset();
  h.post.mockReset().mockResolvedValue(nothing());
  vi.stubGlobal('fetch', call.mockReset());
  carryWords('');
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe('the scope', () => {
  it('follows its own switches, and is absent while they are off', () => {
    const on = { state: 'on' };
    const read = (flags: Record<string, { state: string }>) => siteFeaturesFrom({ flags }, {});
    expect(read({ mvx_search_v2: on, mvx_directory_v2: on })).toMatchObject({
      searchV2: true,
      searchPros: true,
    });
    expect(read({ mvx_search_v2: on })).not.toHaveProperty('searchPros');
    expect(read({ mvx_directory_v2: on })).not.toHaveProperty('searchPros');
    expect(read({})).not.toHaveProperty('searchV2');
  });

  it('starts on the page search was opened from', () => {
    expect(scopeOfPath('/ideas/123')).toBe('ideas');
    expect(scopeOfPath('/professionals')).toBe('professionals');
    expect(scopeOfPath('/boards')).toBe('boards');
    expect(scopeOfPath('/ideas-we-like')).toBe('all');
    h.path = '/professionals/some-one';
    draw(<SearchLink />);
    expect(host.querySelector('a')!.getAttribute('href')).toBe('/search?scope=professionals');
    expect(host.querySelector('a')!.getAttribute('aria-label')).toBe('Search');
  });

  it('is only ever one this visitor may use', () => {
    expect(scopeFrom('boards', ['all', 'ideas'])).toBe('all');
    expect(scopeFrom(['ideas', 'boards'], ['all', 'ideas'])).toBe('all');
    expect(scopeFrom('ideas', ['all', 'ideas'])).toBe('ideas');
  });

  it('never puts the words of My boards in the address', () => {
    expect(searchHref('boards', 'our budget note')).toBe('/search?scope=boards');
    expect(searchHref('ideas', 'teak kitchen')).toBe('/search?q=teak+kitchen&scope=ideas');
    expect(searchHref('all')).toBe('/search');
  });

  it('a change of scope takes the words typed with it', () => {
    draw(
      <>
        <input id="box" defaultValue="oak" />
        <ScopeLinks scope="all" scopes={['all', 'ideas', 'boards']} q="" field="box" />
      </>,
    );
    const links = [...host.querySelectorAll('a')];
    expect(links.map((a) => a.textContent)).toEqual(['All', 'Ideas', 'My boards']);
    expect(links[0]!.getAttribute('aria-current')).toBe('page');
    act(() => links[1]!.click());
    expect(h.push).toHaveBeenLastCalledWith('/search?q=oak&scope=ideas');
    act(() => links[2]!.click());
    expect(h.push).toHaveBeenLastCalledWith('/search?scope=boards');
    expect(carriedWords()).toBe('oak');
  });

  it('words typed for My boards stay out of the address, and are not kept for a later visit', () => {
    draw(
      <>
        <input id="box" defaultValue="our budget note" />
        <ScopeLinks scope="boards" scopes={['all', 'ideas', 'boards']} q="" field="box" />
      </>,
    );
    const links = [...host.querySelectorAll('a')];
    act(() => links[1]!.click());
    expect(h.push).toHaveBeenLastCalledWith('/search?scope=ideas');
    act(() => links[2]!.click());
    expect(carriedWords()).toBe('');
  });
});

describe('the search page', () => {
  it('is as it was while the switch is off, whatever the address says', async () => {
    h.features = { ideas: true };
    const html = await page({ q: 'teak', scope: 'ideas' });
    expect(html).not.toContain(C.scope.label);
    expect(html).not.toContain('name="scope"');
    expect(h.post.mock.calls.map((c) => c[0]).sort()).toEqual([
      '/professionals/search',
      '/studio/search',
    ]);
  });

  it('a scope searches that one thing and stays on the next search', async () => {
    const html = await page({ q: 'teak', scope: 'ideas' });
    expect(h.post.mock.calls.map((c) => c[0]).sort()).toEqual(['/ideas/search', '/studio/search']);
    expect(html).toContain('<input type="hidden" name="scope" value="ideas"/>');
    h.post.mockClear();
    await page({ q: 'teak', scope: 'professionals' });
    expect(h.post.mock.calls.map((c) => c[0])).toEqual(['/professionals/search']);
  });

  it('a design shows its picture, and says when it is a sample', async () => {
    const design = (n: number, seed: boolean) => ({
      id: id(n),
      title: `Teak kitchen ${n}`,
      category: { slug: 'modular-kitchens', name: 'Modular kitchens' },
      is_seed: seed,
      idea: {
        id: id(n + 100),
        is_sample: false,
        image: {
          display: `/big-${n}.jpg`,
          w400: n === 1 ? '/small-1.jpg' : null,
          alt: `Room ${n}`,
        },
      },
    });
    h.post.mockImplementation((path) =>
      Promise.resolve({
        ...nothing(),
        data: {
          ...nothing().data,
          data: path === '/studio/search' ? [design(1, true), design(2, false)] : [],
        },
      }),
    );
    const html = await page({ q: 'teak', scope: 'ideas' });
    expect(html).toContain('src="/small-1.jpg" alt="Room 1"');
    expect(html).toContain('src="/big-2.jpg" alt="Room 2"');
    expect(html).toContain(`href="/ideas/${id(101)}"`);
    expect(html.split(C.sample)).toHaveLength(2);
  });

  it('finds the photos on the Ideas page, and does not list one twice as a design', async () => {
    const image = (n: number) => ({ display: `/idea-${n}.jpg`, w400: null, alt: `Idea ${n}` });
    const idea = (n: number) => ({
      id: id(n),
      project_title: `Warm family home ${n}`,
      professional: { display_name: 'Ravi Builder' },
      image: image(n),
      is_sample: false,
    });
    const design = {
      id: id(50),
      title: 'The same photo as a design',
      category: { slug: 'living', name: 'Living' },
      is_seed: false,
      idea: { id: id(1), is_sample: false, image: image(1) },
    };
    h.post.mockImplementation((path) =>
      Promise.resolve({
        ...nothing(),
        data: {
          ...nothing().data,
          data: path === '/studio/search' ? [design] : [idea(1), idea(2)],
        },
      }),
    );
    const html = await page({ q: 'warm family', scope: 'ideas' });
    expect(html).toContain('data-group="ideas"');
    expect(html).toContain('Warm family home 2');
    expect(html.split(`href="/ideas/${id(1)}"`)).toHaveLength(2);
    expect(html).not.toContain('The same photo as a design');
  });

  it('a professional who is a sample is found, and says so', async () => {
    const pro = (n: number, sample: boolean) => ({
      id: id(n),
      slug: `pro-${n}`,
      display_name: `Teak Studio ${n}`,
      business_name: null,
      primary_category: { slug: 'carpenter', name: 'Carpenter' },
      is_sample: sample,
    });
    h.post.mockResolvedValue({
      ...nothing(),
      data: { ...nothing().data, data: [pro(1, true), pro(2, false)] },
    });
    const html = await page({ q: 'teak', scope: 'professionals' });
    expect(html).toContain('Teak Studio 1');
    expect(html).toContain('Teak Studio 2');
    expect(html.split(C.sample)).toHaveLength(2);
  });

  it('a product keeps its photo credit, and one without a photo says so', () => {
    const hit = { id: id(1), title: 'Oak chair', meta: 'Maker', href: '/products/1' };
    draw(
      <SearchCards
        hits={[
          { ...hit, picture: { src: '/chair.jpg', alt: 'Chair', credit: 'Photo: Maker' } },
          { ...hit, id: id(2), picture: null },
        ]}
      />,
    );
    const [first, second] = [...host.querySelectorAll('li')];
    expect(first!.textContent).toContain('Photo: Maker');
    expect(second!.querySelector('img')).toBeNull();
    expect(second!.textContent).toContain(C.noPicture);
  });

  it('offers popular rooms and styles where they find something, not among professionals', async () => {
    h.popular = {
      kind: 'ok',
      data: { data: [{ kind: 'room', slug: 'pooja', label: 'Pooja room' }] },
    };
    expect(await page({ q: 'zzzz', scope: 'ideas' })).toContain('Pooja room');
    expect(await page({ q: 'zzzz', scope: 'professionals' })).not.toContain('Pooja room');
  });

  it('offers My boards to a signed-in member only', async () => {
    expect(await page({ scope: 'boards' })).not.toContain(C.scope.names.boards);
    h.member = true;
    const html = await page({ scope: 'boards', q: 'secret note' });
    expect(html).toContain(C.boards.placeholder);
    expect(html).not.toContain('secret note');
    expect(h.post).not.toHaveBeenCalled();
  });

  it('with nothing found, offers the search without one of its filters', async () => {
    const chip = (label: string) => ({ kind: 'room', slug: label.toLowerCase(), label });
    h.post.mockImplementation((_path, body) =>
      Promise.resolve(
        body.count_only
          ? nothing({ result_count: body.q === 'zz Teak' ? 24 : 0 })
          : nothing({ interpreted: [chip('Pooja'), chip('Teak')], residual: 'zz' }),
      ),
    );
    const html = await page({ q: 'pooja teak zz', scope: 'ideas' });
    expect(html).toContain('Remove Pooja to see 24 more');
    expect(html).toContain('href="/search?q=zz+Teak&amp;scope=ideas"');
    expect(html).not.toContain('Remove Teak');
  });
});

describe('My boards', () => {
  const found = {
    data: [
      {
        board_id: id(1),
        board_name: 'Kitchen ideas',
        shared: true,
        name_matched: false,
        total_items: 3,
        items: [{ item_id: id(2), kind: 'idea', matched: 'note', text: 'teak above the sink' }],
      },
    ],
  };
  const answer = (body: unknown, status = 200) =>
    call.mockResolvedValueOnce(new Response(JSON.stringify(body), { status }));

  it('searches at once for the words brought along, in the body', async () => {
    carryWords('teak');
    answer(found);
    draw(<BoardsSearch />);
    await settle();
    expect(call.mock.calls[0]![0]).toBe('/api/v1/boards/search');
    expect(JSON.parse(call.mock.calls[0]![1].body as string)).toEqual({ q: 'teak' });
    expect(host.querySelector(`a[href="/boards/${id(1)}"]`)!.textContent).toBe('Kitchen ideas');
    for (const words of ['3 matches, shared with you', 'Note: teak above the sink', 'and 2 more'])
      expect(host.textContent).toContain(words);
  });

  it('says nothing matched, and a failure can be tried again', async () => {
    draw(<BoardsSearch />);
    expect(host.textContent).toContain(C.boards.prompt);
    expect(call).not.toHaveBeenCalled();
    const box = host.querySelector('input')!;
    box.value = 'teak';
    answer({}, 500);
    act(() => box.form!.requestSubmit());
    await settle();
    expect(host.querySelector('[role=status]')!.textContent).toBe(C.boards.failed);
    answer({ data: [] });
    const retry = [...host.querySelectorAll('button')].find(
      (b) => b.textContent === C.boards.retry,
    );
    act(() => retry!.click());
    await settle();
    expect(host.querySelector('[role=status]')!.textContent).toBe(C.boards.empty('teak'));
  });
});

describe('suggestions with a scope', () => {
  const list = {
    data: [
      { kind: 'trade', slug: 'painters', label: 'Painters' },
      { kind: 'room', slug: 'pooja', label: 'Pooja room' },
      { kind: 'style', slug: 'pop', label: 'Pop' },
    ],
    cities: [{ slug: 'pune', label: 'Pune' }],
  };
  const signal = new AbortController().signal;

  it('come in groups, cities last, and only what the scope can use', async () => {
    call.mockImplementation(() => Promise.resolve(new Response(JSON.stringify(list))));
    const ideas = await groupedSuggestions('ideas')('po', signal);
    expect(call.mock.calls[0]![0]).toBe('/api/v1/studio/search/suggest?q=po&scope=ideas');
    expect(ideas.map((o) => [o.group, o.label])).toEqual([
      ['Rooms', 'Pooja room'],
      ['Styles', 'Pop'],
      ['Professionals', 'Painters'],
      ['Cities', 'Pune'],
    ]);
    const pros = await groupedSuggestions('professionals')('po', signal);
    expect(pros.map((o) => o.label)).toEqual(['Pop', 'Painters']);
  });

  it('choosing a city opens its ideas instead of searching for its name', async () => {
    call.mockImplementation(() => Promise.resolve(new Response(JSON.stringify(list))));
    const sent = vi.fn((e: Event) => e.preventDefault());
    draw(
      <form>
        <SiteSearchBox id="q" defaultValue="" maxLength={100} scope="ideas" />
      </form>,
    );
    host.querySelector('form')!.addEventListener('submit', sent);
    const box = host.querySelector('input')!;
    act(() => {
      Reflect.set(HTMLInputElement.prototype, 'value', 'pu', box);
      box.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(() => new Promise((r) => setTimeout(r, 260)));
    const options = [...host.querySelectorAll<HTMLElement>('[role=option]')];
    expect(options.at(-1)!.textContent).toBe('Pune');
    act(() => options.at(-1)!.click());
    expect(h.push).toHaveBeenCalledExactlyOnceWith('/ideas?city=pune');
    expect(sent).not.toHaveBeenCalled();
  });
});

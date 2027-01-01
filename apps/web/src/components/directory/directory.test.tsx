// @vitest-environment jsdom
import { CLIENT_FEATURE, HEADER } from '@tatva/contracts';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Init = { method?: string; body?: unknown };
type Call = [path: string, schema?: unknown, init?: Init];
const mockFetch = vi.fn<(...a: Call) => Promise<unknown>>();
const push = vi.fn();
const forget = vi.fn<(q: string) => void>();
vi.mock('@/lib/member-api', () => ({ memberFetch: (...a: Call) => mockFetch(...a) }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));
vi.mock('@/app/site/professionals/actions', () => ({
  forgetPincode: (q: string) => forget(q),
}));
import { AddToShortlist } from './AddToShortlist';
import { LookRequest } from './LookRequest';
import { LookView } from './LookView';
import { MemberDirectory } from './MemberDirectory';
import { MemberLook } from './MemberLook';
import { MemberShortlist } from './MemberShortlist';
import { SavedProfessionals } from './SavedProfessionals';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const PRO = '00000000-0000-4000-8000-000000000001';
const HOME = '00000000-0000-4000-8000-000000000002';
const ok = (data: unknown = undefined) => ({ ok: true, status: 200, data });
const refused = (code: string, status = 409) => ({ ok: false, status, code });
const home = (role: string) => ({ id: HOME, name: 'Our flat', role, invite_id: null });
const card = {
  id: PRO,
  slug: 'rohit-bansal',
  display_name: 'Rohit Bansal',
  business_name: null,
  primary_category: { id: HOME, slug: 'interior-designers', name: 'Interior designers' },
  localities: [],
  cover: null,
  years_experience: null,
  published_project_count: 0,
  first_reply_median_s: null,
};

let root: Root | null = null;
let box: HTMLElement;
const settle = (step: () => void) =>
  act(async () => {
    step();
    await new Promise((r) => setTimeout(r, 0));
  });
const show = async (el: React.ReactElement) => {
  box = document.createElement('div');
  document.body.appendChild(box);
  root = createRoot(box);
  await settle(() => root!.render(el));
};
const button = (words: string) =>
  [...box.querySelectorAll('button')].find((b) => b.textContent?.trim() === words);
const click = (words: string) => settle(() => button(words)!.click());
/** Answers by the start of the path; anything else is refused. */
const answer = (routes: Record<string, (init?: Init) => unknown>) =>
  mockFetch.mockImplementation((path, _schema, init) => {
    const hit = Object.keys(routes).find((k) => path.startsWith(k));
    return Promise.resolve(hit ? routes[hit]!(init) : refused('NOT_FOUND', 404));
  });
const calls = (method: string) =>
  mockFetch.mock.calls.filter((c) => c[2]?.method === method).map((c) => c[0]);

beforeEach(() => {
  mockFetch.mockReset();
  push.mockReset();
  forget.mockReset();
  window.history.replaceState(null, '', '/professionals');
});
afterEach(async () => {
  await settle(() => root?.unmount());
  box.remove();
});

describe('AddToShortlist', () => {
  it('adds to the project the member can edit, and Undo takes it off the same list', async () => {
    answer({
      '/me/projects': () => ok({ data: [{ ...home('viewer'), id: PRO }, home('owner')] }),
      '/home-projects/': () => ok(),
    });
    await show(<AddToShortlist professionalId={PRO} name="Rohit" />);
    await click('Add to shortlist');
    expect(calls('PUT')).toEqual([`/home-projects/${HOME}/shortlist/${PRO}`]);
    expect(box.textContent).toContain('Added to the shortlist for Our flat.');
    await click('Undo');
    expect(calls('DELETE')).toEqual([`/home-projects/${HOME}/shortlist/${PRO}`]);
    expect(button('Add to shortlist')).toBeTruthy();
  });

  it('keeps the professional in saved when there is no project to edit', async () => {
    answer({
      '/me/projects': () => ok({ data: [home('viewer')] }),
      '/me/saved-professionals/': () => ok(),
    });
    await show(<AddToShortlist professionalId={PRO} name="Rohit" />);
    await click('Add to shortlist');
    expect(calls('PUT')).toEqual([`/me/saved-professionals/${PRO}`]);
  });

  it('says a full list is full and offers no Undo', async () => {
    answer({
      '/me/projects': () => ok({ data: [home('owner')] }),
      '/home-projects/': () => refused('LIMIT_REACHED'),
    });
    await show(<AddToShortlist professionalId={PRO} name="Rohit" />);
    await click('Add to shortlist');
    expect(box.textContent).toContain('Remove someone to add another');
    expect(button('Undo')).toBeUndefined();
  });
});

describe('MemberDirectory', () => {
  const meta = (relax: object[]) => ({
    ordering_explained: '',
    filter_lines: [],
    result_count: 0,
    relax,
    rating_filter: false,
    match_saved: false,
    capabilities: [],
  });
  const some = (relax: object[]) => () =>
    ok({ data: [card], next_cursor: null, meta: { ...meta(relax), result_count: 1 } });
  const empty = (relax: object[]) => () => ok({ data: [], next_cursor: null, meta: meta(relax) });
  const props = { savedOn: false, shortlistOn: false };

  it("drops one of the page's filters from its address and keeps the others", async () => {
    window.history.replaceState(null, '', '/professionals?budget=5_to_15l&lang=hi');
    answer({ '/professionals/directory': empty([{ filter: 'budget_band', count: 12 }]) });
    await show(
      <MemberDirectory
        {...props}
        request={{ limit: 24, budget_band: '5_to_15l', languages: ['hi'] }}
      />,
    );
    await click('Remove budget to see 12 more');
    expect(push).toHaveBeenCalledWith('/professionals?lang=hi');
  });

  it('forgets a held pincode without ever putting it in an address', async () => {
    window.history.replaceState(null, '', '/professionals?lang=hi');
    answer({ '/professionals/directory': empty([{ filter: 'pincode', count: 3 }]) });
    await show(
      <MemberDirectory {...props} request={{ limit: 24, languages: ['hi'], pincode: '560034' }} />,
    );
    await click('Remove pincode to see 3 more');
    expect(forget).toHaveBeenCalledWith('lang=hi');
    expect(push).not.toHaveBeenCalled();
    expect(mockFetch.mock.calls.some((c) => String(c[0]).includes('560034'))).toBe(false);
  });

  it('offers what each filter hides while some still match, counting only the ones not shown', async () => {
    window.history.replaceState(null, '', '/professionals?budget=5_to_15l');
    answer({ '/professionals/directory': some([{ filter: 'budget_band', count: 6 }]) });
    await show(<MemberDirectory {...props} request={{ limit: 24, budget_band: '5_to_15l' }} />);
    expect(box.textContent).toContain('Rohit Bansal');
    await click('Remove budget to see 5 more');
    expect(push).toHaveBeenCalledWith('/professionals?');
  });

  it("saves a search for one of the member's own projects and says which", async () => {
    let saved: object[] = [];
    answer({
      '/me/projects': () =>
        ok({ data: [home('owner'), { ...home('editor'), id: PRO, name: 'Shared' }] }),
      '/me/saved-searches': (init) => {
        if (init?.method === 'POST')
          saved = [
            {
              id: PRO,
              name: 'Kitchens',
              query: {},
              created_at: '2026-12-27T00:00:00.000Z',
              home_project: { id: HOME, name: 'Our flat' },
            },
          ];
        return ok({ limit: 10, searches: saved });
      },
      '/professionals/directory': some([]),
    });
    await show(<MemberDirectory {...props} savedOn request={{ limit: 24 }} />);
    const pick = box.querySelector('select')!;
    expect([...pick.options].map((o) => o.text)).toEqual(['No project', 'Our flat']);
    const type = (el: HTMLInputElement | HTMLSelectElement, value: string, event: string) =>
      settle(() => {
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')!.set!.call(el, value);
        el.dispatchEvent(new Event(event, { bubbles: true }));
      });
    await type(pick, HOME, 'change');
    await type(box.querySelector('input:not([type=checkbox])')!, 'Kitchens', 'input');
    await click('Save search');
    const post = mockFetch.mock.calls.find(
      (c) => c[2]?.method === 'POST' && c[0] === '/me/saved-searches',
    )!;
    expect(post[2]!.body).toMatchObject({ name: 'Kitchens', home_project_id: HOME });
    expect(button('Kitchens (for Our flat)')).toBeTruthy();
    expect(mockFetch.mock.calls.some((c) => c[0] === '/me/saved-searches?include=project')).toBe(
      true,
    );
  });

  it('drops a filter of a saved search from the list only', async () => {
    answer({
      '/me/saved-searches': () =>
        ok({
          limit: 10,
          searches: [
            {
              id: HOME,
              name: 'Kitchens',
              query: { min_rating: 4, include_new: true, languages: ['hi'] },
              created_at: '2026-12-22T00:00:00.000Z',
            },
          ],
        }),
      '/professionals/directory': empty([{ filter: 'min_rating', count: 5 }]),
    });
    await show(<MemberDirectory {...props} savedOn request={{ limit: 24 }} />);
    await click('Kitchens');
    await click('Remove rating to see 5 more');
    expect(push).not.toHaveBeenCalled();
    const last = mockFetch.mock.calls.filter((c) => c[0] === '/professionals/directory').at(-1)!;
    expect(last[2]!.body).toEqual({ limit: 24, languages: ['hi'] });
  });
});

describe('MemberLook', () => {
  it('asks again for the city chosen and shows each recorded reason', async () => {
    answer({
      '/professionals/for-look': () =>
        ok({
          results: [{ card, reasons: ['Works in Indore'], photos: [] }],
          total: 1,
          next_offset: null,
          cities: [{ slug: 'indore', name: 'Indore' }],
          look_image: {
            image_id: PRO,
            image: { file_id: PRO, url: '/img/x', width: 4, height: 3, alt: 'A kitchen' },
          },
          applied: {
            trade: { slug: 'interior-designers', name: 'Interior designers' },
            city: null,
            styles: [],
            budget_band: null,
          },
          unmatched: [],
          widened: { cities: [{ slug: 'dewas', name: 'Dewas' }] },
          sorted_by: 'Sorted by: style match.',
          ranking_version: 1,
        }),
    });
    await show(
      <MemberLook
        query={{ portfolio_image_id: PRO }}
        source="idea"
        shortlistOn={false}
        consultationOn
      />,
    );
    expect(box.textContent).toContain('Works in Indore');
    // The server names nearby cities only to a page that says it reads them.
    expect(mockFetch.mock.calls[0]![2]).toMatchObject({
      headers: { [HEADER.clientFeatures]: CLIENT_FEATURE.lookNearby },
    });
    // FR-8: the exact line, and only together with the cities that were added.
    expect(box.textContent).toContain(
      'Few professionals match yet. We widened the search to nearby cities. Added: Dewas.',
    );
    expect(button('Add to shortlist')).toBeUndefined();
    const consult = [...box.querySelectorAll('a')].find(
      (a) => a.textContent === 'Request a consultation',
    );
    expect(consult?.getAttribute('href')).toBe(
      `/professionals/rohit-bansal/enquire?look=idea&image=${PRO}`,
    );
    await click('Indore');
    expect(mockFetch.mock.calls.at(-1)![2]!.body).toEqual({
      portfolio_image_id: PRO,
      city: 'indore',
    });
  });
});

describe('Tell us what you need (INT-03 FR-8)', () => {
  const none = {
    results: [],
    total: 0,
    next_offset: null,
    cities: [],
    look_image: null,
    applied: {
      trade: { slug: 'interior-designers', name: 'Interior designers' },
      city: { slug: 'indore', name: 'Indore' },
      styles: [{ id: HOME, name: 'Warm' }],
      budget_band: '5_to_15l' as const,
    },
    unmatched: [],
    sorted_by: 'Sorted by: style match.',
    ranking_version: 1 as const,
  };
  const sends = () => mockFetch.mock.calls.filter((c) => c[0] === '/discovery/look-requests');
  const type = (words: string) =>
    settle(() => {
      const area = box.querySelector('textarea')!;
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(
        area,
        words,
      );
      area.dispatchEvent(new Event('input', { bubbles: true }));
    });
  beforeEach(() => {
    HTMLDialogElement.prototype.showModal = function () {
      this.open = true;
    };
    HTMLDialogElement.prototype.close = function () {
      this.open = false;
    };
  });

  it('shows what is sent, keeps the note when refused, retries with one key, then thanks', async () => {
    let answers: unknown[] = [refused('BLOCKED_TEXT', 422), refused('X', 500), ok({ id: PRO })];
    answer({
      '/professionals/for-look': () => ok(none),
      '/discovery/look-requests': () => {
        const [next, ...rest] = answers;
        answers = rest;
        return next;
      },
    });
    await show(
      <MemberLook
        query={{ portfolio_image_id: PRO }}
        source="idea"
        shortlistOn={false}
        consultationOn={false}
      />,
    );
    await click('Tell us what you need');
    expect(box.querySelector('dialog')!.open).toBe(true);
    for (const words of [
      'No professional is contacted',
      'Looks: Warm',
      'Budget: 5 to 15 lakh rupees',
      'City: Indore',
    ])
      expect(box.textContent).toContain(words);
    await type('Call 98100 12345');
    await click('Send');
    expect(box.textContent).toContain('Remove phone numbers, emails and links from your note.');
    await type('A calm bedroom');
    await click('Send');
    expect(box.textContent).toContain('We could not send this. Try again.');
    expect(box.querySelector('textarea')!.value).toBe('A calm bedroom');
    await click('Send');
    const keys = sends().map(
      (c) => (c[2] as unknown as { headers: Record<string, string> }).headers['idempotency-key'],
    );
    expect(keys).toHaveLength(3);
    // The same words are the same request; changed words are a new one.
    expect(keys[1]).toBe(keys[2]);
    expect(keys[0]).not.toBe(keys[1]);
    expect(sends().at(-1)![2]!.body).toEqual({
      style_ids: [HOME],
      trade: 'interior-designers',
      budget_band: '5_to_15l',
      city: 'indore',
      note: 'A calm bedroom',
    });
    expect(box.querySelector('[role="status"]')!.textContent).toBe(
      'Sent. Tatva staff will look for someone who fits. This is not a booking.',
    );
    expect(button('Tell us what you need')).toBeUndefined();
  });

  it('sends nothing offline, or when there is nothing to say', async () => {
    answer({});
    const applied = { ...none.applied, city: null, styles: [], budget_band: null };
    await show(<LookRequest applied={applied} />);
    await click('Tell us what you need');
    // The note is the whole request here, so it is not called optional.
    expect(box.textContent).not.toContain('optional');
    await click('Send');
    expect(box.textContent).toContain('Write a short note first');
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    await settle(() => window.dispatchEvent(new Event('offline')));
    expect(box.textContent).toContain('You are offline. Connect to send this.');
    await type('A calm bedroom');
    await click('Send');
    expect(sends()).toHaveLength(0);
    online.mockRestore();
  });

  it('is offered only when nobody fits', async () => {
    const view = (results: object[]) => (
      <LookView
        data={{ ...none, total: results.length }}
        results={results as never}
        cityPicker={null}
        more={null}
        need={<p>NEED</p>}
      />
    );
    await show(view([{ card, reasons: ['Works in Indore'], photos: [] }]));
    expect(box.textContent).not.toContain('NEED');
    await settle(() => root!.render(view([])));
    expect(box.textContent).toContain('NEED');
  });
});

describe('Saved professionals and the shortlist page', () => {
  const entry = {
    professional_id: PRO,
    available: true,
    slug: 'rohit-bansal',
    display_name: 'Rohit Bansal',
    business_name: null,
    trade: 'Interior designers',
    note: null,
    added_at: '2026-12-22T00:00:00.000Z',
  };
  const list = (entries: object[]) => () => ok({ entries, limit: 10, can_edit: true });

  it('removes a saved professional, and Undo keeps them again', async () => {
    let kept: object[] = [entry];
    answer({
      '/me/saved-professionals': (init) => {
        if (init?.method === 'DELETE') kept = [];
        if (init?.method === 'PUT') kept = [entry];
        return list(kept)();
      },
    });
    await show(<SavedProfessionals />);
    expect(box.textContent).toMatch(
      /move into your next project\. People you invite to it can see them/,
    );
    await click('Remove');
    expect(box.querySelectorAll('li')).toHaveLength(0);
    await click('Undo');
    expect(box.textContent).toContain('Rohit Bansal');
  });

  it('shows the saved list when there is no project, and never one held as a professional', async () => {
    answer({
      '/me/projects': () => ok({ data: [home('professional')] }),
      '/me/saved-professionals': list([entry]),
    });
    await show(<MemberShortlist />);
    expect(box.textContent).toContain('Saved professionals');
    expect(mockFetch.mock.calls.some((c) => String(c[0]).startsWith('/home-projects/'))).toBe(
      false,
    );
  });

  it('opens the project "Add to shortlist" adds to', async () => {
    answer({
      '/me/projects': () => ok({ data: [{ ...home('viewer'), id: PRO }, home('editor')] }),
      '/me/saved-professionals': list([]),
      '/home-projects/': list([entry]),
    });
    await show(<MemberShortlist />);
    expect(mockFetch.mock.calls.map((c) => c[0])).toContain(`/home-projects/${HOME}/shortlist`);
    expect(box.querySelector('select')!.value).toBe(HOME);
  });
});

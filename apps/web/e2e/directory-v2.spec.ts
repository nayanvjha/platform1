import { expect, test, type Page, type Route } from '@playwright/test';

/**
 * HZ-06 and HZ-08 (web): a signed-in member filters the directory, saves the search, shortlists two
 * professionals, undoes one, and compares two. The switches and the member shell come from the stub
 * (DIRECTORY_E2E=on); the list, saved searches and shortlist are kept by this test (the rules are in
 * apps/api/test). TEST FIXTURES only; nobody real is listed.
 */
test.skip(process.env.DIRECTORY_E2E !== 'on', 'DIRECTORY_E2E=on only');

const id = (n: number) => `00000000-0000-4000-8000-0000000e${String(n).padStart(4, '0')}`;
const AT = '2026-12-10T05:00:00.000Z';
const PINCODE = '560034';
const trade = { id: id(90), slug: 'interior-designers', name: 'Interior designers' };
const people = [
  // Asha has a measured first reply; Ravi has too few replies for one (HZ-06 FR-5).
  { id: id(1), slug: 'test-asha', display_name: 'TEST Asha', first_reply_median_s: 3 * 3600 },
  { id: id(2), slug: 'test-ravi', display_name: 'TEST Ravi', first_reply_median_s: null },
];
const card = (p: (typeof people)[number]) => ({
  ...p,
  business_name: null,
  primary_category: trade,
  categories: [trade],
  localities: [],
  years_experience: 8,
  cover: null,
  verified_at: AT,
  is_sample: false,
  why: ['Speaks Hindi'],
  price_from_paise: null,
  price_basis: null,
  reply_hours: null,
  rating_avg: null,
  review_count: null,
});
const json = (route: Route, status: number, body: unknown) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

type Body = Record<string, unknown>;
/** The member's side of the API, in memory. */
async function serve(page: Page) {
  const seen: Body[] = [];
  const addresses: string[] = [];
  const searches: Body[] = [];
  const listed: string[] = [];
  page.on('request', (r) => addresses.push(r.url()));
  page.on('framenavigated', (f) => addresses.push(f.url()));
  const entries = () => ({
    entries: listed.map((pid) => {
      const p = people.find((x) => x.id === pid)!;
      return {
        professional_id: pid,
        available: true,
        slug: p.slug,
        display_name: p.display_name,
        business_name: null,
        trade: trade.name,
        note: null,
        added_at: AT,
      };
    }),
    limit: 10,
    can_edit: true,
  });
  await page.route('**/api/v1/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname.replace('/api/v1', '');
    const method = req.method();
    if (path === '/professionals/directory') {
      const body = req.postDataJSON() as Body;
      seen.push(body);
      const none = body.responds_within === 24;
      return json(route, 200, {
        data: none ? [] : people.map(card),
        next_cursor: null,
        meta: {
          ordering_explained: 'No one pays to appear higher.',
          filter_lines: [],
          result_count: none ? 0 : people.length,
          relax: none ? [{ filter: 'responds_within', count: people.length }] : [],
          rating_filter: false,
          match_saved: false,
          capabilities: ['directory_v2'],
        },
      });
    }
    if (path === '/professionals/badges/cards') return json(route, 200, { items: [] });
    if (path === '/me/saved-searches' && method === 'POST') {
      const made = { ...(req.postDataJSON() as Body), id: id(50), created_at: AT };
      searches.push(made);
      return json(route, 201, made);
    }
    if (path === '/me/saved-searches') return json(route, 200, { searches, limit: 10 });
    if (path === '/me/saved-professionals')
      return json(route, 200, { entries: [], limit: 10, can_edit: true });
    if (path.endsWith('/shortlist/compare'))
      return json(route, 200, {
        columns: url.searchParams
          .get('ids')!
          .split(',')
          .map((pid, i) => ({
            professional_id: pid,
            available: true,
            slug: people.find((x) => x.id === pid)!.slug,
            display_name: people.find((x) => x.id === pid)!.display_name,
            business_name: null,
            trade: trade.name,
            areas: [],
            budget_bands: ['5_to_15l'],
            languages: ['hi'],
            years_experience: 8 + i,
            first_reply_median_s: null,
            verified_claims: [],
            published_projects: 2,
            completed_jobs: 0,
            rating_avg: null,
            review_count: null,
            price_from_paise: null,
            price_basis: null,
            note: null,
          })),
        can_edit: true,
      });
    const one = /^\/home-projects\/[^/]+\/shortlist\/([^/]+)$/.exec(path)?.[1];
    if (one) {
      const at = listed.indexOf(one);
      if (method === 'DELETE') {
        if (at >= 0) listed.splice(at, 1);
        return route.fulfill({ status: 204 });
      }
      if (at < 0) listed.push(one);
      return json(route, 200, entries());
    }
    if (/^\/home-projects\/[^/]+\/shortlist$/.test(path)) return json(route, 200, entries());
    const r = await route.fetch({ url: `http://127.0.0.1:4100${url.pathname}${url.search}` });
    return route.fulfill({ response: r });
  });
  return { seen, addresses, listed };
}

test.beforeEach(async ({ context }) => {
  await context.addCookies([
    {
      name: '__Host-tatva_member',
      value: 'e2e-spine',
      domain: 'localhost',
      path: '/',
      secure: true,
      httpOnly: true,
      sameSite: 'Lax',
    },
  ]);
});

test('filters, a saved search, the shortlist with undo, and compare', async ({ page }) => {
  const api = await serve(page);
  await page.goto('http://localhost:3000/professionals');
  const filters = page.getByRole('form', { name: 'Filters' });

  // Filters: the address keeps them, except the pincode, which only ever travels in a body.
  await filters.getByLabel('Budget').selectOption('5_to_15l');
  await filters.getByRole('checkbox', { name: 'Hindi' }).check();
  await filters.getByLabel('Replies').selectOption('24');
  await filters.getByLabel(/^Your pincode/).fill(PINCODE);
  await filters.getByRole('button', { name: 'Show professionals' }).click();
  await page.waitForURL(/budget=5_to_15l/);
  await expect
    .poll(() => api.seen.at(-1))
    .toMatchObject({
      budget_band: '5_to_15l',
      languages: ['hi'],
      responds_within: 24,
      pincode: PINCODE,
    });

  // Nothing matches: one filter is offered to drop, and dropping it shows people.
  await page.getByRole('button', { name: 'Remove reply time to see 2 more' }).click();
  const list = page.getByTestId('professionals-list');
  await expect(list.getByText('TEST Asha')).toBeVisible();
  // The reply time is on the card that has one, and nothing stands in for it on the other.
  await expect(list.getByText('TEST Ravi')).toBeVisible();
  await expect(list.getByText('Usually replies in 3 hours')).toHaveCount(1);
  await expect(list.getByText(/replies in/)).toHaveCount(1);
  expect(page.url()).toContain('budget=5_to_15l');
  expect(page.url()).not.toContain('replies');

  // A saved search is named and offered again.
  await page.getByLabel('Name for this search').fill('Hindi, mid budget');
  await page.getByRole('button', { name: 'Save search' }).click();
  await expect(page.getByRole('button', { name: 'Hindi, mid budget', exact: true })).toBeVisible();

  // Shortlist: add, undo, add again.
  const add = (who: string) => page.getByRole('button', { name: `Add ${who} to your shortlist` });
  await add('TEST Asha').click();
  await expect.poll(() => api.listed).toEqual([people[0]!.id]);
  await page.getByRole('button', { name: 'Undo adding TEST Asha' }).click();
  await expect.poll(() => api.listed).toEqual([]);
  await add('TEST Asha').click();
  await add('TEST Ravi').click();
  await expect.poll(() => api.listed).toEqual(people.map((p) => p.id));

  // Compare the two from the shortlist page: facts side by side, no winner.
  await page.getByRole('link', { name: 'View shortlist' }).first().click();
  await expect(page.getByRole('heading', { name: 'Your shortlist' })).toBeVisible();
  for (const p of people) await page.getByLabel(`Compare ${p.display_name}`).check();
  await page.getByRole('button', { name: 'Compare 2 selected' }).click();
  const table = page.getByTestId('shortlist-compare');
  await expect(table.getByRole('columnheader', { name: 'TEST Asha' })).toBeVisible();
  await expect(table).toContainText('8 years');
  await expect(table).toContainText('9 years');
  // HZ-09: an entry starts the consultation request, with its project named by id only.
  await expect(
    page.getByRole('link', { name: 'Request a consultation with TEST Asha' }).first(),
  ).toHaveAttribute('href', /\/enquire\?project=[0-9a-f-]{36}$/);

  expect(api.addresses.filter((a) => a.includes(PINCODE))).toEqual([]);
});

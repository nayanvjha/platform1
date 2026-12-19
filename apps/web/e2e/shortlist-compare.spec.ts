import { expect, test, type Route } from '@playwright/test';

/**
 * HZ-08 (web): a project's shortlist and its facts-only compare. The member shell comes from the
 * stub (SPINE_E2E=on); the shortlist routes are answered per test (the rules behind them are in
 * apps/api/test/shortlist.e2e.test.ts). Test professionals only.
 */
test.skip(process.env.SPINE_E2E !== 'on', 'SPINE_E2E=on only');

const PID = '00000000-0000-4000-8000-00000000a010';
const NOW = '2026-12-10T05:00:00.000Z';
const pro = (n: number) => `00000000-0000-4000-8000-0000000c${String(n).padStart(4, '0')}`;
const json = (route: Route, status: number, body: unknown) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
const entry = (n: number, over: Record<string, unknown> = {}) => ({
  professional_id: pro(n),
  available: true,
  slug: `test-pro-${n}`,
  display_name: `Test Pro ${n}`,
  business_name: null,
  trade: 'Interior designer',
  note: null,
  added_at: NOW,
  ...over,
});
const column = (n: number, over: Record<string, unknown> = {}) => ({
  professional_id: pro(n),
  available: true,
  slug: `test-pro-${n}`,
  display_name: `Test Pro ${n}`,
  business_name: null,
  trade: 'Interior designer',
  areas: ['Sector 56'],
  budget_bands: ['5_to_15l'],
  languages: ['en'],
  years_experience: 8,
  first_reply_median_s: 3600,
  verified_claims: [],
  published_projects: 3,
  note: null,
  ...over,
});

test.beforeEach(async ({ context, page }) => {
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url());
    const r = await route.fetch({ url: `http://127.0.0.1:4100${url.pathname}${url.search}` });
    await route.fulfill({ response: r });
  });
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

test('tick three, compare: differences in words, same rows folded, no winner', async ({ page }) => {
  await page.route(`**/api/v1/home-projects/${PID}/shortlist`, (r) =>
    json(r, 200, {
      entries: [entry(1), entry(2), entry(3, { available: false, slug: null, display_name: null })],
      limit: 10,
      can_edit: true,
    }),
  );
  await page.route(`**/api/v1/home-projects/${PID}/shortlist/compare**`, (r) =>
    json(r, 200, {
      columns: [column(1), column(2, { languages: ['en', 'hi'] }), column(3)],
    }),
  );
  await page.goto(`http://localhost:3000/projects/${PID}/shortlist`);
  await expect(page.getByTestId('shortlist-compare-button')).toBeDisabled();
  await page.getByLabel('Compare Test Pro 1').check();
  await page.getByLabel('Compare Test Pro 2').check();
  await expect(page.getByTestId('shortlist-compare-button')).toHaveText('Compare 2');
  await page.getByTestId('shortlist-compare-button').click();
  const table = page.getByTestId('compare-table');
  await expect(table.getByRole('rowheader', { name: 'Languages' })).toBeVisible();
  await expect(table.getByRole('cell', { name: 'English, Hindi' })).toBeVisible();
  await expect(page.getByTestId('compare-same')).toContainText('Trade');
  await expect(page.getByText(/winner|best match|score/i)).toHaveCount(1); // the "does not pick a winner" line only
});

test('a viewer reads the list but cannot edit notes', async ({ page }) => {
  await page.route(`**/api/v1/home-projects/${PID}/shortlist`, (r) =>
    json(r, 200, {
      entries: [entry(1, { note: 'Liked the kitchens' })],
      limit: 10,
      can_edit: false,
    }),
  );
  await page.goto(`http://localhost:3000/projects/${PID}/shortlist`);
  await expect(page.getByRole('textbox', { name: /Your note/ })).toHaveJSProperty('readOnly', true);
  await expect(page.getByRole('button', { name: 'Save note' })).toHaveCount(0);
});

test('while the switch is off the page says it is not open yet', async ({ page }) => {
  await page.route(`**/api/v1/home-projects/${PID}/shortlist`, (r) =>
    json(r, 404, { error: { code: 'NOT_FOUND', message: 'Not found', details: {} } }),
  );
  await page.goto(`http://localhost:3000/projects/${PID}/shortlist`);
  await expect(page.getByTestId('shortlist-unavailable')).toBeVisible();
});

import { createRequire } from 'node:module';
import { join } from 'node:path';
import { expect, type Page, test } from '@playwright/test';

// SMC-16 (doc 19 sections 3a.8 and S-18 first release): navigation V3 on the public web with
// `smc_nav_v3` on in the stub (STUB_NAV_V3, TEST FIXTURES only). Runs only with NAV_V3_E2E=on;
// every other run keeps the flag off, so today's header is what the rest of the suite sees.
test.skip(process.env.NAV_V3_E2E !== 'on', 'navigation V3 run only (NAV_V3_E2E=on)');

// The default projects carry no baseURL, so every visit is absolute (as in canvas-collab.spec.ts).
// The sign-in cookie below is set for this same host.
const BASE = 'http://localhost:3000';
const AXE = createRequire(join(process.cwd(), 'package.json')).resolve('axe-core/axe.min.js');
const WIDTHS = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'tablet', width: 834, height: 1112 },
  { name: 'phone', width: 390, height: 844 },
] as const;

interface AxeResult {
  violations: { id: string; impact: string | null; help: string; nodes: { target: string[] }[] }[];
}

async function serious(page: Page, label: string) {
  await page.addScriptTag({ path: AXE });
  const result = await page.evaluate(async () => {
    const w = window as unknown as { axe: { run: (c: Element, o: object) => Promise<AxeResult> } };
    return w.axe.run(document.body, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
      resultTypes: ['violations'],
    });
  });
  const bad = result.violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map(
      (v) =>
        `${label}: ${v.id} (${v.help}) at ${v.nodes.map((n) => n.target.join(' ')).join('; ')}`,
    );
  expect(bad).toEqual([]);
}

const signInMember = (page: Page) =>
  page.context().addCookies([
    {
      name: '__Host-tatva_csrf',
      value: 'e2e-csrf',
      domain: 'localhost',
      path: '/',
      secure: true,
      sameSite: 'Lax',
    },
  ]);

test.describe('SMC-16 navigation V3 (web)', () => {
  test('header: Community in the bar, Help as an icon, Start designing when signed out', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${BASE}/`);
    const nav = page.getByTestId('site-nav');
    await expect(nav.getByRole('link', { name: 'Community' })).toHaveAttribute(
      'href',
      '/community',
    );
    await expect(nav.getByRole('link', { name: 'Help' })).toHaveCount(0);
    await expect(nav.getByRole('link', { name: 'Professionals' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Help' }).first()).toBeVisible();
    await expect(page.getByRole('link', { name: 'Start designing' }).first()).toBeVisible();
  });

  test('signed in: Create opens a menu of live choices; Escape closes it', async ({ page }) => {
    await signInMember(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${BASE}/`);
    const create = page.getByRole('button', { name: 'Create' });
    await create.click();
    const menu = page.getByTestId('create-menu');
    await expect(menu.getByRole('button', { name: /Find a professional/ })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await expect(create).toBeFocused();
    await create.click();
    await menu.getByRole('button', { name: /Find a professional/ }).click();
    await expect(page).toHaveURL(/\/community\?segment=professionals$/);
  });

  test('Community page: verified professionals and their projects, from data', async ({ page }) => {
    await page.goto(`${BASE}/community`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      'Ask, learn and plan with people who build homes',
    );
    const pros = page.getByTestId('community-pros');
    await expect(pros.getByText('Rohit Bansal')).toBeVisible();
    await expect(pros.getByText('Verified')).toBeVisible();
    const projects = page.getByTestId('community-projects');
    await expect(projects.getByText('Compact modular kitchen for a 3 BHK')).toBeVisible();
    await expect(projects.getByText(/by Studio Aangan/)).toBeVisible();
    // R-4: no rating, like or follower counts anywhere on the page.
    await expect(page.getByText(/rating|followers|likes/i)).toHaveCount(0);
  });

  test('a deep link to the Projects segment puts projects first; an unknown one falls back', async ({
    page,
  }) => {
    await page.goto(`${BASE}/community?segment=projects`);
    const order = await page.locator('section[id]').evaluateAll((s) => s.map((e) => e.id));
    expect(order.slice(0, 2)).toEqual(['projects', 'professionals']);
    await page.goto(`${BASE}/community?segment=questions`);
    const fallback = await page.locator('section[id]').evaluateAll((s) => s.map((e) => e.id));
    expect(fallback.slice(0, 2)).toEqual(['professionals', 'projects']);
  });

  // UX-02 FR-7: the public header follows the V3 order (Ideas, Studio, Plan, Products, Community);
  // an item whose switch is off is absent, never greyed, so the check keeps the order of what shows.
  const V3_ORDER = ['Ideas', 'Studio', 'Plan', 'Products', 'Community'];
  const inV3Order = (labels: string[]) =>
    labels.filter((l) => V3_ORDER.includes(l)).join('|') ===
    V3_ORDER.filter((l) => labels.includes(l)).join('|');

  test('UX-02: at 1280 the header links run in the V3 order and end with Community', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`${BASE}/`);
    const links = page.getByTestId('site-nav').getByRole('link');
    const labels = (await links.allInnerTexts()).map((t) => t.trim());
    expect(labels.length).toBeGreaterThanOrEqual(2);
    expect(inV3Order(labels)).toBe(true);
    expect(labels[labels.length - 1]).toBe('Community');
  });

  test('UX-02: at 390 the menu sheet holds the same V3 order, then Help', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${BASE}/`);
    await expect(page.getByTestId('site-nav')).toBeHidden();
    const button = page.getByTestId('site-menu-button');
    await button.click();
    await expect(button).toHaveAttribute('aria-expanded', 'true');
    const menu = page.getByTestId('site-menu');
    const labels = (await menu.getByRole('link').allInnerTexts()).map((t) => t.trim());
    expect(inV3Order(labels)).toBe(true);
    expect(labels).toContain('Community');
    expect(labels.indexOf('Help')).toBeGreaterThan(labels.indexOf('Community'));
  });

  // UX-02 FR-2 and FR-7: signed in, one Inbox bell in the header at every width; the count is in
  // its name and capped at "9+"; it opens the Inbox. Signed out there is no bell and no request.
  const unread = (page: Page, n: number) =>
    page.route('**/api/v1/notifications?limit=1', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ data: [], next_cursor: null, unread_count: n }),
      }),
    );

  test('UX-02: signed out there is no Inbox bell', async ({ page }) => {
    await page.goto(`${BASE}/`);
    await expect(page.getByTestId('site-nav')).toBeVisible();
    await expect(page.getByTestId('header-inbox')).toHaveCount(0);
  });

  for (const width of [1280, 768, 390]) {
    test(`UX-02: signed in at ${width}, the bell names its count and opens the Inbox`, async ({
      page,
    }) => {
      await signInMember(page);
      await unread(page, 3);
      await page.setViewportSize({ width, height: 844 });
      await page.goto(`${BASE}/`);
      const bell = page.getByRole('link', { name: 'Inbox, 3 unread' });
      await expect(bell).toBeVisible();
      await expect(bell).toHaveText('3');
      await expect(bell).toHaveAttribute('href', '/notifications');
      // The bell sits beside the other header actions; the header never scrolls sideways.
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow).toBeLessThanOrEqual(0);
    });
  }

  test('UX-02: more than nine shows 9+ and says "more than 9"', async ({ page }) => {
    await signInMember(page);
    await unread(page, 12);
    await page.goto(`${BASE}/`);
    const bell = page.getByRole('link', { name: 'Inbox, more than 9 unread' });
    await expect(bell).toHaveText('9+');
  });

  for (const w of WIDTHS) {
    test(`Community passes axe and never scrolls sideways at ${w.width} (${w.name})`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: w.width, height: w.height });
      await page.goto(`${BASE}/community`);
      await expect(page.getByTestId('community-pros')).toBeVisible();
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow).toBeLessThanOrEqual(0);
      await serious(page, w.name);
    });
  }
});

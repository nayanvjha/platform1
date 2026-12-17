import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { STUB } from './ai-workspace-helpers';

/**
 * SMC-07 on the stub (its flags have `smc_search_suggest` on): suggestions under the website's
 * search box work by keyboard and by pointer, the form works with scripts off, axe finds nothing
 * serious with the list open, and the list never covers the Search button. The Ideas page offers
 * the city links. Screenshots go to SMC07_SHOTS.
 */
const PUBLIC = 'http://localhost:3000';
const SHOTS = process.env.SMC07_SHOTS;
const WIDTHS = [390, 834, 1440] as const;
const AXE = createRequire(join(process.cwd(), 'package.json')).resolve('axe-core/axe.min.js');

async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
}

test.describe('search suggestions (SMC-07)', () => {
  test.skip(({ isMobile }) => isMobile, 'widths are set per test');

  // The page asks its own origin; on this test server only the stub knows the API.
  test.beforeEach(async ({ page }) => {
    await page.route('**/api/v1/studio/search/suggest?*', async (route) => {
      const u = new URL(route.request().url());
      await route.fulfill({
        response: await route.fetch({ url: `${STUB}${u.pathname}${u.search}` }),
      });
    });
  });

  for (const width of WIDTHS) {
    test(`the list opens under the box and clears the button at ${width} px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`${PUBLIC}/search`);
      const box = page.getByRole('combobox', {
        name: 'Search designs, products and professionals',
      });
      await box.pressSequentially('liv');
      const list = page.getByRole('listbox', { name: 'Suggestions' });
      await expect(list.getByRole('option')).toHaveCount(3);
      await box.press('ArrowDown');
      await shot(page, `search-${width}`);
      const panel = (await page.getByTestId('combobox-panel').boundingBox())!;
      const button = (await page.locator('form[role=search] button').boundingBox())!;
      const apart =
        panel.x >= button.x + button.width ||
        button.x >= panel.x + panel.width ||
        panel.y >= button.y + button.height ||
        button.y >= panel.y + panel.height;
      expect(apart).toBe(true);
      // Open or closed, the button stays the height of the box.
      expect(Math.round(button.height)).toBe(Math.round((await box.boundingBox())!.height));
      const over = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(over).toBeLessThanOrEqual(0);
      await page.addScriptTag({ path: AXE });
      const serious = await page.evaluate(async () => {
        const r = await (
          window as unknown as {
            axe: { run: () => Promise<{ violations: { id: string; impact: string }[] }> };
          }
        ).axe.run();
        return r.violations
          .filter((v) => v.impact === 'serious' || v.impact === 'critical')
          .map((v) => v.id);
      });
      expect(serious).toEqual([]);
    });
  }

  test('arrow keys move the marked option and Enter searches for it', async ({ page }) => {
    await page.goto(`${PUBLIC}/search`);
    const box = page.getByRole('combobox');
    await box.pressSequentially('liv');
    await expect(page.getByRole('option')).toHaveCount(3);
    await box.press('ArrowDown');
    await box.press('ArrowDown');
    const marked = page.getByRole('option', { selected: true });
    await expect(marked).toHaveText('Living coral');
    await expect(box).toHaveAttribute('aria-activedescendant', (await marked.getAttribute('id'))!);
    await box.press('Enter');
    await expect(page).toHaveURL(`${PUBLIC}/search?q=Living+coral`);
    await expect(page.getByRole('combobox')).toHaveValue('Living coral');
  });

  test('Escape closes the list and keeps the words; a press on an option searches', async ({
    page,
  }) => {
    await page.goto(`${PUBLIC}/search`);
    const box = page.getByRole('combobox');
    await box.pressSequentially('liv');
    await expect(page.getByRole('listbox')).toBeVisible();
    await box.press('Escape');
    await expect(page.getByRole('listbox')).toHaveCount(0);
    await expect(box).toHaveValue('liv');
    await box.pressSequentially('i');
    await page.getByRole('option', { name: 'Living wall' }).click();
    await expect(page).toHaveURL(`${PUBLIC}/search?q=Living+wall`);
  });

  test('with scripts off the form still searches', async ({ browser }) => {
    const ctx = await browser.newContext({ javaScriptEnabled: false });
    const page = await ctx.newPage();
    await page.goto(`${PUBLIC}/search`);
    await page.locator('#site-q').fill('pooja');
    await page.locator('form[role=search] button').click();
    await expect(page).toHaveURL(`${PUBLIC}/search?q=pooja`);
    await ctx.close();
  });

  test('Ideas offers the cities as links, and an unknown city is not a filter', async ({
    page,
  }) => {
    await page.goto(`${PUBLIC}/ideas?home_type=2bhk&city=new-delhi`);
    const city = page.getByRole('group', { name: 'City' });
    await expect(city.getByRole('link', { name: 'New Delhi' })).toHaveAttribute(
      'aria-current',
      'true',
    );
    await shot(page, 'ideas-city-1280');
    await city.getByRole('link', { name: 'Gurugram' }).click();
    await expect(page).toHaveURL(`${PUBLIC}/ideas?home_type=2bhk&city=gurugram`);
    await page.goto(`${PUBLIC}/ideas?city=atlantis`);
    await expect(page.getByRole('group', { name: 'City' }).locator('[aria-current]')).toHaveCount(
      0,
    );
  });
});

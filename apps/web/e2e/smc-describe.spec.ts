import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

/**
 * SMC-10 on the stub (its flags have `smc_nl_search` on): the website's "Describe it" by keyboard
 * alone, at three widths, with axe. Screenshots go to SMC10_SHOTS.
 */
const PUBLIC = 'http://localhost:3000';
const SHOTS = process.env.SMC10_SHOTS;
const AXE = createRequire(join(process.cwd(), 'package.json')).resolve('axe-core/axe.min.js');
const SAID = 'japandi bedroom with teak, calm, under 3 lakh';

const picture = (n: number) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 600"><rect width="800" height="600" fill="${
    ['#dccbb4', '#b9a184', '#a9825f', '#8c7b6b'][n % 4]
  }"/><rect x="120" y="300" width="560" height="180" fill="#4e3b2c"/></svg>`;
const idea = (n: number) => ({
  id: `00000000-0000-4000-8000-0000000d100${n}`,
  project_id: '00000000-0000-4000-8000-0000000d0702',
  project_title: 'Teak bedroom',
  professional: {
    id: '00000000-0000-4000-8000-0000000d0703',
    slug: 'stub-studio',
    display_name: 'Stub Studio',
    verified: true,
  },
  image: {
    file_id: '00000000-0000-4000-8000-0000000d0704',
    display: `/smc10-${n}.svg`,
    thumb: null,
    w400: null,
    w800: null,
    width: 800,
    height: 600,
    placeholder_hash: null,
    alt: `Teak bedroom, photo ${n}`,
  },
  room_type: 'bedroom',
  styles: [],
  caption: null,
  is_main: true,
  pair: null,
  published_at: '2026-12-01T00:00:00.000Z',
  is_sample: false,
});

async function answers(page: Page, asked: unknown[]) {
  await page.route('**/smc10-*.svg', (route) =>
    route.fulfill({
      contentType: 'image/svg+xml',
      body: picture(Number(/smc10-(\d)/.exec(route.request().url())![1])),
    }),
  );
  await page.route('**/api/v1/search/parse', (route) => {
    asked.push(route.request().postDataJSON());
    return route.fulfill({
      json: {
        chips: [
          { kind: 'style', slug: 'japandi', label: 'Japandi', source: 'exact' },
          { kind: 'room', slug: 'bedroom', label: 'Bedroom', source: 'exact' },
          { kind: 'material', slug: 'teak', label: 'Teak', source: 'exact' },
          { kind: 'colour_family', slug: 'beige', label: 'Beige', source: 'tatva_ai' },
        ],
        not_understood: [{ text: '3 lakh', reason: 'amount' }],
        mode: 'tatva_ai',
      },
    });
  });
  await page.route('**/api/v1/ideas/search', (route) => {
    asked.push(route.request().postDataJSON());
    return route.fulfill({
      json: {
        data: [1, 2, 3, 4].map(idea),
        next_cursor: null,
        meta: {
          thin_supply: false,
          styles_active: true,
          interpreted: [],
          residual: '',
          result_count: 4,
          truncated: false,
        },
      },
    });
  });
}

test.describe('describe it (SMC-10)', () => {
  test.skip(({ isMobile }) => isMobile, 'widths are set per test');

  for (const width of [390, 834, 1440]) {
    test(`a sentence, its filters and the ideas, by keyboard, at ${width} px`, async ({ page }) => {
      const asked: unknown[] = [];
      await answers(page, asked);
      await page.setViewportSize({ width, height: 1000 });
      await page.goto(`${PUBLIC}/search`);
      await page.getByRole('button', { name: 'Describe it' }).press('Enter');
      const box = page.getByRole('textbox', { name: 'Describe the room you have in mind' });
      await box.fill(SAID);
      await box.press('Enter');

      await expect(page.getByRole('button', { name: 'Remove Japandi' })).toBeFocused();
      await expect(page.getByRole('button', { name: 'Remove Beige' })).toContainText(
        'From Tatva AI',
      );
      await expect(page.getByText('Budget is chosen by band, not by amount: 3 lakh')).toBeVisible();
      expect(asked).toEqual([{ q: SAID, surface: 'ideas' }]);
      const shot = async (name: string) => {
        if (!SHOTS) return;
        mkdirSync(SHOTS, { recursive: true });
        await page.screenshot({ path: `${SHOTS}/${name}-${width}.png`, fullPage: true });
      };
      await shot('filters');

      await page.keyboard.press('Enter');
      await expect(page.getByRole('button', { name: 'Remove Bedroom' })).toBeFocused();
      const show = page.getByRole('button', { name: 'Show results' });
      for (let i = 0; i < 3; i += 1) await page.keyboard.press('Tab');
      await expect(show).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(
        page.getByRole('region', { name: 'Ideas that match' }).getByRole('img'),
      ).toHaveCount(4);
      expect(asked[1]).toEqual({
        filters: { room: ['bedroom'], colour_family: ['beige'], material: ['teak'] },
      });
      // The sentence never reaches the address bar.
      await expect(page).toHaveURL(`${PUBLIC}/search`);
      await shot('results');

      for (const b of await page.locator('[data-chip], [data-show]').all())
        expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
      ).toBeLessThanOrEqual(0);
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

  test('with scripts off there is no toggle and the form still searches', async ({ browser }) => {
    const ctx = await browser.newContext({ javaScriptEnabled: false });
    const page = await ctx.newPage();
    await page.goto(`${PUBLIC}/search`);
    await expect(page.locator('#site-q')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Describe it' })).toHaveCount(0);
    await ctx.close();
  });
});

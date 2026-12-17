import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { query } from './db';
import { must, PHONES, signInBrowser, WEB } from './helpers';

/**
 * SMC-29 (S-26): the accessibility settings page against the real API. What is checked is what the
 * page really looks like afterwards (computed sizes, borders, motion), what is stored, and that the
 * first paint of the next page already has it. Screenshots go to SMC29_SHOTS when it is set.
 */
const PATH = `${WEB}/account/accessibility`;
const SHOTS = process.env.SMC29_SHOTS;
const AXE = createRequire(join(process.cwd(), 'package.json')).resolve('axe-core/axe.min.js');

async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: true });
}
const saved = (page: Page) => page.getByRole('status').filter({ hasText: 'Saved' });
const bodySize = (page: Page) =>
  page.evaluate(() => parseFloat(getComputedStyle(document.body).fontSize));
const serious = async (page: Page) => {
  await page.addScriptTag({ path: AXE }).catch(async () => {
    // The page's content policy refuses an inline tag: run it through the debugger instead.
    await page.evaluate((await import('node:fs')).readFileSync(AXE, 'utf8'));
  });
  return page.evaluate(async () => {
    const axe = (window as unknown as { axe: { run(): Promise<{ violations: Found[] }> } }).axe;
    type Found = { id: string; impact: string | null };
    return (await axe.run()).violations
      .filter((v) => v.impact === 'serious' || v.impact === 'critical')
      .map((v) => v.id);
  });
};

test('a member changes each setting by keyboard, and the next page opens with it', async ({
  page,
  context,
}) => {
  const me = await signInBrowser(page, PHONES.accessibility, 'Asha Access');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${WEB}/account`);
  await page.getByRole('link', { name: 'Accessibility' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Accessibility' })).toBeVisible();
  const size = page.getByRole('group', { name: 'Text size' });
  await expect(size.getByRole('radio', { name: 'Same as device' })).toBeChecked();
  const before = await bodySize(page);

  for (const width of [1440, 834, 390]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await serious(page), `axe at ${width}`).toEqual([]);
    await shot(page, `default-${width}`);
  }

  // Keyboard only: one Tab stop per group, arrows choose.
  await size.getByRole('radio', { name: 'Same as device' }).focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(size.getByRole('radio', { name: 'Largest' })).toBeChecked();
  await expect.poll(() => bodySize(page)).toBe(Math.round(before * 1.25));
  await page.keyboard.press('Tab');
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('radio', { name: 'Reduce motion' })).toBeChecked();
  await page.keyboard.press('Tab');
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('radio', { name: 'Higher contrast' })).toBeChecked();
  await expect(saved(page)).toBeVisible();

  const html = page.locator('html');
  await expect(html).toHaveAttribute('data-motion', 'reduce');
  const [subtle, strong] = await page.evaluate(() => {
    const s = getComputedStyle(document.documentElement);
    return [s.getPropertyValue('--tv-border-subtle'), s.getPropertyValue('--tv-border-strong')];
  });
  expect(subtle).toBe(strong);

  const stored = await query(
    `SELECT text_step, motion, contrast FROM accessibility_preferences WHERE user_id = $1`,
    [me.id],
  );
  expect(stored).toEqual([{ text_step: 2, motion: 'reduce', contrast: 'high' }]);

  for (const width of [1440, 834, 390]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await serious(page), `axe at ${width}, largest text`).toEqual([]);
    const spill = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(spill, `sideways scroll at ${width}`).toBeLessThanOrEqual(0);
    for (const option of await page.locator('label:has(input[type=radio])').all())
      expect((await option.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await shot(page, `largest-contrast-${width}`);
  }

  // The server draws the next page with it: read from the HTML itself, before any script runs.
  const raw = await (await context.request.get(`${WEB}/account`)).text();
  expect(raw).toMatch(/<html[^>]*data-text-step="2"/);
  expect(raw).toMatch(/<html[^>]*data-motion="reduce"/);

  // The other member pages hold together at the largest size on a phone-sized window.
  await page.setViewportSize({ width: 390, height: 900 });
  for (const path of ['/home', '/projects', '/library', '/account']) {
    await page.goto(`${WEB}${path}`);
    await page.waitForLoadState('networkidle');
    const spill = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(spill, `sideways scroll on ${path}`).toBeLessThanOrEqual(0);
    await shot(page, `largest-390${path.replace('/', '-')}`);
  }
  // Buttons drawn with an outline take the strong one too.
  const out = page.getByRole('button', { name: 'Sign out everywhere' });
  expect(await out.evaluate((b) => getComputedStyle(b).borderTopColor)).toBe(
    await page.locator('body').evaluate((b) => getComputedStyle(b).color),
  );
  await page.goto(PATH);

  // Back to the device's own size (reduced motion still takes one 0.01 ms step, hence the poll).
  await size.getByRole('radio', { name: 'Same as device' }).check();
  await expect.poll(() => bodySize(page)).toBe(before);
  await expect(html).not.toHaveAttribute('data-text-step', /.*/);
});

test('a failed save says so, keeps the choice here and sends it on the next visit', async ({
  page,
}) => {
  const me = await signInBrowser(page, PHONES.accessibilityOther, 'Bina Access');
  await page.goto(PATH);
  await page.route(`${WEB}/api/v1/me/accessibility-preferences`, (route) =>
    route.request().method() === 'PUT' ? route.abort() : route.fallback(),
  );
  await page.getByRole('radio', { name: 'Larger', exact: true }).check();
  await expect(page.getByText('Not saved to your account.', { exact: false })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-text-step', '1');
  const rows = () =>
    query(`SELECT text_step FROM accessibility_preferences WHERE user_id = $1`, [me.id]);
  expect(await rows()).toEqual([]);

  await page.unroute(`${WEB}/api/v1/me/accessibility-preferences`);
  await page.goto(`${WEB}/account`);
  await expect.poll(rows).toEqual([{ text_step: 1 }]);

  // Signing out leaves nothing for the next person in this browser.
  await must(page, 200, 'GET', '/me/accessibility-preferences');
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page.locator('html')).not.toHaveAttribute('data-text-step', /.*/);
  expect((await page.context().cookies()).map((c) => c.name)).not.toContain('tatva_accessibility');
});

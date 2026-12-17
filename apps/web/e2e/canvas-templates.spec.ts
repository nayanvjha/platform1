import { mkdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

/**
 * SMC-02 (S-11): the template gallery, "fill from a board" and page sizes against the stub
 * (STUB_CANVAS, TEST FIXTURES only), with CANVAS_E2E=on. Screenshots at 1440, 834 and 390 px to
 * SMC02_SHOTS.
 */
const on = process.env.CANVAS_E2E === 'on';
const SHOTS = process.env.SMC02_SHOTS;
const BASE = 'http://localhost:3000';
test.skip(!on, 'CANVAS_E2E=on only');

test.beforeEach(async ({ context, page }, info) => {
  test.skip(info.project.name !== 'desktop', 'one run');
  await page.route('**/api/v1/**', async (route) => {
    const u = new URL(route.request().url());
    const r = await route.fetch({ url: `http://127.0.0.1:4100${u.pathname}${u.search}` });
    await route.fulfill({ response: r });
  });
  await context.addCookies([
    {
      name: '__Host-tatva_member',
      value: 'e2e-canvas',
      domain: 'localhost',
      path: '/',
      secure: true,
      httpOnly: true,
      sameSite: 'Lax',
    },
  ]);
});

const shot = async (page: Page, name: string) => {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  for (const width of [1440, 834, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForTimeout(300);
    // Nothing may push the page sideways.
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
    ).toBeLessThanOrEqual(0);
    await page.screenshot({ path: `${SHOTS}/${name}-${width}.png` });
  }
  await page.setViewportSize({ width: 1440, height: 900 });
};

/** As on staging: no live editing service is set up. */
const noLiveEditing = (page: Page) =>
  page.route('**/api/v1/realtime/tickets', (route) =>
    route.fulfill({ status: 503, contentType: 'application/json', body: '{}' }),
  );

test('where live editing is on, filling says why it is off', async ({ page }) => {
  await page.goto(`${BASE}/canvas/templates`);
  await page.getByRole('button', { name: /^Client pitch/ }).click();
  await page.getByRole('button', { name: 'Use this template' }).click();
  await page.waitForURL(/\/canvas\/[0-9a-f-]{36}$/);
  await expect(page.getByTestId('canvas-live').getByRole('status')).toHaveText(/Live$/, {
    timeout: 20_000,
  });
  await page.getByTestId('canvas-templates').click();
  await expect(page.getByTestId('templates-panel')).toContainText(
    'Filling is not available where live editing is on.',
  );
});

test('from the gallery to a filled canvas, and one undo back', async ({ page }) => {
  test.setTimeout(60_000);
  await noLiveEditing(page);
  await page.goto(`${BASE}/canvas`);
  await page.getByTestId('canvas-from-template').click();
  await page.waitForURL(/\/canvas\/templates/);
  const grid = page.getByTestId('template-grid');
  await expect(grid.getByRole('button')).toHaveCount(5);
  await expect(grid.getByTestId('template-drawing').first()).toBeVisible();
  await shot(page, 'gallery');

  // A board puts the closest first and says why.
  await page.getByLabel('Closest to my board').selectOption({ label: 'Kitchen ideas' });
  await expect(grid.getByRole('button').first()).toHaveAccessibleName(/^Galley kitchen/);
  await expect(grid).toContainText('Like your board: Modern Indian, Kitchen');
  await page.getByLabel('Style').selectOption({ label: 'Japandi' });
  await expect(grid.getByRole('button')).toHaveCount(1);
  await page.getByLabel('Style').selectOption({ label: 'All styles' });

  // Enter opens the preview; Escape closes it and gives the card its focus back.
  const card = grid.getByRole('button', { name: /^Calm living room/ });
  await card.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Calm living room' });
  await expect(dialog).toContainText('Places for 4 colours');
  await shot(page, 'preview');
  await expect(dialog.getByRole('button', { name: 'Use this template' })).toBeInViewport();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(card).toBeFocused();
  await card.click();
  await dialog.getByRole('button', { name: 'Use this template' }).click();
  await page.waitForURL(/\/canvas\/[0-9a-f-]{36}$/);

  // Fill: the plan first, then the write, then one undo step.
  await expect(page.getByTestId('canvas-stage')).toHaveAttribute('data-ready', 'true');
  await page.getByTestId('canvas-templates').click();
  const panel = page.getByTestId('templates-panel');
  await panel
    .getByRole('combobox', { name: 'Board', exact: true })
    .selectOption({ label: 'Kitchen ideas' });
  await expect(panel).toContainText('3 places will be filled and 1 will stay as it is.');
  await shot(page, 'panel');
  await panel.getByRole('button', { name: 'Fill from board' }).click();
  await expect(panel).toContainText('Filled from your board.');
  await shot(page, 'filled');
  await panel.getByRole('button', { name: 'Undo' }).click();
  await panel.getByRole('button', { name: 'Close' }).click();
  await expect(page.locator('aside[aria-label="Layers"]')).toContainText('Main colour');
  await expect(page.locator('aside[aria-label="Layers"]')).not.toContainText('Sage');
});

test('a blank page of a size, turned and cut to a custom size', async ({ page }) => {
  test.setTimeout(60_000);
  await noLiveEditing(page);
  await page.goto(`${BASE}/canvas/templates`);
  const sizes = page.getByTestId('page-sizes');
  await sizes.getByRole('button', { name: 'Custom' }).click();
  await sizes.getByLabel('Width (mm)').fill('20');
  await sizes.getByRole('button', { name: 'Use this size' }).click();
  await expect(sizes).toContainText('Width must be between 50 and 2000 mm');
  await sizes.getByRole('button', { name: 'A4' }).click();
  await page.waitForURL(/\/canvas\/[0-9a-f-]{36}$/);
  await expect(page.getByTestId('canvas-stage')).toHaveAttribute('data-ready', 'true');
  const layers = page.locator('aside[aria-label="Layers"]');
  await layers
    .getByRole('button', { name: /^Page 1/ })
    .first()
    .click();
  await expect(layers).toContainText('A4 (210 x 297 mm)');
  await shot(page, 'page-size');
  await layers.getByRole('button', { name: 'Turn on its side' }).click();
  await expect(layers).toContainText('A4 (297 x 210 mm)');
  await layers.getByLabel('Width', { exact: true }).fill('500');
  await layers.getByLabel('Width', { exact: true }).press('Enter');
  await expect(layers).toContainText('No page size set');

  // Below 1024 px the Layers panel folds away, so the Templates panel carries the page size.
  await page.setViewportSize({ width: 834, height: 900 });
  await page.getByTestId('canvas-templates').click();
  const panel = page.getByTestId('templates-panel');
  await panel.getByRole('button', { name: 'Square', exact: true }).click();
  await expect(panel).toContainText('Square (200 x 200 mm)');
  await shot(page, 'panel-size');
});

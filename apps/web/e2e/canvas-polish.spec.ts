import { mkdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

/**
 * SMC-15 (S-09): the polished canvas against the stub (STUB_CANVAS, TEST FIXTURES only), with
 * CANVAS_E2E=on and CANVAS_POLISH=on, and no live editing service, as on staging. The walk, the
 * share words, narrow windows and a performance pass at 20, 100 and 300 items. Screenshots at 1440,
 * 1194, 834 and 390 px to SMC15_SHOTS.
 */
const on = process.env.CANVAS_E2E === 'on' && process.env.CANVAS_POLISH === 'on';
const SHOTS = process.env.SMC15_SHOTS;
const BASE = 'http://localhost:3000';
test.skip(!on, 'CANVAS_E2E=on and CANVAS_POLISH=on only');

test.beforeEach(async ({ context, page }, info) => {
  test.skip(info.project.name !== 'desktop', 'one run');
  await page.route('**/api/v1/**', async (route) => {
    const u = new URL(route.request().url());
    const r = await route.fetch({ url: `http://127.0.0.1:4100${u.pathname}${u.search}` });
    await route.fulfill({ response: r });
  });
  await page.route('**/api/v1/realtime/tickets', (route) =>
    route.fulfill({ status: 503, contentType: 'application/json', body: '{}' }),
  );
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
  for (const width of [1440, 1194, 834, 390]) {
    await page.setViewportSize({ width, height: 860 });
    await page.waitForTimeout(250);
    // Nothing may push the page sideways.
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
    ).toBeLessThanOrEqual(0);
    await page.screenshot({ path: `${SHOTS}/${name}-${width}.png` });
  }
  await page.setViewportSize({ width: 1440, height: 860 });
};
const open = async (page: Page) => {
  await page.goto(`${BASE}/canvas`);
  await page.getByRole('button', { name: 'New canvas' }).click();
  await page.waitForURL(/\/canvas\/[0-9a-f-]{36}$/);
  await expect(page.getByTestId('canvas-stage')).toHaveAttribute('data-ready', 'true');
};

test('open, add text, move, undo, redo, reload, export and share', async ({ page }) => {
  test.setTimeout(120_000);
  await open(page);
  const stage = page.getByTestId('canvas-stage');
  const saved = page.locator('header h1 + [role="status"]');
  await expect(saved).toHaveText('Saved');
  await shot(page, 'empty');

  await page.getByTestId('canvas-first').getByRole('button', { name: 'Add text' }).click();
  await page.getByLabel('Edit text').fill('Reading corner');
  await stage.click({ position: { x: 20, y: 600 } });
  const layers = page.locator('aside[aria-label="Layers"]');
  await expect(layers).toContainText('Reading corner');
  await layers
    .getByRole('button', { name: /Reading corner/ })
    .first()
    .click();
  const x = layers.getByLabel('X', { exact: true });
  const from = Number(await x.inputValue());
  await stage.focus();
  await page.keyboard.press('Shift+ArrowRight');
  await expect(x).toHaveValue(String(from + 10));
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(x).toHaveValue(String(from));
  await page.getByRole('button', { name: 'Redo' }).click();
  await expect(x).toHaveValue(String(from + 10));
  await expect(saved).toHaveText('Saved', { timeout: 10_000 });
  await shot(page, 'text');
  await page.reload();
  await expect(layers).toContainText('Reading corner');

  await page.getByTestId('canvas-export').click();
  const dialog = page.getByTestId('export-dialog');
  await expect(dialog).toBeFocused();
  await dialog.getByRole('button', { name: 'Export', exact: true }).click();
  await expect(dialog.getByRole('link', { name: /Download/ })).toBeVisible({ timeout: 20_000 });
  await shot(page, 'export');
  await dialog.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(stage).toBeFocused();

  await page.getByTestId('canvas-share').click();
  await expect(page.getByTestId('share-words')).toBeVisible();
  await page.getByRole('button', { name: 'Make a link' }).click();
  await expect(page.locator('#share-url')).toHaveValue(/\/shared\/canvas\//);
  await expect(page.getByTestId('canvas-live')).toHaveCount(0);
  await shot(page, 'share');
});

test('one panel with three tabs, also on a narrow window', async ({ page }) => {
  await open(page);
  const side = page.getByTestId('canvas-side');
  await side.getByRole('tab', { name: 'Layers' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(side.getByRole('tab', { name: /^Comments/ })).toBeFocused();
  await expect(page.getByTestId('comments-panel')).toBeVisible();
  await shot(page, 'comments');
  await page.getByTestId('canvas-add').click();
  await shot(page, 'add');
  await page.getByTestId('import-panel').getByRole('button', { name: 'Close' }).click();

  await page.setViewportSize({ width: 834, height: 860 });
  await expect(side).toBeHidden();
  await page.getByTestId('canvas-panels').click();
  await expect(side.getByRole('tab', { name: 'Layers' })).toBeVisible();
  await side.getByRole('tab', { name: 'Versions' }).click();
  await expect(page.getByTestId('versions-panel')).toBeVisible();
  await side.getByRole('button', { name: 'Close' }).first().click();
  await expect(side).toBeHidden();
});

for (const n of [20, 100, 300])
  test(`performance at ${n} items`, async ({ page }) => {
    const t0 = Date.now();
    await page.goto(
      `${BASE}/canvas/00000000-0000-4000-8000-00000000c${String(n).padStart(3, '0')}`,
    );
    const stage = page.getByTestId('canvas-stage');
    await expect(stage).toHaveAttribute('data-ready', 'true');
    const ready = Date.now() - t0;
    const box = (await stage.boundingBox())!;
    await page.evaluate(() => {
      const w = window as unknown as { __gaps: number[]; __end: boolean };
      w.__gaps = [];
      w.__end = false;
      let last = performance.now();
      const tick = (now: number) => {
        w.__gaps.push(now - last);
        last = now;
        if (!w.__end) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    await page.mouse.move(box.x + 60, box.y + 60);
    await page.mouse.down();
    for (let i = 0; i < 60; i++) await page.mouse.move(box.x + 60 + i * 4, box.y + 60 + i * 2);
    await page.mouse.up();
    const gaps = await page.evaluate(() => {
      const w = window as unknown as { __gaps: number[]; __end: boolean };
      w.__end = true;
      return w.__gaps.slice(1).sort((a, b) => a - b);
    });
    const p95 = gaps[Math.floor(gaps.length * 0.95)] ?? 0;
    process.stdout.write(
      `${JSON.stringify({ smc15_perf: { items: n, ready_ms: ready, drag_frame_p95_ms: Math.round(p95) } })}\n`,
    );
    expect(gaps.length).toBeGreaterThan(0);
  });

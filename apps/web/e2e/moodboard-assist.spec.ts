import { mkdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

/**
 * MB-08: Suggest with Tatva AI on the web canvas against the stub (TEST FIXTURES only, no model is
 * called), with CANVAS_E2E=on and MOODBOARD_E2E=on. The assist answers are given here; the rules
 * behind them are in apps/api/test/moodboard-assist.e2e.test.ts. Screenshots at 1440, 834 and 390 px
 * to MOODBOARD_SHOTS.
 */
const on = process.env.CANVAS_E2E === 'on' && process.env.MOODBOARD_E2E === 'on';
const SHOTS = process.env.MOODBOARD_SHOTS;
const BASE = 'http://localhost:3000';
test.skip(!on, 'CANVAS_E2E=on and MOODBOARD_E2E=on only');

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const NOTICE = 'Suggestions only. Colours and picks come from your saves and the Tatva catalogue.';
const palette = [
  { hex: '#c8b89a', name: 'Sand' },
  { hex: '#55604a', name: 'Olive' },
  { hex: '#8a5a3c', name: 'Walnut' },
];
const direction = (name: string) => ({
  name,
  palette,
  materials: ['oak', 'cane'],
  furniture: ['sofa'],
  why: 'Built from your brief for the living room, led by sand.',
  picks: { saves: [id(1)], products: [] },
});
const run = (o: object = {}) => ({
  run_id: id(7),
  brief: { room: 'living' },
  status: 'done',
  message: 'Ready',
  notice: NOTICE,
  directions: [direction('Sand and oak'), direction('Olive and cane')],
  applied_direction: null,
  ...o,
});
const swatches = palette.map((c, i) => ({ ...c, x: i * 170, y: 0, w: 160, h: 200 }));

let answer: ReturnType<typeof run>;
let applied: number;
test.beforeEach(async ({ context, page }, info) => {
  test.skip(info.project.name !== 'desktop', 'one run');
  answer = run();
  applied = 0;
  await page.route('**/api/v1/**', async (route) => {
    const u = new URL(route.request().url());
    const p = u.pathname;
    if (p.endsWith('/realtime/tickets')) return route.fulfill({ status: 503, json: {} });
    if (p.endsWith('/ai/status'))
      return route.fulfill({
        json: {
          enabled: true,
          paused: false,
          consent: {
            required: false,
            given_at: '2026-12-01T00:00:00Z',
            notice_id: id(9),
            notice_version: '1',
          },
          active_run_id: null,
          capabilities: { moodboard: { enabled: true } },
          data_processing_regions: [],
        },
      });
    if (p.endsWith('/assist'))
      return route.request().method() === 'POST'
        ? route.fulfill({ status: 202, json: { run_id: id(7) } })
        : route.fulfill({ json: { run: null } });
    if (/\/assist\/[^/]+\/preview\/\d$/.test(p))
      return route.fulfill({
        json: { items: swatches.map((s) => ({ ...s, picture_url: null })) },
      });
    if (p.endsWith('/apply')) {
      applied += 1;
      const { base_version } = route.request().postDataJSON() as { base_version: number };
      return route.fulfill({
        json: {
          version: base_version + 1,
          merged: false,
          elements: swatches.map(({ x, y, w, h, hex, name }, i) => ({
            id: id(30 + i),
            type: 'swatch',
            parent_id: null,
            z: i + 1,
            x,
            y,
            w,
            h,
            rotation: 0,
            locked: false,
            version: 1,
            file_id: null,
            props: { hex, name, suggested: 'tatva_ai' },
          })),
        },
      });
    }
    if (/\/assist\/[^/]+$/.test(p)) return route.fulfill({ json: answer });
    const r = await route.fetch({ url: `http://127.0.0.1:4100${p}${u.search}` });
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
    await page.screenshot({ path: `${SHOTS}/${name}-${width}.png` });
  }
  await page.setViewportSize({ width: 1440, height: 900 });
};
const open = async (page: Page) => {
  await page.goto(`${BASE}/canvas`);
  await page.getByRole('button', { name: /^New (canvas|moodboard)$/ }).click();
  await page.waitForURL(/\/canvas\/[0-9a-f-]{36}$/);
  await expect(page.getByTestId('canvas-stage')).toHaveAttribute('data-ready', 'true');
  await page.getByTestId('canvas-assist').click();
};

test('suggest, preview, apply with the label, undo', async ({ page }) => {
  test.setTimeout(180_000);
  await open(page);
  const box = page.getByTestId('assist-dialog');
  await expect(box).toContainText(NOTICE);
  await shot(page, 'MB-08-01-brief');
  await box.getByRole('button', { name: /^Suggest/ }).click();
  await expect(box.getByTestId('assist-direction')).toHaveCount(2);
  await shot(page, 'MB-08-03-directions');
  await box.getByRole('button', { name: 'Preview Olive and cane' }).click();
  await expect(box).toContainText('Nothing is on your moodboard yet.');
  await shot(page, 'MB-08-04-preview');
  expect(applied).toBe(0);
  await box.getByRole('button', { name: 'Apply direction' }).click();
  await expect(box).toHaveCount(0);
  expect(applied).toBe(1);
  await expect(page.getByText(/each item marked as a Tatva AI suggestion/)).toBeAttached();
  const layers = page.locator('aside[aria-label="Layers"]');
  await expect(layers).toContainText('Walnut');
  await shot(page, 'MB-08-05-applied');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  // One undo takes the whole direction off.
  await expect(layers).toContainText('Nothing here yet');
  // The other sheets of the moodboard, for the eye.
  await page.getByTestId('canvas-colours').click();
  await shot(page, 'MB-05-palette');
});

test('a failed run says nothing was used and offers to ask again', async ({ page }) => {
  test.setTimeout(120_000);
  answer = run({
    status: 'failed',
    directions: [],
    message: 'Tatva AI could not finish this. Your saves were not changed and nothing was used.',
  });
  await open(page);
  const box = page.getByTestId('assist-dialog');
  await box.getByRole('button', { name: /^Suggest/ }).click();
  await expect(box.getByRole('alert')).toContainText('nothing was used');
  await expect(box.getByRole('button', { name: /^Suggest/ })).toBeEnabled();
});

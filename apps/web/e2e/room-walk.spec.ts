import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { recordedDrawing, recordedStep } from '../src/components/room/testing/recorded-room';
import type { Project, RoomJob } from '../src/components/room-view/types';

/**
 * Walking through the planned room (`lab_room_walk`) in a real browser: at a computer and on a
 * phone, with the light worked out by real workers under the site's own security policy, and that
 * nothing of it is fetched before somebody walks in. ROOM_SHOTS keeps the pictures.
 */
// The checks' machines draw 3D without a graphics card, so one walk at a time and not at a phone's
// triple sharpness. Pictures are kept at double.
test.describe.configure({ mode: 'default' });
test.use({ deviceScaleFactor: process.env.ROOM_SHOTS ? 2 : 1 });
const SLOW = { timeout: 45_000 };

const out = process.env.ROOM_SHOTS;
const shot = async (page: Page, name: string) => {
  if (!out) return;
  mkdirSync(out, { recursive: true });
  await page.screenshot({ path: join(out, `${name}.png`) });
};
/** The room from above in 3D, on the page. */
async function room(page: Page) {
  await page.route('**/api/v1/room/step', async (route) => {
    const { project, job } = route.request().postDataJSON() as {
      project: Project | null;
      job: RoomJob;
    };
    await route.fulfill({ json: await recordedStep(project, job) });
  });
  await page.route('**/api/v1/room/drawing', (route) =>
    route.fulfill({ json: { drawing: recordedDrawing } }),
  );
  await page.goto('http://localhost:3000/studio/room');
  await page.getByLabel('Width, feet').fill('12');
  await page.getByLabel('Length, feet').fill('14');
  await page.getByRole('button', { name: 'Study table' }).click();
  await page.getByRole('button', { name: 'Space for books' }).click();
  await page.getByRole('button', { name: 'Make my plan' }).click();
  await page.getByText('3D', { exact: true }).click({ timeout: 30_000 });
}

for (const [name, viewport, touch] of [
  ['desktop', { width: 1280, height: 800 }, false],
  ['phone', { width: 390, height: 844 }, true],
] as const)
  test.describe(name, () => {
    test.use({ viewport, hasTouch: touch, isMobile: touch });
    test(`the planned room is walked through on a ${name}`, async ({ page }) => {
      test.setTimeout(240_000);
      const problems: string[] = [];
      const files: string[] = [];
      page.on('pageerror', (e) => problems.push(e.message));
      page.on('console', (m) => {
        if (m.type() === 'error') problems.push(m.text());
      });
      page.on('request', (r) => files.push(r.url()));
      await room(page);
      const stand = page.getByRole('button', { name: 'Stand inside' });
      await expect(stand).toBeVisible({ timeout: 30_000 });
      const before = files.length;
      await stand.click();
      const walk = page.getByRole('dialog');
      await expect(walk.getByRole('status')).toHaveText('Working out the light in your room');
      await expect(walk.getByRole('button', { name: 'Evening' })).toBeVisible({ timeout: 90_000 });
      expect(files.length).toBeGreaterThan(before);
      await shot(page, `walk-${name}-day`);

      const canvas = walk.locator('canvas');
      const look = () => canvas.evaluate((c) => c.dataset.at!);
      const start = await look();
      if (touch) {
        const pad = (await walk.locator('[class*="pad"]').boundingBox())!;
        await page.mouse.move(pad.x + 48, pad.y + 48);
        await page.mouse.down();
        await page.mouse.move(pad.x + 48, pad.y + 8);
        await expect.poll(look, SLOW).not.toBe(start);
        await page.mouse.up();
      } else {
        await canvas.focus();
        await page.keyboard.down('ArrowUp');
        await expect.poll(look, SLOW).not.toBe(start);
        await page.keyboard.up('ArrowUp');
      }
      await walk.getByRole('button', { name: 'Wardrobe' }).click();
      await walk.getByRole('button', { name: 'Evening' }).click();
      await expect(walk.getByRole('button', { name: 'Evening' })).toHaveAttribute('aria-pressed', 'true', SLOW); // prettier-ignore
      await page.waitForTimeout(4_000);
      await shot(page, `walk-${name}-evening`);
      await walk.getByRole('button', { name: 'What is only for the look?' }).click();
      await expect(walk.getByText('They are not in your plan or its price.')).toBeVisible(SLOW);
      await shot(page, `walk-${name}-about`);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
      ).toBeLessThanOrEqual(0);

      await page.keyboard.press('Escape');
      await expect(walk).toHaveCount(0, SLOW);
      await expect(stand).toBeFocused(SLOW);
      expect(problems).toEqual([]);
    });
  });

test('a device whose helpers do not start shows the plain view instead', async ({ page }) => {
  test.setTimeout(90_000);
  await page.addInitScript(() => {
    (window as { Worker?: unknown }).Worker = undefined;
  });
  await room(page);
  await page.getByRole('button', { name: 'Stand inside' }).click({ timeout: 30_000 });
  await expect(page.getByRole('button', { name: 'See it from above' })).toBeVisible({ timeout: 60_000 }); // prettier-ignore
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('the page inside the phone app draws the room it is handed, and says when the person goes back', async ({
  page,
}) => {
  test.setTimeout(150_000);
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(e.message));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    const w = window as unknown as { said: string[]; ReactNativeWebView: object };
    w.said = [];
    w.ReactNativeWebView = { postMessage: (m: string) => w.said.push(m) };
  });
  const said = () => page.evaluate(() => (window as unknown as { said: string[] }).said.join());
  await page.goto('http://localhost:3000/studio/room/phone-walk');
  await expect.poll(said).toContain('listening');
  await page.evaluate(
    (drawing) => window.postMessage(JSON.stringify({ v: 1, type: 'walk', drawing }), '*'),
    recordedDrawing,
  );
  const walk = page.getByRole('dialog');
  await expect(walk.getByRole('button', { name: 'Evening' })).toBeVisible({ timeout: 90_000 });
  await shot(page, 'walk-in-app');
  await walk.getByRole('button', { name: 'Back to your plan' }).click();
  await expect.poll(said, SLOW).toContain('closed');
  expect(problems).toEqual([]);
});

import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { LOOK_PICTURE_LABEL, type PlanScene } from '@tatva/contracts';
import { recordedDrawing, recordedStep } from '../src/components/room/testing/recorded-room';
import type { Project, RoomJob } from '../src/components/room-view/types';

/**
 * A look chosen from pictures in a real browser. It is shown on the measured room before it
 * is made, the price moves only on a yes, and the page works when no picture can be loaded.
 * ROOM_SHOTS keeps the pictures.
 */
const out = process.env.ROOM_SHOTS;
const shot = async (page: Page, name: string, fullPage = false) => {
  if (!out) return;
  mkdirSync(out, { recursive: true });
  await page.screenshot({ path: join(out, `look-${name}.png`), fullPage });
};
const sideways = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

async function open(page: Page) {
  // Recorded steps answer in place of the server.
  await page.route('**/api/v1/room/step', async (route) => {
    const { project, job } = route.request().postDataJSON() as {
      project: Project | null;
      job: RoomJob;
    };
    await route.fulfill({ json: await recordedStep(project, job) });
  });
  await page.route('**/api/v1/room/drawing', async (route) => {
    const { scene, finish } = route.request().postDataJSON() as {
      scene: PlanScene;
      finish: string;
    };
    await route.fulfill({ json: { drawing: recordedDrawing } });
  });
  await page.goto('http://localhost:3000/studio/room');
  await page.getByLabel('Width, feet').fill('12');
  await page.getByLabel('Length, feet').fill('14');
  await page.getByRole('button', { name: 'Study table' }).click();
  await page.getByRole('button', { name: 'Space for books' }).click();
  await page.getByRole('button', { name: 'Make my plan' }).click();
  const price = page.getByRole('region', { name: 'Price and changes' }).locator('strong');
  await expect(price).toHaveText(/^Rs\s/, { timeout: 30_000 });
  await page.getByText('Look', { exact: true }).click();
  return price;
}

for (const [name, viewport] of [
  ['desktop', { width: 1440, height: 900 }],
  ['phone', { width: 390, height: 844 }],
] as const)
  test(`a look from a picture, seen on the measured room, on a ${name}`, async ({ page }) => {
    test.setTimeout(90_000);
    const problems: string[] = [];
    page.on('pageerror', (e) => problems.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error' && /Content Security Policy|Worker/i.test(m.text()))
        problems.push(m.text());
    });
    await page.setViewportSize(viewport);
    const price = await open(page);
    const before = await price.innerText();
    const pictures = page.locator('figure img');
    await expect(pictures).toHaveCount(12);
    await expect(page.getByText(LOOK_PICTURE_LABEL, { exact: true })).toHaveCount(12);
    for (const p of await pictures.all()) {
      await p.scrollIntoViewIfNeeded();
      await expect
        .poll(() => p.evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth))
        .toBe(900);
    }
    await page.evaluate(() => {
      window.scrollTo(0, 0);
      for (const s of document.querySelectorAll('[aria-label^="Pictures"]')) s.scrollLeft = 0;
    });
    expect(await sideways(page)).toBeLessThanOrEqual(0);
    await shot(page, `${name}-1-looks`, true);

    const walnut = page.getByRole('region', { name: 'Dark walnut and grey' });
    await walnut.getByRole('button', { name: 'See it in my room' }).click();
    const sheet = page.getByRole('dialog');
    await expect(sheet.getByText('Nothing has changed yet', { exact: false })).toBeVisible({
      timeout: 30_000,
    });
    // "Stand inside" appears once the whole room is drawn, with nothing of the plan missing.
    await expect(sheet.getByRole('button', { name: 'Stand inside' })).toBeVisible({
      timeout: 30_000,
    });
    await expect(price).toHaveText(before);
    await shot(page, `${name}-2-sheet`);
    await sheet.getByRole('button', { name: 'Make this change' }).click();
    await expect(sheet).toBeHidden({ timeout: 30_000 });
    await expect(price).not.toHaveText(before);
    const inside = page.getByRole('button', { name: 'Stand inside' });
    await expect(inside).toBeVisible({ timeout: 30_000 });
    await page.evaluate(() => window.scrollTo(0, 0));
    await shot(page, `${name}-3-room`);
    await inside.click();
    await shot(page, `${name}-4-inside`);
    await page.getByText('Plan', { exact: true }).click();
    await shot(page, `${name}-5-plan`);
    await page.getByRole('button', { name: 'Open version 1' }).click();
    await expect(price).toHaveText(before, { timeout: 30_000 });
    expect(await sideways(page)).toBeLessThanOrEqual(0);
    expect(problems).toEqual([]);
  });

test('a look can be chosen when no picture loads', async ({ page }) => {
  test.setTimeout(90_000);
  await page.route('**/room-looks/**', (route) => route.abort());
  const price = await open(page);
  const before = await price.innerText();
  await expect(page.getByText(LOOK_PICTURE_LABEL, { exact: true })).toHaveCount(12);
  await shot(page, 'no-pictures');
  const teak = page.getByRole('region', { name: 'Honey teak and terracotta' });
  await teak.getByRole('button', { name: 'See it in my room' }).click();
  const sheet = page.getByRole('dialog');
  await sheet.getByRole('button', { name: 'Make this change' }).click({ timeout: 30_000 });
  await expect(price).not.toHaveText(before, { timeout: 30_000 });
});

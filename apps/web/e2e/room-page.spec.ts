import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import type { PlanScene } from '@tatva/contracts';
import { recordedDrawing, recordedStep } from '../src/components/room/testing/recorded-room';
import type { Project, RoomJob } from '../src/components/room-view/types';

/**
 * The room page in a real browser: two sizes, a plan with a price, a change that is shown
 * before it is made, 3D, versions, and the same room after a reload. ROOM_SHOTS keeps the pictures.
 */
const out = process.env.ROOM_SHOTS;
const shot = async (page: Page, name: string) => {
  if (!out) return;
  mkdirSync(out, { recursive: true });
  await page.screenshot({
    path: join(out, `${name}.png`),
    fullPage: name.includes('start') || name.includes('room'),
  });
};
const sideways = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

for (const [name, viewport] of [
  ['desktop', { width: 1440, height: 900 }],
  ['phone', { width: 390, height: 844 }],
] as const)
  test(`one bedroom, changed and kept, on a ${name}`, async ({ page }) => {
    test.setTimeout(90_000);
    const problems: string[] = [];
    page.on('pageerror', (e) => problems.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error' && /Content Security Policy|Worker/i.test(m.text()))
        problems.push(m.text());
    });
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
    await page.setViewportSize(viewport);
    await page.goto('http://localhost:3000/studio/room');
    await page.getByLabel('Width, feet').fill('12');
    await page.getByLabel('Length, feet').fill('14');
    await page.getByRole('button', { name: 'Study table' }).click();
    await page.getByRole('button', { name: 'Space for books' }).click();
    await shot(page, `${name}-1-start`);
    await page.getByRole('button', { name: 'Make my plan' }).click();

    const side = page.getByRole('region', { name: 'Price and changes' });
    const price = side.locator('strong');
    await expect(price).toHaveText(/^Rs\s/, { timeout: 30_000 });
    const before = await price.innerText();
    expect(await sideways(page)).toBeLessThanOrEqual(0);
    await shot(page, `${name}-2-room`);

    await page.getByRole('button', { name: 'Make the wardrobe 300 mm wider' }).click();
    const sheet = page.getByRole('dialog');
    await expect(sheet.getByText('Nothing has changed yet', { exact: false })).toBeVisible({
      timeout: 30_000,
    });
    await shot(page, `${name}-3-change`);
    await sheet.getByRole('button', { name: 'Make this change' }).click();
    await expect(sheet).toBeHidden({ timeout: 30_000 });
    await expect(price).not.toHaveText(before);
    const after = await price.innerText();

    await page.reload();
    await expect(price).toHaveText(after);
    await page.getByText('3D', { exact: true }).click();
    // "Stand inside" appears once the whole room is drawn, with nothing of the plan missing.
    const stand = page.getByRole('button', { name: 'Stand inside' });
    await expect(stand).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText('is not drawn in 3D', { exact: false })).toBeHidden();
    await shot(page, `${name}-4-3d`);
    await stand.click();
    await shot(page, `${name}-5-inside`);
    await page.getByRole('button', { name: 'Open version 1' }).click();
    await expect(price).toHaveText(before, { timeout: 30_000 });
    expect(await sideways(page)).toBeLessThanOrEqual(0);
    expect(problems).toEqual([]);
  });

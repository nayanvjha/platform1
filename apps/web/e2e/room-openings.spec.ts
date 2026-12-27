import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { CSRF_COOKIE } from '@tatva/contracts';
import { recordedRoom, recordedStep } from '../src/components/room/testing/recorded-room';
import type { Project, RoomJob } from '../src/components/room-view/types';

/**
 * A person says where the door and the window are, with a finger, a mouse or
 * the keyboard alone, and starts from a room of a plan of theirs. ROOM_SHOTS keeps the pictures.
 */
const out = process.env.ROOM_SHOTS;
const shot = async (page: Page, name: string) => {
  if (!out) return;
  mkdirSync(out, { recursive: true });
  await page.screenshot({ path: join(out, `${name}.png`), fullPage: true });
};
const sideways = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const PLAN = '55555555-5555-4555-8555-555555555555';

/** Recorded steps answer, and what was asked is kept. */
async function engine(page: Page) {
  const told: { words: string; project: Project }[] = [];
  await page.route('**/api/v1/room/step', async (route) => {
    const { project, job } = route.request().postDataJSON() as {
      project: Project | null;
      job: RoomJob;
    };
    const done = await recordedStep(project, job);
    if (job.do === 'start') told.push({ words: job.words, project: done.project });
    await route.fulfill({ json: done });
  });
  return told;
}
const drawing = (page: Page) => page.getByRole('group', { name: /Your empty room from above/ });
/** A point of the drawing in the room's own millimetres, on the screen. */
const point = (page: Page, x: number, y: number) =>
  drawing(page).evaluate(
    (el, p) => {
      const q = new DOMPoint(p.x, p.y).matrixTransform((el as SVGSVGElement).getScreenCTM()!);
      return { x: q.x, y: q.y };
    },
    { x, y },
  );

test.describe('with a finger on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, deviceScaleFactor: 2 });
  test('taps a wall, slides, and gets a plan with the door there', async ({ page }) => {
    test.setTimeout(90_000);
    const told = await engine(page);
    await page.goto('http://localhost:3000/studio/room');
    await page.getByLabel('Width, feet').fill('12');
    await page.getByLabel('Length, feet').fill('14');
    await drawing(page).scrollIntoViewIfNeeded();
    const wall = await point(page, 0, 1_500);
    await page.touchscreen.tap(wall.x, wall.y);
    const door = page.getByRole('slider', { name: 'Door on the left wall' });
    await expect(door).toHaveAttribute('aria-valuenow', '1041');
    // Large enough to hold with a finger.
    const box = (await door.boundingBox())!;
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);

    // A real finger: the page must not scroll away under it.
    const [from, to] = [await point(page, 0, 1_500), await point(page, 0, 600)];
    const cdp = await page.context().newCDPSession(page);
    const touch = (type: string, p?: { x: number; y: number }) =>
      cdp.send('Input.dispatchTouchEvent', {
        type: type as 'touchStart',
        touchPoints: p ? [p] : [],
      });
    const before = await page.evaluate(() => window.scrollY);
    await touch('touchStart', from);
    for (let i = 1; i <= 6; i++)
      await touch('touchMove', { x: from.x, y: from.y + ((to.y - from.y) * i) / 6 });
    await touch('touchEnd');
    expect(await page.evaluate(() => window.scrollY)).toBe(before);
    await expect(door).toHaveAttribute('aria-valuenow', '152');

    await page.getByRole('radio', { name: 'Window' }).click();
    const top = await point(page, 1_829, 0);
    await page.touchscreen.tap(top.x, top.y);
    await expect(page.getByRole('slider', { name: 'Window on the top wall' })).toBeVisible();
    expect(await sideways(page)).toBeLessThanOrEqual(0);
    await shot(page, 'openings-phone-1-form');
    await page.getByRole('button', { name: 'Make my plan' }).click();
    const price = page.getByRole('region', { name: 'Price and changes' }).locator('strong');
    await expect(price).toHaveText(/^Rs\s/, { timeout: 30_000 });
    await shot(page, 'openings-phone-2-plan');
    // Where they stand is what the person said, so nothing is left for Tatva to assume.
    expect(told[0]!.words).toContain('door on the left wall is 152 mm');
    expect(told[0]!.words).toMatch(/window on the top wall is \d+ mm/);
  });
});

test('works with the keyboard alone', async ({ page }) => {
  test.setTimeout(90_000);
  const told = await engine(page);
  await page.goto('http://localhost:3000/studio/room');
  const focused = () =>
    page.evaluate(() => {
      const e = document.activeElement!;
      const label = (e as HTMLInputElement).labels?.[0]?.textContent;
      return e.getAttribute('aria-label') ?? label ?? e.textContent?.trim() ?? '';
    });
  const tabTo = async (name: RegExp) => {
    for (let i = 0; i < 60; i++) {
      if (name.test(await focused())) return;
      await page.keyboard.press('Tab');
    }
    throw new Error(`never reached ${name}`);
  };
  await tabTo(/^Width, feet/);
  await page.keyboard.type('12');
  await tabTo(/^Length, feet/);
  await page.keyboard.type('14');
  await tabTo(/^Door$/);
  // Nothing is chosen yet, so the wall buttons start at the first one.
  await tabTo(/^Top$/);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Shift+Tab');
  await expect.poll(focused).toMatch(/^Door on the right wall/);
  await page.keyboard.press('Home');
  await page.keyboard.press('PageDown');
  await page.keyboard.press('ArrowDown');
  await tabTo(/^Feet/);
  await expect(page.getByLabel('Inches', { exact: true })).toHaveValue('1');
  await tabTo(/^Make my plan$/);
  await page.keyboard.press('Enter');
  const price = page.getByRole('region', { name: 'Price and changes' }).locator('strong');
  await expect(price).toHaveText(/^Rs\s/, { timeout: 30_000 });
  expect(told[0]!.words).toContain('The door on the right wall is 330 mm from the top corner.');
  // The other one was left to Tatva, so nothing is said about it.
  expect(told[0]!.words).not.toMatch(/window on the/);
});

test('starts from a room of a plan the member has', async ({ page, context }) => {
  test.setTimeout(90_000);
  const told = await engine(page);
  await context.addCookies([
    { name: CSRF_COOKIE, value: 'x', url: 'https://localhost:3000', secure: true, sameSite: 'Lax' },
  ]);
  const row = {
    id: PLAN,
    title: 'Our flat',
    current_version: 1,
    status: 'user_edited',
    errors: 0,
    warnings: 0,
    updated_at: '2026-12-27T03:00:00.000Z',
  };
  await page.route('**/api/v1/plans', (r) => r.fulfill({ json: { items: [row] } }));
  await page.route(`**/api/v1/plans/${PLAN}`, (r) =>
    r.fulfill({
      json: { ...row, scene: recordedRoom().versions[0]!.scene, findings: [], ladder: [] },
    }),
  );
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('http://localhost:3000/studio/room');
  await page.getByRole('button', { name: 'Our flat' }).click();
  await expect(
    page.getByText('Nobody has measured it in the room', { exact: false }),
  ).toBeVisible();
  await expect(page.getByRole('slider')).toBeVisible();
  await shot(page, 'openings-desktop-3-from-a-plan');
  await page.getByRole('button', { name: 'Make my plan' }).click();
  const price = page.getByRole('region', { name: 'Price and changes' }).locator('strong');
  await expect(price).toHaveText(/^Rs\s/, { timeout: 30_000 });
  expect(told[0]!.words).toMatch(/The ceiling is \d+ mm high\. The door on the/);
});

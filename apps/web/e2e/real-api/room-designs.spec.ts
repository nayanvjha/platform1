import { expect, test } from '@playwright/test';
import { keepSwitches, query } from './db';
import { routeToRealApi, WEB } from './helpers';
import { madeRooms } from './made-room';

/**
 * Three designs for the look of a planned bedroom, through the page and the API, for a person who
 * is not signed in. The room service is a stand-in with made-up designs. SHOTS_DIR keeps the screens.
 */
keepSwitches();

test('a guest sees three designs for their own room, says what they like and keeps their plan', async ({
  page,
}) => {
  await query(
    `UPDATE settings SET value = '{"enabled":true}'::jsonb
      WHERE key IN ('features.lab_room_page', 'features.lab_room_designs', 'features.lab_room_furnish')`,
  );
  const [room] = await madeRooms();
  await routeToRealApi(page);
  await page.goto(`${WEB}/studio/room`);
  await page.evaluate((r) => localStorage.setItem('tatva-room-1', r), JSON.stringify(room));
  await page.reload();
  const shot = async (name: string) => {
    if (process.env.SHOTS_DIR)
      await page.screenshot({ path: `${process.env.SHOTS_DIR}/${name}.png`, fullPage: true });
  };
  await page.getByText('Look', { exact: true }).click();
  const designs = page.getByRole('region', { name: 'Three designs for this room' });
  await expect(designs.getByRole('heading', { level: 3 })).toHaveCount(3, { timeout: 30_000 });
  await expect
    .poll(() =>
      designs
        .locator('img')
        .first()
        .evaluate((i) => (i as HTMLImageElement).naturalWidth),
    ) // prettier-ignore
    .toBeGreaterThan(0);
  await expect(designs.getByText('not in your price')).toBeVisible();
  await shot('01-designs');
  await designs.getByText('Why this design').first().click();
  await designs.getByText('What it is made of').first().click();
  await shot('02-why');

  await designs.getByLabel('What do you like, or never want?').fill('deep green, no blue');
  const answered = page.waitForResponse((r) => r.url().endsWith('/room/designs'));
  await designs.getByRole('button', { name: 'Show designs' }).click();
  expect((await answered).status()).toBe(200);
  await expect(designs.getByText('Working out three designs')).toHaveCount(0);
  await expect(designs.getByRole('heading', { level: 3 })).toHaveCount(3);
  await shot('03-words');
  // Furniture and ceiling too: a second choice beside the plain designs, in the same words.
  await designs.getByRole('button', { name: 'Furniture and ceiling too' }).click();
  await expect(designs.getByText('A maker has to confirm every piece')).toBeVisible();
  await designs.getByText('Furniture and lamps', { exact: true }).first().click();
  await designs.getByText('Walls, ceiling and fan', { exact: true }).first().click();
  await expect(designs.getByText('1,200 × 600 × 740 mm').first()).toBeVisible();
  await shot('04-furniture');
  for (const width of [390, 768]) {
    await page.setViewportSize({ width, height: 844 });
    const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    expect(over, `at ${width}`).toBeLessThanOrEqual(0);
    await shot(`04-at-${width}`);
  }
  const kept = await page.evaluate(() => localStorage.getItem('tatva-room-1'));
  expect((JSON.parse(kept!) as { versions: unknown[] }).versions).toHaveLength(1);
});

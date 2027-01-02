import { expect, test } from '@playwright/test';
import { keepSwitches, query } from './db';
import { PHONES, signInBrowser, WEB } from './helpers';
import { madeRooms } from './made-room';

/**
 * A realistic picture of a planned bedroom, the whole way: the page, the API, the queue, the worker
 * and the private file. The image model and the room service are stand-ins, so nothing is paid and
 * the picture itself says nothing. SHOTS_DIR keeps the screens.
 */
test.skip(({ viewport }) => (viewport?.width ?? 0) < 1000, 'desktop only');
keepSwitches();

test('a tester agrees, and gets one picture of their own room', async ({ page }) => {
  await query(
    `UPDATE settings SET value = '{"enabled":true}'::jsonb
      WHERE key IN ('features.ai', 'features.lab_room_page', 'features.lab_room_picture')`,
  );
  await query(
    `UPDATE settings SET value = value || '{"plan_render":true}'::jsonb WHERE key = 'ai.capabilities'`,
  );
  const me = await signInBrowser(page, PHONES.estimateOwner, 'Asha Rao');
  const [room] = await madeRooms();
  await page.evaluate((r) => localStorage.setItem('tatva-room-1', r), JSON.stringify(room));
  const shot = async (name: string) => {
    if (process.env.SHOTS_DIR)
      await page.screenshot({ path: `${process.env.SHOTS_DIR}/${name}.png`, fullPage: true });
  };
  const open = async () => {
    await page.goto(`${WEB}/studio/room`);
    await page.getByText('Picture', { exact: true }).click();
  };

  await open();
  await expect(page.getByText('open to a few people first')).toBeVisible();
  await query(
    `UPDATE settings SET value = jsonb_build_object('testers', jsonb_build_array($1::text), 'accounts', '{}'::jsonb)
      WHERE key = 'ai.credits'`,
    [me.id],
  );
  await open();
  await shot('01-ask');
  await page.getByRole('button', { name: 'Make the picture' }).click();
  await expect(page.getByText('What is sent: a drawing of this room')).toBeVisible();
  await shot('02-agree');
  await page.getByRole('button', { name: 'Agree and continue' }).click();
  const img = page.getByRole('img', { name: /^Tatva AI picture of your room/ });
  await expect(img).toBeVisible({ timeout: 60_000 });
  await expect
    .poll(() => img.evaluate((i) => (i as HTMLImageElement).naturalWidth))
    .toBeGreaterThan(0);
  await expect(page.getByText('Not measured against your plan')).toBeVisible();
  await expect(page.getByText('Not in your plan and not in the price: curtains, a rug.')).toBeVisible(); // prettier-ignore
  await shot('03-picture');

  // Opened again it is the same picture, and what the model was told is kept nowhere.
  await open();
  await expect(img).toBeVisible();
  const runs = await query<{ all: string }>(
    `SELECT row_to_json(r)::text AS all FROM ai_runs r WHERE params->>'kind' = 'home_room_picture'`,
  );
  expect(runs).toHaveLength(1);
  expect(runs[0]!.all).not.toContain('Make this drawing look real');
});

test('a tester has the design they like made into a picture, within their limit', async ({
  page,
}) => {
  await query(
    `UPDATE settings SET value = '{"enabled":true}'::jsonb
      WHERE key IN ('features.ai', 'features.lab_room_page', 'features.lab_room_picture',
                    'features.lab_room_designs', 'features.lab_room_furnish')`,
  );
  await query(
    `UPDATE settings SET value = value || '{"plan_render":true}'::jsonb WHERE key = 'ai.capabilities'`,
  );
  const me = await signInBrowser(page, PHONES.estimateOwner, 'Asha Rao');
  await query(`DELETE FROM ai_runs WHERE params->>'kind' = 'home_room_picture'`);
  await query(
    `UPDATE settings SET value = jsonb_build_object('testers', jsonb_build_array($1::text), 'accounts', '{}'::jsonb)
      WHERE key = 'ai.credits'`,
    [me.id],
  );
  await query(
    `UPDATE settings SET value = value || '{"each":1}'::jsonb WHERE key = 'ai.room_pictures'`,
  );
  const [room] = await madeRooms();
  await page.evaluate((r) => localStorage.setItem('tatva-room-1', r), JSON.stringify(room));
  const shot = async (name: string) => {
    if (process.env.SHOTS_DIR)
      await page.screenshot({ path: `${process.env.SHOTS_DIR}/${name}.png`, fullPage: true });
  };
  const open = async () => {
    await page.goto(`${WEB}/studio/room`);
    await page.getByText('Look', { exact: true }).click();
  };
  await open();
  await expect(page.getByText('Picture', { exact: true })).toHaveCount(0);
  const ask = page.getByRole('button', { name: /^See it as a real picture/ });
  await expect(ask).toHaveCount(3);
  await expect(page.getByText('You can have 1 more picture for now.')).toBeVisible();
  await page.getByRole('button', { name: 'Furniture and ceiling too' }).click();
  await expect(page.getByText('A maker has to confirm every piece')).toBeVisible();
  await shot('04-designs');
  const title = (await ask.nth(1).getAttribute('aria-label'))!.replace(/^.*?: /, '');
  await ask.nth(1).click();
  const img = page.getByRole('img', { name: `Tatva AI picture of your room as “${title}”` });
  const agree = page.getByRole('button', { name: 'Agree and continue' });
  await expect(agree.or(page.getByText('Tatva AI is making the picture of')).first()).toBeVisible();
  if (await agree.isVisible()) {
    await shot('05-agree');
    await agree.click();
  }
  await expect(img).toBeVisible({ timeout: 60_000 });
  await expect
    .poll(() => img.evaluate((i) => (i as HTMLImageElement).naturalWidth))
    .toBeGreaterThan(0);
  await expect(page.getByText('Not measured against your plan')).toBeVisible();
  await expect(page.getByText('You have had all your pictures for now.')).toBeVisible();
  await expect(ask.first()).toBeDisabled();
  await shot('06-picture');

  // Opened again it is there without a press, and nothing more was made.
  await open();
  await expect(img).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(over).toBeLessThanOrEqual(0);
  await shot('07-phone');
  const runs = await query<{ all: string }>(
    `SELECT row_to_json(r)::text AS all FROM ai_runs r WHERE params->>'kind' = 'home_room_picture'`,
  );
  expect(runs).toHaveLength(1);
  expect(runs[0]!.all).not.toContain('Make this drawing look real');
});

test('a tester has ideas written in their own words, and sees one once it was checked', async ({
  page,
}) => {
  await query(
    `UPDATE settings SET value = '{"enabled":true}'::jsonb
      WHERE key IN ('features.ai', 'features.lab_room_page', 'features.lab_room_picture',
                    'features.lab_room_designs', 'features.lab_room_furnish', 'features.lab_room_ideas')`,
  );
  await query(
    `UPDATE settings SET value = value || '{"plan_render":true,"room_talk":true,"room_check":true}'::jsonb
      WHERE key = 'ai.capabilities'`,
  );
  const fake = { primary: 'fake', model_id: 'fake-text-1', region: 'local' };
  await query(`UPDATE settings SET value = value || $1::text::jsonb WHERE key = 'ai.routes'`, [
    JSON.stringify({ room_talk: fake, room_check: fake }),
  ]);
  const me = await signInBrowser(page, PHONES.estimateOwner, 'Asha Rao');
  await query(`DELETE FROM ai_runs WHERE params->>'kind' = 'home_room_picture'`);
  const credit = { paise: 100000, from: '2026-01-01T00:00:00Z', until: '2099-01-01T00:00:00Z', who: 'testers', person_paise: 50000 }; // prettier-ignore
  await query(`UPDATE settings SET value = $1::text::jsonb WHERE key = 'ai.credits'`, [
    JSON.stringify({ testers: [me.id], accounts: { fake: credit } }),
  ]);
  const [room] = await madeRooms();
  await page.evaluate((r) => localStorage.setItem('tatva-room-1', r), JSON.stringify(room));
  const shot = async (name: string) => {
    if (process.env.SHOTS_DIR)
      await page.screenshot({ path: `${process.env.SHOTS_DIR}/${name}.png`, fullPage: true });
  };
  await page.goto(`${WEB}/studio/room`);
  await page.getByText('Look', { exact: true }).click();
  await page.getByRole('button', { name: 'Ideas by Tatva AI' }).click();
  await page.getByLabel('What do you like, or never want?').fill('like painted tiles after rain');
  await page.getByRole('button', { name: 'Write three ideas' }).click();
  const agree = page.getByRole('button', { name: 'Agree and continue' });
  const first = page.getByRole('heading', { name: 'Idea One' });
  await expect(agree.or(first).first()).toBeVisible({ timeout: 30_000 });
  if (await agree.isVisible()) await agree.click();
  await expect(first).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('Nothing here is in your plan or your price')).toBeVisible();
  await shot('08-ideas');
  await page.getByRole('button', { name: 'See it as a real picture: Idea Two' }).click();
  const img = page.getByRole('img', { name: 'Tatva AI picture of your room as “Idea Two”' });
  await expect(img).toBeVisible({ timeout: 60_000 });
  await shot('09-idea-picture');
  await page.setViewportSize({ width: 390, height: 844 });
  const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(over).toBeLessThanOrEqual(0);
  await shot('10-idea-phone');
  const runs = await query<{ all: string }>(
    `SELECT row_to_json(r)::text AS all FROM ai_runs r
      WHERE capability = 'room_talk' AND prompt_version = 'room-ideas-1' AND user_id = $1`,
    [me.id],
  );
  expect(runs).toHaveLength(1);
  expect(runs[0]!.all).not.toContain('painted tiles');
});

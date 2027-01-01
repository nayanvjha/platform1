import { expect, test } from '@playwright/test';
import { expectNoSeriousAxe } from './ai-workspace-helpers';

/**
 * HZ-11 FR-3: the badges on a public profile. The page is drawn by the server, so the badges come
 * from the stub (PRO_HOME_E2E=on); the rules that grant them are in apps/api/test. TEST FIXTURES only.
 */
test.skip(process.env.PRO_HOME_E2E !== 'on', 'PRO_HOME_E2E=on only');

test('each badge opens to its meaning, its numbers and its date', async ({ page }) => {
  await page.goto('http://localhost:3000/professionals/rohit-bansal');
  const badges = page.getByRole('list', { name: 'Badges from Tatva' });
  await expect(badges.locator('details')).toHaveCount(2);
  const quick = badges.locator('details', { hasText: 'Replies within 4 hours' });
  await expect(quick.getByText('The median time to the first reply.')).toBeHidden();
  // By keyboard, as well as by a tap.
  await quick.locator('summary').focus();
  await page.keyboard.press('Enter');
  await expect(quick.getByText('The median time to the first reply.')).toBeVisible();
  await expect(quick.locator('dd')).toHaveText(['14', '2 h']);
  await expect(quick).toContainText('Given by Tatva on 12 Dec 2026. Badges cannot be bought.');
  await quick.locator('summary').click();
  await expect(quick.getByText('The median time to the first reply.')).toBeHidden();
  const box = await quick.locator('summary').boundingBox();
  expect(box!.height).toBeGreaterThanOrEqual(44);
  await badges.locator('summary').first().click();
  await expectNoSeriousAxe(page);
});

test('the open sheet fits a small phone', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('http://localhost:3000/professionals/rohit-bansal');
  const badges = page.getByRole('list', { name: 'Badges from Tatva' });
  for (const s of await badges.locator('summary').all()) await s.click();
  await expect(badges.getByText('Badges cannot be bought.').last()).toBeVisible();
  const wide = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(wide).toBeLessThanOrEqual(0);
});

test('the contact buttons stand one above the other, at every width', async ({ page }) => {
  for (const width of [360, 820, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('http://localhost:3000/professionals/rohit-bansal');
    const actions = page.locator('#profile-actions');
    const ask = actions.getByRole('link', { name: 'Request a consultation' });
    await expect(ask).toBeVisible();
    // One line of words in a button as wide as its card, never squeezed into a tall block.
    const [button, card] = [(await ask.boundingBox())!, (await actions.boundingBox())!];
    expect(button.height).toBeLessThanOrEqual(64);
    expect(button.width).toBeGreaterThan(card.width * 0.8);
  }
});

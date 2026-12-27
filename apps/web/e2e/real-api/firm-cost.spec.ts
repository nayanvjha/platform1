import { expect, test, type Page } from '@playwright/test';
import { keepSwitches, query } from './db';
import { PHONES, WEB, must, signInBrowser } from './helpers';
import { madeRooms } from './made-room';

/**
 * A firm opens what a design costs, puts in its own rate, tries another board and makes it a
 * new version. The room, the firm and every rate are made up. SHOTS_DIR keeps the screens.
 */
if (process.env.SHOTS_DIR) test.use({ deviceScaleFactor: 2 });
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS_DIR)
    await page.screenshot({
      path: `${process.env.SHOTS_DIR}/${name}.png`,
      animations: 'disabled',
      fullPage: true,
    });
};
const wide = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

keepSwitches();

test('a firm prices a design at its own rates and tries another board', async ({ page }, info) => {
  test.skip(info.project.name !== 'real-api', 'desktop only; the phone width is set below');
  test.setTimeout(150_000);
  page.setDefaultTimeout(15_000);
  await query(
    `UPDATE settings SET value = '{"enabled":true}'::jsonb
      WHERE key IN ('features.lab_firms', 'features.lab_cost_sheet')`,
  );
  await signInBrowser(page, PHONES.sharePhone, 'Meera Owner');
  const firm = await must<{ id: string }>(page, 201, 'POST', '/firms', {
    business_name: 'Neem Interiors',
  });
  const [project] = await madeRooms();
  await must(page, 200, 'PUT', `/firms/${firm.id}/intelligence/projects/${project.id}`, {
    project,
    revision: null,
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${WEB}/firm/${firm.id}`);
  await page.getByRole('link', { name: 'Designs and their cost' }).click();
  await page.getByRole('link', { name: /Bedroom/ }).click();
  const total = page.getByTestId('cost-total');
  await expect(total).toBeVisible();
  const before = await total.textContent();
  await expect(page.getByText(/lines on example rates/)).toBeVisible();
  await shot(page, 'cost-1440');

  await page
    .getByRole('button', { name: 'Change the rate of Handles and pulls, Wardrobe' })
    .click();
  await page.getByLabel(/^Your rate in rupees/).fill('220');
  await shot(page, 'cost-rate-1440');
  await page.getByRole('button', { name: 'Save the rate' }).click();
  await expect(page.getByText(/your rate is saved/)).toBeVisible();
  await expect(total).not.toHaveText(before!);

  await page.getByLabel('Board or finish').selectOption({ label: 'MR plywood' });
  await expect(page.getByTestId('swap-difference')).toContainText('less, GST included');
  await shot(page, 'cost-swap-1440');
  expect(await wide(page)).toBeLessThanOrEqual(0);

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByTestId('swap-difference')).toBeVisible();
  expect(await wide(page)).toBeLessThanOrEqual(0);
  await shot(page, 'cost-swap-390');
  await page.getByRole('button', { name: 'Make it a new version' }).click();
  await expect(page.getByText('Made as version 2. Version 1 is kept.')).toBeVisible();
  await shot(page, 'cost-390');

  // The first version still has its price, with the rate it had when the second was made.
  await page.getByLabel('Version').selectOption('1');
  await expect(page.getByText('It keeps the rates it had', { exact: false })).toBeVisible();
  await expect(page.getByRole('button', { name: /the rate of/ })).toHaveCount(0);

  await query(
    `UPDATE settings SET value = '{"enabled":false}'::jsonb WHERE key = 'features.lab_cost_sheet'`,
  );
});

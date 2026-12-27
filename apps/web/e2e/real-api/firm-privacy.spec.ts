import { execFileSync } from 'node:child_process';
import { expect, test, type Page } from '@playwright/test';
import { keepSwitches, query } from './db';
import { PHONES, WEB, must, signInBrowser } from './helpers';

/**
 * An owner decides on AI and support, takes a copy of the firm's data that the worker really
 * made, and asks for the firm's deletion and takes it back. Everything is made up. SHOTS_DIR keeps
 * the screens.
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

keepSwitches();

test('an owner decides what the firm allows and takes its data out', async ({ page }, info) => {
  test.skip(info.project.name !== 'real-api', 'desktop only; the phone width is set below');
  test.setTimeout(120_000);
  page.setDefaultTimeout(15_000);
  await query(
    `UPDATE settings SET value = '{"enabled":true}'::jsonb
      WHERE key IN ('features.lab_firms', 'features.lab_firm_privacy')`,
  );
  await signInBrowser(page, PHONES.estimateOwner, 'Meera Owner');
  const firm = await must<{ id: string }>(page, 201, 'POST', '/firms', {
    business_name: 'Neem Interiors',
  });
  await must(page, 201, 'POST', `/firms/${firm.id}/clients`, {
    name: 'Asha Rao',
    contact: null,
    note: 'Prefers evenings',
  });
  await page.goto(`${WEB}/firm/${firm.id}`, { waitUntil: 'load' });
  await page.getByRole('link', { name: 'Data and privacy' }).click();
  await expect(page.getByRole('heading', { name: 'Data and privacy', level: 1 })).toBeVisible();
  const ai = page.getByRole('switch', { name: 'Use Tatva AI for our work' });
  await expect(ai).toHaveAttribute('aria-checked', 'false');
  await shot(page, '01-privacy');
  await ai.click();
  await expect(ai).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('privacy-choices')).toContainText('Allowed by Meera');

  // The copy, made by the worker and read back as a ZIP.
  await page.getByRole('button', { name: 'Make a copy' }).click();
  const download = page.getByRole('button', { name: 'Download' });
  await expect(download).toBeVisible({ timeout: 40_000 });
  const [file] = await Promise.all([page.waitForEvent('download'), download.click()]);
  const path = await file.path();
  const clients = execFileSync('python3', [
    '-I',
    '-c',
    'import sys,zipfile;z=zipfile.ZipFile(sys.argv[1]);assert z.testzip() is None;sys.stdout.write(z.read("lists/firm_clients.csv").decode())',
    path,
  ]).toString();
  expect(clients).toContain('Asha Rao');

  // Deletion, asked for and taken back.
  await page.getByRole('button', { name: 'See what would be deleted' }).click();
  await expect(page.getByTestId('privacy-delete')).toContainText('It happens 14 days after');
  await shot(page, '02-copy-and-deletion');
  await page.getByRole('button', { name: 'Delete the firm' }).click();
  const dialog = page.getByRole('alertdialog');
  await dialog.getByLabel('Type the name of the firm').fill('Neem Interiors');
  await shot(page, '03-confirm');
  await dialog.getByRole('button', { name: 'Ask for deletion' }).click();
  await expect(page.getByTestId('privacy-waiting')).toContainText('This firm will be deleted on');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload({ waitUntil: 'load' });
  await expect(page.getByTestId('privacy-history')).toContainText('Meera asked for the firm');
  await shot(page, '04-waiting-phone');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  await page.getByRole('button', { name: 'Keep the firm' }).click();
  await expect(page.getByTestId('privacy-waiting')).toHaveCount(0);
});

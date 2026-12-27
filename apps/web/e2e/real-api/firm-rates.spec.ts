import { existsSync, readFileSync } from 'node:fs';
import { QUOTE_BUILDER_WORDS } from '@tatva/contracts';
import { expect, test, type Page } from '@playwright/test';
import { keepSwitches, query } from './db';
import { PHONES, WEB, must, routeToRealApi, signInBrowser } from './helpers';
import { BEDROOM } from './made-room';

/**
 * A firm loads its own Excel rate file, settles the doubtful rows, saves a dated version and
 * quotes with it; a newer version changes the draft only when asked, and the link
 * its client opens says nothing of rate files. Everything is made up. SHOTS_DIR keeps the screens.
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
const csv = (hinged: string, more: string[] = []) =>
  Buffer.from(
    [
      'Item,Group,Material,Unit,Rate,GST %,GST included',
      `Wardrobe with hinged doors,Wardrobe,BWP ply and laminate,sq ft,"${hinged}",18,no`,
      'Loft over a wardrobe,Wardrobe,BWP ply and laminate,sq ft,1298,18,yes',
      ...more,
    ].join('\r\n'),
  );
const DOUBTS = [
  'Drawer unit,Wardrobe,Three drawers,nos,on request,18,no',
  'Handle,Hardware,Brass,dozen,2400,18,no',
  'Total,,,,9999,,',
];
/** An Excel file of a real spreadsheet program, when one was made for this run. */
const EXCEL = process.env.RATES_XLSX;

keepSwitches();

test('a firm quotes with its own rate file', async ({ page, browser }, info) => {
  test.skip(info.project.name !== 'real-api', 'desktop only; the phone width is set below');
  test.setTimeout(180_000);
  page.setDefaultTimeout(15_000);
  await query(
    `UPDATE settings SET value = '{"enabled":true}'::jsonb
      WHERE key IN ('features.lab_firms', 'features.lab_firm_rates')`,
  );
  await signInBrowser(page, PHONES.sharePhone, 'Meera Owner');
  const firm = await must<{ id: string }>(page, 201, 'POST', '/firms', {
    business_name: 'Neem Interiors',
  });
  await must(page, 200, 'PUT', `/firms/${firm.id}/details`, {
    business_name: 'Neem Interiors',
    address: '12 Made-up Road, Gurugram',
    state_code: null,
    gstin: '06AAAAA0000A1Z5',
    phone: null,
    email: null,
    number_prefix: 'NI',
    default_terms: '',
    payment_instructions: '',
  });
  const client = await must<{ id: string }>(page, 201, 'POST', `/firms/${firm.id}/clients`, {
    name: 'Asha Rao',
    contact: null,
    note: '',
  });
  const job = await must<{ id: string }>(page, 201, 'POST', `/firms/${firm.id}/jobs`, {
    title: 'Bedroom wardrobe',
    client_id: client.id,
  });
  await must(page, 201, 'POST', `/firms/${firm.id}/jobs/${job.id}/plans`, { scene: BEDROOM });

  // Loading a file: every doubtful row is shown, and answered or left out.
  await page.goto(`${WEB}/firm/${firm.id}`, { waitUntil: 'load' });
  await page.getByRole('link', { name: 'Your rates' }).click();
  await expect(page.getByText('You have no rates in Tatva yet')).toBeVisible();
  await shot(page, '01-no-rates');
  await page.getByLabel('Rate file', { exact: true }).setInputFiles({
    name: 'rates.csv',
    mimeType: 'text/csv',
    buffer: csv('1,450', DOUBTS),
  });
  const counts = page.getByTestId('rate-counts').getByRole('definition');
  await expect(counts).toHaveText(['2', '2', '1', '0']);
  await shot(page, '02-doubts');
  await page.getByLabel('Rate in rupees for row 4').fill('4,500');
  await page.getByLabel('Rate in rupees for row 4').press('Enter');
  await expect(counts).toHaveText(['3', '2', '0', '0']);
  await page.getByLabel('Leave row 6 out').check();
  await expect(counts).toHaveText(['3', '1', '0', '1']);
  await page.getByLabel('Name', { exact: true }).fill('Gurugram rates');
  await page.getByLabel('Last day').fill('2099-12-31');
  await page
    .getByRole('checkbox', { name: /^I have read the \d+ rows? that will be saved/ })
    .check();
  await shot(page, '03-ready');
  await page.getByTestId('save-rates').click();
  await expect(page.getByTestId('rate-versions')).toContainText('Used for new quotes');
  await expect(page.getByTestId('rate-versions')).toContainText('3 rates');

  // A quote made from the lines of the file.
  await page.goto(`${WEB}/firm/${firm.id}/jobs/${job.id}`, { waitUntil: 'load' });
  await page.getByRole('link', { name: 'Start the quote' }).click();
  await page.getByRole('combobox', { name: 'State where the work is done' }).selectOption('06');
  const add = page.getByLabel(QUOTE_BUILDER_WORDS.addFromRates);
  for (const line of [/hinged doors/, 'Drawer unit']) {
    await add.selectOption(
      await add.locator('option').filter({ hasText: line }).getAttribute('value'),
    );
    await expect(page.getByTestId('save-state')).toHaveText('Saved');
  }
  await expect(page.getByTestId('save-state')).toHaveText('Saved');
  await shot(page, '04-builder');
  await page.goto(`${WEB}/firm/${firm.id}/jobs/${job.id}`, { waitUntil: 'load' });
  const source = page.getByTestId('quote-rates');
  await expect(source).toContainText('version 1, Gurugram rates');
  await expect(source).not.toContainText('typed');

  // A newer version. The draft keeps its rates until a person asks.
  const total = page.getByTestId('firm-quotes').getByText(/₹|Rs/);
  const before = await total.innerText();
  await page.goto(`${WEB}/firm/${firm.id}/rates`, { waitUntil: 'load' });
  await page
    .getByLabel('Rate file', { exact: true })
    .setInputFiles(
      EXCEL && existsSync(EXCEL)
        ? EXCEL
        : { name: 'new.csv', mimeType: 'text/csv', buffer: csv('1,600') },
    );
  // The Excel file has a title line, so the page asks once what the numbers are.
  if (EXCEL && existsSync(EXCEL)) await page.getByLabel(/are today's rates in rupees/).click();
  await expect(page.getByTestId('rate-ready')).toContainText('1,600');
  await page.getByLabel('Name', { exact: true }).fill('New year rates');
  await page.getByLabel('Last day').fill('2099-12-31');
  await page
    .getByRole('checkbox', { name: /^I have read the \d+ rows? that will be saved/ })
    .check();
  await page.getByTestId('save-rates').click();
  await expect(page.getByTestId('rate-versions')).toContainText('Replaced by a newer version');
  await shot(page, '07-versions');
  await page.goto(`${WEB}/firm/${firm.id}/jobs/${job.id}`, { waitUntil: 'load' });
  await expect(total).toHaveText(before);
  await page.getByRole('button', { name: 'Take the rates of version 2' }).click();
  await expect(page.getByTestId('repriced')).toContainText('Rs 1,450.00 is now Rs 1,600.00');
  await expect(total).not.toHaveText(before);
  await shot(page, '08-repriced');

  // The final quote: the firm sees the source, its client does not.
  await page.getByRole('link', { name: 'Open the draft quote' }).click();
  await page.getByRole('button', { name: 'Make this version final' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Make this version final' }).click();
  await expect(page.getByRole('heading', { name: /is final$/ })).toBeVisible();
  await page.goto(`${WEB}/firm/${firm.id}/jobs/${job.id}/quote/1`, { waitUntil: 'load' });
  await expect(page.getByTestId('quote-rates')).toContainText('version 2, New year rates');
  await shot(page, '09-final');
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.getByRole('button', { name: 'Copy link' }).click();
  await expect(page.getByText(/Link copied/)).toBeVisible();
  const link = (await page.getByText(/\/shared\/quote\//).textContent())!;
  const guest = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const theirs = await guest.newPage();
  await routeToRealApi(theirs);
  await theirs.goto(`${WEB}${new URL(link.trim()).pathname}`, { waitUntil: 'load' });
  await expect(theirs.getByText('Neem Interiors').first()).toBeVisible();
  await expect(theirs.locator('body')).not.toContainText(/New year rates|rate file|come from/i);
  await guest.close();

  // One version, on a phone's width: the page itself never scrolls sideways.
  await page.setViewportSize({ width: 390, height: 844 });
  for (const [path, name] of [
    [`/firm/${firm.id}/rates/1`, '10-phone-version'],
    [`/firm/${firm.id}/rates`, '11-phone-rates'],
    [`/firm/${firm.id}/jobs/${job.id}`, '12-phone-job'],
  ] as const) {
    await page.goto(`${WEB}${path}`, { waitUntil: 'load' });
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await page.waitForTimeout(300);
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    expect(wide, path).toBeLessThanOrEqual(0);
    await shot(page, name);
  }
  await page.goto(`${WEB}/firm/${firm.id}/rates`, { waitUntil: 'load' });
  await page.getByLabel('Rate file', { exact: true }).setInputFiles({
    name: 'rates.csv',
    mimeType: 'text/csv',
    buffer: csv('1,450', DOUBTS),
  });
  await expect(page.getByTestId('rate-ready')).toContainText('Rs 1,600.00');
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
  ).toBeLessThanOrEqual(0);
  await shot(page, '13-phone-doubts');
  await page.goto(`${WEB}/firm/${firm.id}/rates/2`, { waitUntil: 'load' });
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download as CSV' }).click();
  expect(readFileSync(await (await download).path(), 'utf8')).toContain('1600.00');
  await page.getByRole('button', { name: 'Withdraw this version' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Withdraw it' }).click();
  await expect(page.getByText('Withdrawn', { exact: true })).toBeVisible();
});

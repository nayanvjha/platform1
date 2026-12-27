import { expect, test, type Page } from '@playwright/test';
import { keepSwitches, query } from './db';
import { PHONES, WEB, must, routeToRealApi, signInBrowser, tenDigits } from './helpers';
import { BEDROOM } from './made-room';

/**
 * A firm quotes a client who is not on Tatva, from its first page to the agreement "Recorded
 * by the firm", and a viewer of the firm reads it without the client's phone. Everything is made up.
 * SHOTS_DIR keeps the screens.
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
const CLIENT_PHONE = '9000012345';

keepSwitches();

test('a firm quotes an outside client and records the agreement', async ({
  page,
  browser,
}, info) => {
  test.skip(info.project.name !== 'real-api', 'desktop only; the phone width is set below');
  test.setTimeout(180_000);
  page.setDefaultTimeout(15_000);
  await signInBrowser(page, PHONES.plan, 'Meera Owner');
  await must(page, 201, 'POST', '/plans', { scene: BEDROOM });
  await page.goto(`${WEB}/home`, { waitUntil: 'load' });
  await page.getByRole('button', { name: 'Account menu' }).click();
  await page.getByRole('menuitem', { name: 'Your firm' }).click();

  // The firm and its business details.
  await page.getByLabel('Business name').fill('Neem Interiors');
  await shot(page, '01-start');
  await page.getByRole('button', { name: 'Start your firm' }).click();
  await expect(page.getByRole('heading', { name: 'Neem Interiors', level: 1 })).toBeVisible();
  await page.getByRole('link', { name: 'Business details' }).click();
  await page.getByLabel('Address').fill('12 Made-up Road, Gurugram');
  await page.getByLabel('GSTIN (leave empty if you are not registered)').fill('06AAAAA0000A1Z5');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible();
  await shot(page, '02-details');
  await page.getByRole('link', { name: 'Your firm' }).click();

  // A person who only reads.
  await page.getByRole('tab', { name: 'People' }).click();
  await page.getByLabel('Mobile number').fill(tenDigits(PHONES.share));
  await page.getByLabel('Role', { exact: true }).selectOption('viewer');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.getByTestId('firm-people')).toContainText('has not joined yet');
  await shot(page, '03-people');

  // The client, then the job.
  await page.getByRole('tab', { name: 'Clients' }).click();
  await page.getByRole('button', { name: 'Add a client' }).click();
  await page.getByLabel('Name', { exact: true }).fill('Asha Rao');
  await page.getByLabel('How you reach them').selectOption('phone');
  await page.getByLabel('Phone', { exact: true }).fill(CLIENT_PHONE);
  await page.getByLabel('Private note').fill('Prefers evenings');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByTestId('firm-clients')).toContainText(CLIENT_PHONE);
  await shot(page, '04-clients');
  await page.getByRole('tab', { name: 'Jobs' }).click();
  await page.getByLabel('Job', { exact: true }).fill('Bedroom wardrobe');
  await page.getByLabel('Client', { exact: true }).selectOption({ label: 'Asha Rao' });
  await page.getByRole('button', { name: 'Start the job' }).click();
  await expect(page.getByRole('heading', { name: 'Bedroom wardrobe', level: 1 })).toBeVisible();
  await expect(page.getByText('Outside client')).toBeVisible();

  // A copy of the owner's plan, and its quantities in the quote.
  await page.getByRole('button', { name: 'Copy one of your plans here' }).click();
  await page.getByLabel('Your plans').selectOption({ index: 1 });
  await page.getByRole('button', { name: 'Copy it to this job' }).click();
  await expect(page.getByTestId('firm-plans').getByRole('listitem')).toHaveCount(1);
  await page.getByRole('button', { name: /Put the quantities of/ }).click();
  await expect(page.getByRole('status').filter({ hasText: 'in the draft quote' })).toBeVisible();
  await shot(page, '05-job');

  // The quote: the plan's quantities, with rates typed by the firm.
  await page.getByRole('link', { name: 'Open the draft quote' }).click();
  const lines = page.getByTestId('quote-line');
  await expect(lines.first()).toBeVisible();
  const count = await lines.count();
  expect(count).toBeGreaterThan(0);
  await shot(page, '06-quote-no-rates');
  await page.getByRole('button', { name: 'Make this version final' }).click();
  await expect(page.getByTestId('quote-issues')).toContainText('enter the rate');
  await expect(page.getByTestId('quote-issues')).not.toContainText('send');
  for (let i = 0; i < count; i += 1) {
    const line = lines.nth(i);
    await line.getByLabel(/^(Rate|Amount) in rupees/).fill(String(100 + i));
    await line.getByLabel(/^GST/).selectOption('taxable:18');
  }
  await page.getByRole('combobox', { name: 'State where the work is done' }).selectOption('06');
  await expect(page.getByTestId('save-state')).toHaveText('Saved');
  await shot(page, '07-quote-priced');
  await page.getByRole('button', { name: 'Make this version final' }).click();
  const ask = page.getByRole('dialog');
  await expect(ask).toContainText('Nothing is sent');
  await ask.getByRole('button', { name: 'Make this version final' }).click();
  await expect(page.getByRole('heading', { name: /is final$/ })).toBeVisible();

  // What the client opens: no account, no way to accept, no claim that Tatva checked the firm.
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.getByRole('button', { name: 'Copy link' }).click();
  await expect(page.getByText(/Link copied/)).toBeVisible();
  const link = (await page.getByText(/\/shared\/quote\//).textContent())!;
  await shot(page, '08-final');
  const guest = await browser.newContext(
    process.env.SHOTS_DIR ? { deviceScaleFactor: 2, viewport: { width: 390, height: 844 } } : {},
  );
  const reader = await guest.newPage();
  await routeToRealApi(reader);
  await reader.goto(link, { waitUntil: 'load' });
  await expect(reader.getByText('tell Neem Interiors directly')).toBeVisible();
  await expect(reader.getByText(/Not verified|sign in to Tatva|Asha|9000012345/)).toHaveCount(0);
  await shot(reader, '09-client-link-phone');
  await guest.close();

  // The agreement is the firm's own record.
  await page.getByRole('link', { name: 'Back to the job' }).click();
  await page.getByTestId('firm-quotes').getByRole('link').first().click();
  await page.getByRole('button', { name: 'Record that your client agreed' }).click();
  const record = page.getByRole('dialog');
  await record.getByRole('button', { name: 'Record it' }).click();
  await expect(record.getByRole('alert')).toContainText('Choose the day');
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
  await record.getByLabel('Day they agreed').fill(today);
  await record.getByLabel('How they told you').selectOption('phone');
  await shot(page, '10-record');
  await record.getByRole('button', { name: 'Record it' }).click();
  await expect(page.getByTestId('firm-approval')).toContainText('Recorded by the firm: Meera');
  await expect(page.getByText(/sq_m|running_m/)).toHaveCount(0);
  await page.getByRole('button', { name: 'Get the PDF' }).click();
  await expect(page.getByRole('link', { name: 'Open the PDF' })).toBeVisible({ timeout: 40_000 });
  await shot(page, '11-recorded');
  const jobUrl = page.url().replace(/\/quote\/.*$/, '');

  // Nobody outside the firm was told anything, and no homeowner was made up.
  const [job] = await query<{ homeowner_user_id: string | null; conversation_id: string | null }>(
    `SELECT homeowner_user_id, conversation_id FROM projects WHERE kind = 'external'`,
  );
  expect(job).toEqual({ homeowner_user_id: null, conversation_id: null });

  // The viewer joins on a phone: reads the job and its prices, never the client's number.
  const second = await browser.newContext({
    viewport: { width: 390, height: 844 },
    ...(process.env.SHOTS_DIR ? { deviceScaleFactor: 2 } : {}),
  });
  const viewer = await second.newPage();
  viewer.setDefaultTimeout(15_000);
  await signInBrowser(viewer, PHONES.share, 'Vikram Viewer');
  await viewer.goto(`${WEB}/firm`, { waitUntil: 'load' });
  await expect(viewer.getByText('Meera asks you to join Neem Interiors as viewer.')).toBeVisible();
  await shot(viewer, '12-invitation-phone');
  await viewer.getByRole('button', { name: 'Join Neem Interiors' }).click();
  await expect(viewer.getByRole('heading', { name: 'Neem Interiors', level: 1 })).toBeVisible();
  await expect(viewer.getByRole('button', { name: 'Start the job' })).toHaveCount(0);
  await expect(viewer.getByRole('link', { name: 'Business details' })).toHaveCount(0);
  await viewer.getByRole('tab', { name: 'Clients' }).click();
  await expect(viewer.getByTestId('firm-clients')).toContainText('Asha Rao');
  await expect(viewer.getByText(/9000012345|Prefers evenings/)).toHaveCount(0);
  await shot(viewer, '13-viewer-clients-phone');
  await viewer.goto(jobUrl, { waitUntil: 'load' });
  await expect(viewer.getByTestId('firm-quotes')).toContainText('Recorded by the firm: Meera');
  await expect(viewer.getByRole('button', { name: /quantities|Drop|done/ })).toHaveCount(0);
  await shot(viewer, '14-viewer-job-phone');
  expect(
    await viewer.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
  ).toBe(true);

  // Taken out by the owner, they see nothing more, straight away.
  await page.goto(jobUrl.replace(/\/jobs\/.*$/, ''), { waitUntil: 'load' });
  await page.getByRole('tab', { name: 'People' }).click();
  await page.getByRole('button', { name: 'Remove Vikram' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Remove' }).click();
  await expect(page.getByTestId('firm-people')).not.toContainText('Vikram');
  await viewer.reload({ waitUntil: 'load' });
  await expect(viewer.getByText('This page is not available')).toBeVisible();
  await second.close();
});

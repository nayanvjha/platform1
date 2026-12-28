import { expect, test, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { keepSwitches, query } from './db';
import { PHONES, WEB, must, signInBrowser } from './helpers';

/**
 * A designer pastes a client's message, corrects the brief, designs, changes the wardrobe and
 * finds one version and one total on every tab, after a reload too. All of it is made up. SHOTS_DIR
 * keeps the screens.
 */
if (process.env.SHOTS_DIR) test.use({ deviceScaleFactor: 2 });
const shot = async (page: Page, name: string) => {
  if (!process.env.SHOTS_DIR) return;
  // The bar at the top stays with the window, so a whole page is taken from its top.
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({
    path: `${process.env.SHOTS_DIR}/${name}.png`,
    animations: 'disabled',
    fullPage: true,
  });
};
const PHOTO = path.join(__dirname, '../../public/brand/sample-room-before.jpg');
const MESSAGE =
  'Hello, this is for our main bedroom. It is 12 x 14 ft. We want a queen bed, a wardrobe with sliding doors and a small study table. Budget is around 3 lakh. The door is on the south wall. My mother would like some vastu.';

keepSwitches();

test('a client’s message becomes a room in their job', async ({ page }, info) => {
  test.skip(info.project.name !== 'real-api', 'desktop only; the phone width is set below');
  test.setTimeout(300_000);
  page.setDefaultTimeout(20_000);
  const flag = (on: boolean) =>
    query(
      `UPDATE settings SET value = '{"enabled":${on}}'::jsonb WHERE key = 'features.lab_client_rooms'`,
    );
  await query(
    `UPDATE settings SET value = '{"enabled":true}'::jsonb
      WHERE key IN ('features.lab_firms', 'features.lab_client_rooms', 'features.lab_cost_sheet',
                  'features.lab_proposal', 'features.lab_firm_today', 'features.lab_firm_site', 'features.project_record', 'features.quotation_studio')`,
  );
  await signInBrowser(page, PHONES.export, 'Meera Owner');
  const firm = await must<{ id: string }>(page, 201, 'POST', '/firms', {
    business_name: 'Neem Interiors',
  });
  const client = await must<{ id: string }>(page, 201, 'POST', `/firms/${firm.id}/clients`, {
    name: 'Asha Rao',
    contact: null,
    note: '',
  });
  const job = await must<{ id: string }>(page, 201, 'POST', `/firms/${firm.id}/jobs`, {
    title: 'Flat 4B, bedroom',
    client_id: client.id,
  });
  const jobPage = `${WEB}/firm/${firm.id}/jobs/${job.id}`;

  await page.goto(jobPage, { waitUntil: 'load' });
  await expect(page.getByText('No rooms yet.')).toBeVisible();
  await page.getByRole('link', { name: 'Start a room from their message' }).click();
  await page.getByLabel('Paste what the client wrote').fill(MESSAGE);
  await shot(page, '01-message');
  await page.getByRole('button', { name: 'Read the message' }).click();

  await expect(page.getByTestId('brief-budget')).toContainText('3 lakh');
  await expect(page.getByTestId('brief-size')).toContainText('12 x 14');
  await shot(page, '02-brief');
  await page.getByTestId('brief-budget').getByLabel('Rupees').fill('3,50,000');
  await page.getByTestId('brief-budget').getByLabel('Rupees').press('Enter');
  await expect(page.getByText('Saved for your firm')).toBeVisible();
  await page.getByRole('button', { name: 'Design this room' }).click();
  const now = page.getByTestId('room-now');
  await expect(now).toContainText('Version 1');
  await expect(page.getByText('Saved for your firm')).toBeVisible();
  await page.waitForTimeout(2_500); // The 3D room draws.
  await shot(page, '03-design');

  await expect(now.locator('strong')).toContainText(/Rs\s/);
  const total = await now.locator('strong').innerText();
  await expect(page.getByText(/lines stand on example rates/)).toBeVisible();
  await page.getByRole('tab', { name: 'Cost' }).click();
  await expect(page.getByTestId('cost-total')).toContainText(total.slice(1));
  await shot(page, '04-cost');
  // The firm's own rate for one item is the price everywhere at once.
  await page.getByRole('button', { name: /^Change the rate of BWP plywood/ }).click();
  await page.getByLabel(/Your rate in rupees/).fill('175');
  await page.getByRole('button', { name: 'Save the rate' }).click();
  await expect(now.locator('strong')).not.toHaveText(total);
  const mine = await now.locator('strong').innerText();
  await page.getByRole('tab', { name: 'Proposal' }).click();
  await expect(page.getByTestId('proposal-paper')).toContainText(mine.replace(/^\D+/, ''));
  await expect(page.getByTestId('proposal-blockers')).toContainText('on example rates');
  await shot(page, '05-proposal');

  // A change is priced at the firm's cost sheet before it is accepted, and costs that afterwards.
  await page.getByRole('tab', { name: 'Design' }).click();
  await page.getByRole('button', { name: 'Make the wardrobe 1 ft narrower' }).click();
  const change = page.getByRole('dialog');
  await expect(change.getByText(/New total Rs/)).toBeVisible();
  const told = (await change.getByText(/New total Rs/).innerText()).replace('New total ', '');
  await page.waitForTimeout(600);
  await shot(page, '05-change');
  await change.getByRole('button', { name: 'Make this change' }).click();
  await expect(now).toContainText('Version 2');
  await expect(now.locator('strong')).toHaveText(told);
  await expect(page.getByText('Saved for your firm')).toBeVisible();

  // The same version and the same total are there after a reload, and on the job's page.
  await page.reload({ waitUntil: 'load' });
  await expect(now).toContainText('Version 2');
  await expect(now.locator('strong')).toHaveText(told);
  await page.goto(jobPage, { waitUntil: 'load' });
  await expect(page.getByTestId('job-rooms')).toContainText('2 versions');
  // The cost sheet has the firm's price; the quick estimate is not shown beside it.
  await expect(page.getByTestId('job-rooms')).not.toContainText('Rs');
  await shot(page, '06-job');
  await page.getByTestId('job-rooms').getByRole('link').click();
  await expect(now).toContainText('Version 2');
  const room = page.url();

  await page.setViewportSize({ width: 390, height: 844 });
  for (const tab of ['Brief', 'Design', 'Cost', 'Proposal']) {
    await page.getByRole('tab', { name: tab }).click();
    await page.waitForTimeout(tab === 'Design' ? 2_500 : 300);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
      tab,
    ).toBeLessThanOrEqual(0);
    await shot(page, `07-phone-${tab.toLowerCase()}`);
  }

  // With proposals on, the same tab makes one, and only for the client whose room it is.
  await page.setViewportSize({ width: 1440, height: 900 });
  await query(
    `UPDATE settings SET value = '{"enabled":true}'::jsonb
      WHERE key IN ('features.lab_proposal', 'features.project_record', 'features.quotation_studio', 'features.plan_studio')`,
  );
  const proposal = page.getByRole('tab', { name: 'Proposal' });
  const blockers = page.getByTestId('proposal-blockers');
  await expect(async () => {
    await page.goto(room, { waitUntil: 'load' });
    await proposal.click();
    await expect(blockers).toContainText('on example rates', { timeout: 4_000 });
  }).toPass({ timeout: 90_000 });
  await shot(page, '08-proposal-blocked');
  // The firm's page opens on what waits, and its one action opens the right part of the room.
  const today = page.getByTestId('firm-today');
  await page.goto(`${WEB}/firm/${firm.id}`, { waitUntil: 'load' });
  await expect(page.getByRole('heading', { name: 'One thing needs you' })).toBeVisible();
  await shot(page, '12-today');
  await today.getByRole('link', { name: /^Prepare the proposal/ }).click();
  await expect(blockers).toBeVisible();
  await blockers.getByRole('button', { name: 'Put in your rates' }).click();
  await expect(page.getByTestId('cost-total')).toBeVisible();
  const at = `/firms/${firm.id}/intelligence/projects/${new URL(room).pathname.split('/').at(-1)!}`;
  const { sheet } = await must<{
    sheet: { version: number; lines: { rate_key: string; from: string; rate_paise: number }[] };
  }>(page, 200, 'GET', `${at}/cost`);
  const example = new Map(
    sheet.lines.filter((l) => l.from === 'example').map((l) => [l.rate_key, l.rate_paise]),
  );
  for (const [rate_key, was_paise] of example)
    await must(page, 200, 'PUT', `${at}/cost/rate`, {
      version: sheet.version,
      rate_key,
      scope: 'project',
      rate_paise: was_paise + 500,
      was_paise,
    });
  await must(page, 200, 'PUT', `/firms/${firm.id}/details`, {
    business_name: 'Neem Interiors',
    address: '12 Made-up Road, Gurugram',
    state_code: null,
    gstin: '06AAAAA0000A1Z5',
    phone: null,
    email: null,
    number_prefix: 'NEEM',
    default_terms: '',
    payment_instructions: '',
  });
  await page.reload({ waitUntil: 'load' });
  await proposal.click();
  await expect(page.getByText('Every rate is your own', { exact: false })).toBeVisible();
  await expect(page.getByLabel('Job')).toHaveCount(0);
  await shot(page, '09-proposal-ready');
  await page.getByRole('button', { name: /^Make proposal/ }).click();
  await expect(page.getByText('Version 1 is made. Nothing has been sent.')).toBeVisible();
  await shot(page, '10-proposal-made');
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
  ).toBeLessThanOrEqual(0);
  await shot(page, '11-phone-proposal-made');
  await page.goto(`${WEB}/firm/${firm.id}`, { waitUntil: 'load' });
  await expect(page.getByRole('heading', { name: 'Nothing needs you' })).toBeVisible();
  await expect(page.getByText('One proposal is waiting for a client’s answer.')).toBeVisible();
  await shot(page, '13-phone-today');

  // No work on site before the client's yes; after it, a day, a photo and a question.
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${room}?tab=site`, { waitUntil: 'load' });
  await expect(
    page.getByRole('heading', { name: 'Work starts when Asha Rao agrees' }),
  ).toBeVisible();
  await expect(page.getByTestId('site-stages')).toHaveCount(0);
  await shot(page, '14-site-waiting');
  const quoteAt = `/firms/${firm.id}/jobs/${job.id}/estimates/1`;
  const { token } = await must<{ token: string }>(page, 201, 'POST', `${quoteAt}/shares`, {});
  const read = await must<{
    fingerprint: string;
    document: { totals: { total: { paise: number } } };
  }>(page, 200, 'GET', `/quote-links/${token}/proposal`);
  await must(page, 200, 'POST', `/quote-links/${token}/answer`, {
    kind: 'approved',
    name: 'Asha Rao',
    fingerprint: read.fingerprint,
    total_paise: read.document.totals.total.paise,
  });
  await page.reload({ waitUntil: 'load' });
  await expect(page.getByRole('heading', { name: 'Next: site measured' })).toBeVisible();
  await expect(page.getByTestId('site-version')).toContainText('version 2 of the room');
  const steps = page.getByTestId('site-stages');
  await page.getByRole('button', { name: 'Give a day: Boards cut' }).click();
  await page.getByLabel('Day', { exact: true }).fill('2027-01-12');
  await page.getByRole('button', { name: 'Save the day' }).click();
  await expect(steps).toContainText('Due 12 Jan 2027');
  await page.getByRole('button', { name: 'Mark done: Site measured' }).click();
  await expect(page.getByRole('heading', { name: 'Next: boards cut' })).toBeVisible();
  await page.getByLabel('Add photos: Site measured').setInputFiles(PHOTO);
  const picture = steps.getByRole('img', { name: 'Site measured, photo 1' });
  await expect(picture).toBeVisible({ timeout: 60_000 });
  await expect
    .poll(() => picture.evaluate((i: HTMLImageElement) => i.naturalWidth))
    .toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Write down a question' }).click();
  await page.getByLabel('What has to be settled').fill('Is the wall behind the wardrobe damp?');
  await page.getByLabel('Needed by').fill('2027-01-08');
  await page.getByRole('button', { name: 'Save the question' }).click();
  await expect(page.getByTestId('site-open')).toContainText('Needed by 8 Jan 2027');
  await shot(page, '15-site');
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
  ).toBeLessThanOrEqual(0);
  await shot(page, '16-phone-site');
  await page.goto(jobPage, { waitUntil: 'load' });
  await expect(page.getByTestId('job-site')).toContainText('1 of 5 steps done');
  await expect(page.getByText('1 open question')).toBeVisible();
  await page.getByRole('link', { name: /^Open the site work of/ }).click();
  await expect(page.getByRole('heading', { name: 'Next: boards cut' })).toBeVisible();

  // A second room of the same job has its own proposal and its own yes; the first keeps its steps.
  const kept = await must<{ project: { id: string } }>(page, 200, 'GET', at);
  const second = `/firms/${firm.id}/intelligence/projects/${randomUUID()}`;
  await must(page, 200, 'PUT', second, {
    project: { ...kept.project, id: second.split('/').at(-1) },
    revision: null,
    job_id: job.id,
  });
  const costs = await must<{ sheet: typeof sheet }>(page, 200, 'GET', `${second}/cost`);
  for (const [rate_key, was_paise] of new Map(
    costs.sheet.lines.filter((l) => l.from === 'example').map((l) => [l.rate_key, l.rate_paise]),
  ))
    await must(page, 200, 'PUT', `${second}/cost/rate`, {
      version: costs.sheet.version,
      rate_key,
      scope: 'project',
      rate_paise: was_paise + 500,
      was_paise,
    });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(room.replace(new URL(room).pathname.split('/').at(-1)!, second.split('/').at(-1)!), { waitUntil: 'load' }); // prettier-ignore
  await proposal.click();
  await page.getByRole('button', { name: /^Make proposal/ }).click();
  await expect(page.getByText('Version 2 is made. Nothing has been sent.')).toBeVisible();
  await shot(page, '17-second-proposal');
  const share = await must<{ token: string }>(page, 201, 'POST', `/firms/${firm.id}/jobs/${job.id}/estimates/2/shares`, {}); // prettier-ignore
  const again = await must<typeof read>(page, 200, 'GET', `/quote-links/${share.token}/proposal`);
  await must(page, 200, 'POST', `/quote-links/${share.token}/answer`, {
    kind: 'approved',
    name: 'Asha Rao',
    fingerprint: again.fingerprint,
    total_paise: again.document.totals.total.paise,
  });
  await page.goto(jobPage, { waitUntil: 'load' });
  await expect(page.getByRole('link', { name: /^Open the site work of/ })).toHaveCount(2);
  await expect(page.getByTestId('job-site')).toContainText('1 of 5 steps done');
  await expect(page.getByTestId('job-site')).toContainText('0 of 5 steps done');
  await shot(page, '18-job-two-rooms');
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
  ).toBeLessThanOrEqual(0);
  await shot(page, '19-phone-job-two-rooms');

  // Another job of the same firm does not open it, and with the switch off nobody does.
  const other = await must<{ id: string }>(page, 201, 'POST', `/firms/${firm.id}/jobs`, {
    title: 'Another flat',
    client_id: client.id,
  });
  await page.goto(room.replace(job.id, other.id), { waitUntil: 'load' });
  await expect(page.getByText('This page is not available')).toBeVisible();
  await flag(false);
  await expect
    .poll(async () => (await page.goto(room))?.status(), { timeout: 90_000, intervals: [5_000] })
    .toBe(404);
});

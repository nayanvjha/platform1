import { expect, test, type Page } from '@playwright/test';
import { keepSwitches, query } from './db';
import { PHONES, WEB, must, routeToRealApi, signInBrowser } from './helpers';
import { madeRooms } from './made-room';

/**
 * A firm makes a proposal of a design, its client agrees on the private link, the design
 * changes, and the client is asked about the difference only. Everybody and every rate is made up;
 * nothing is sent to anyone. SHOTS_DIR keeps the screens and the paper.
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
const SWITCHES = `('features.lab_firms', 'features.lab_cost_sheet', 'features.lab_proposal', 'features.project_record', 'features.quotation_studio', 'features.plan_studio')`;

keepSwitches();

test('a client agrees to one version, and is asked again about a change only', async ({
  page,
  browser,
}, info) => {
  test.skip(info.project.name !== 'real-api', 'desktop only; the phone width is set below');
  test.setTimeout(240_000);
  page.setDefaultTimeout(20_000);
  await query(`UPDATE settings SET value = '{"enabled":true}'::jsonb WHERE key IN ${SWITCHES}`);
  await signInBrowser(page, PHONES.sharePhone, 'Meera Owner');
  const firm = await must<{ id: string }>(page, 201, 'POST', '/firms', {
    business_name: 'Neem Interiors',
  });
  const [one, two] = await madeRooms();
  const at = `/firms/${firm.id}/intelligence/projects/${one.id}`;
  await must(page, 200, 'PUT', at, { project: one, revision: null });
  /** Every example rate becomes a made-up rate of this made-up firm. */
  const ownRates = async () => {
    const { sheet } = await must<{
      sheet: {
        version: number;
        lines: { rate_key: string; from: string; rate_paise: number | null }[];
      };
    }>(page, 200, 'GET', `${at}/cost`);
    const seen = new Set<string>();
    for (const l of sheet.lines) {
      if (l.from !== 'example' || seen.has(l.rate_key)) continue;
      seen.add(l.rate_key);
      await must(page, 200, 'PUT', `${at}/cost/rate`, {
        version: sheet.version,
        rate_key: l.rate_key,
        scope: 'project',
        rate_paise: l.rate_paise! + 500,
        was_paise: l.rate_paise,
      });
    }
  };

  // Example rates and missing details stop it.
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${WEB}/firm/${firm.id}/projects/${one.id}/cost`);
  await page.getByRole('link', { name: 'Put this in the proposal' }).click();
  await expect(page.getByTestId('proposal-blockers')).toContainText('on example rates');
  await expect(page.getByTestId('proposal-blockers')).toContainText('address is missing');
  await expect(page.getByRole('button', { name: /^Make proposal/ })).toHaveCount(0);
  await shot(page, '01-blocked-1440');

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
  const client = await must<{ id: string }>(page, 201, 'POST', `/firms/${firm.id}/clients`, {
    name: 'Asha Rao',
    contact: null,
    note: '',
  });
  await must(page, 201, 'POST', `/firms/${firm.id}/jobs`, {
    title: 'Rao bedroom',
    client_id: client.id,
  });
  await ownRates();
  await page.reload();
  await expect(page.getByText('Every rate is your own', { exact: false })).toBeVisible();
  await shot(page, '02-ready-1440');
  await page.getByLabel('Job').selectOption({ label: 'Rao bedroom, Asha Rao' });
  await page.getByLabel('Payment terms').fill('Half to begin, half after fitting.');
  await page.getByRole('button', { name: /^Make proposal/ }).click();
  await expect(page.getByText('Version 1 is made. Nothing has been sent.')).toBeVisible();
  await shot(page, '03-made-1440');
  expect(await wide(page)).toBeLessThanOrEqual(0);

  const linkOf = async (version: number) => {
    const job = await must<{ data: { id: string }[] }>(page, 200, 'GET', `/firms/${firm.id}/jobs`);
    const r = await must<{ token: string; share: { id: string } }>(
      page,
      201,
      'POST',
      `/firms/${firm.id}/jobs/${job.data[0]!.id}/estimates/${version}/shares`,
      {},
    );
    return { url: `${WEB}/shared/quote/${r.token}`, share: r.share.id, job: job.data[0]!.id };
  };

  // The client: another browser, a phone, no account.
  const away = await browser.newContext({
    viewport: { width: 390, height: 844 },
    ...(process.env.SHOTS_DIR ? { deviceScaleFactor: 2 } : {}),
  });
  const phone = await away.newPage();
  phone.setDefaultTimeout(20_000);
  await routeToRealApi(phone);
  const first = await linkOf(1);
  await phone.goto(first.url);
  await expect(phone.getByTestId('proposal-paper')).toBeVisible();
  expect(await wide(phone)).toBeLessThanOrEqual(0);
  await shot(phone, '04-client-390');
  await phone.getByRole('button', { name: /^Agree to version 1/ }).click();
  await expect(phone.getByText('Type your name.')).toBeVisible();
  await phone.getByLabel('Your name').fill('Asha Rao');
  await phone.getByRole('button', { name: 'Ask for a change' }).click();
  await phone.getByLabel('What would you like changed?').fill('Sliding doors, please.');
  await phone.getByRole('button', { name: 'Send what I want changed' }).click();
  await expect(phone.getByText('“Sliding doors, please.”', { exact: false })).toBeVisible();
  await phone.getByRole('button', { name: /^Agree to version 1/ }).click();
  await expect(phone.getByTestId('proposal-agreed')).toContainText('Version 1 is agreed');
  await shot(phone, '05-agreed-390');

  // The design changes: the yes is out of date, and version 2 asks about the difference.
  await must(page, 200, 'PUT', at, { project: two, revision: 1 });
  await ownRates();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Your client’s yes is out of date' })).toBeVisible(); // prettier-ignore
  await expect(page.getByTestId('proposal-versions')).toContainText('Sliding doors, please.');
  await shot(page, '06-out-of-date-1440');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByTestId('proposal-difference')).toBeVisible();
  expect(await wide(page)).toBeLessThanOrEqual(0);
  await shot(page, '06-out-of-date-390');
  await page.getByLabel('What changed since the last version').fill('Sliding doors, as asked.');
  await page.getByRole('button', { name: /^Make proposal/ }).click();
  await expect(page.getByText('Version 2 is made. Nothing has been sent.')).toBeVisible();

  const second = await linkOf(2);
  await phone.goto(second.url);
  await expect(
    phone.getByRole('heading', { name: 'Only this is different from version 1, which was agreed' }),
  ).toBeVisible();
  await expect(phone.getByTestId('proposal-difference')).toContainText('The same as before');
  expect(await wide(phone)).toBeLessThanOrEqual(0);
  await shot(phone, '07-second-390');
  await phone.setViewportSize({ width: 1440, height: 900 });
  await shot(phone, '07-second-1440');
  await phone.getByLabel('Your name').fill('Asha Rao');
  await phone.getByRole('button', { name: /^Agree to version 2/ }).click();
  await expect(phone.getByTestId('proposal-agreed')).toContainText('Version 2 is agreed');
  if (process.env.SHOTS_DIR)
    await phone.pdf({ path: `${process.env.SHOTS_DIR}/08-agreed.pdf`, format: 'A4' });

  // The first link still opens what was agreed then, and cannot be agreed to again.
  await phone.goto(first.url);
  await expect(phone.getByText('There is a newer version')).toBeVisible();
  await expect(phone.getByRole('button', { name: /^Agree/ })).toHaveCount(0);

  // A link that is withdrawn opens nothing.
  await must(
    page,
    204,
    'DELETE',
    `/firms/${firm.id}/jobs/${second.job}/estimates/2/shares/${second.share}`,
  );
  await phone.goto(second.url);
  await expect(phone.getByTestId('proposal-paper')).toHaveCount(0);
  await expect(phone.getByRole('heading', { level: 1 })).toBeVisible();
  await shot(phone, '09-ended');
  await away.close();

  await query(
    `UPDATE settings SET value = '{"enabled":false}'::jsonb
      WHERE key IN ('features.lab_cost_sheet', 'features.lab_proposal')`,
  );
});

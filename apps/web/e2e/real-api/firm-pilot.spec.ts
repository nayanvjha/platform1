import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { keepSwitches, query } from './db';
import { PHONES, WEB, must, signInBrowser } from './helpers';

/**
 * On the real server: tasks are timed without a connection and sent after it, an
 * answer is lost on the way, the clock of the device is changed; a person checks a quote before the
 * client can get it, and the costs of the done job are put beside it. Everything is made up.
 * SHOTS_DIR keeps the screens, and the times as they were exported.
 */
const OUT = process.env.SHOTS_DIR;
if (OUT) test.use({ deviceScaleFactor: 2 });
const AXE = createRequire(join(process.cwd(), 'package.json')).resolve('axe-core/axe.min.js');
const MIN = 60_000;

/** Every size and line height of the design, so many times as large; the boxes stay as they are. */
const textSize = (page: Page, times: number) =>
  page.evaluate((n) => {
    const { documentElement: root } = document;
    const names = new Set<string>();
    for (const s of document.styleSheets)
      for (const m of [...s.cssRules]
        .map((r) => r.cssText)
        .join()
        .matchAll(/--tv-type-[\w-]+-(size|line)(?=:)/g))
        names.add(m[0]);
    for (const name of names) root.style.removeProperty(name);
    if (n === 1) return;
    const now = getComputedStyle(root);
    const twice = [...names].map((k) => [k, now.getPropertyValue(k)] as const);
    if (twice.length < 10) throw new Error('the text sizes were not found');
    for (const [k, v] of twice) root.style.setProperty(k, `calc(${v} * ${n})`);
  }, times);

/** A screen at both widths and with text twice as large: nothing wider than it, no serious fault. */
async function look(page: Page, name: string) {
  for (const [at, width, height, font] of [
    ['desktop', 1280, 900, 1],
    ['phone', 390, 844, 1],
    ['phone-large-text', 390, 844, 2],
  ] as const) {
    await page.setViewportSize({ width, height });
    await textSize(page, font);
    if (OUT)
      await page.screenshot({
        path: `${OUT}/${name}-${at}.png`,
        animations: 'disabled',
        fullPage: true,
      });
    const wide = await page.evaluate(() =>
      document.documentElement.scrollWidth <= innerWidth
        ? []
        : [...document.querySelectorAll('body *')]
            .filter((e) => e.getBoundingClientRect().left + e.scrollWidth > innerWidth + 1)
            .map((e) => e.outerHTML.slice(0, 160))
            .concat('the page'),
    );
    expect(wide, `${name} at ${at} is wider than the screen`).toEqual([]);
    if (!(await page.evaluate(() => 'axe' in window))) await page.addScriptTag({ path: AXE });
    const found = await page.evaluate(async () => {
      type Found = { id: string; impact: string; nodes: { html: string }[] };
      const axe = (window as unknown as { axe: { run(): Promise<{ violations: Found[] }> } }).axe;
      return (await axe.run()).violations
        .filter((v) => v.impact === 'serious' || v.impact === 'critical')
        .map((v) => `${v.id}: ${v.nodes[0]!.html}`);
    });
    expect(found, `${name} at ${at}`).toEqual([]);
  }
  await textSize(page, 1);
  await page.setViewportSize({ width: 1280, height: 900 });
}

async function aJob(page: Page, phone: string) {
  await query(
    `UPDATE settings SET value = '{"enabled":true}'::jsonb
      WHERE key IN ('features.lab_firms', 'features.lab_firm_privacy', 'features.lab_pilot_measure',
                    'features.lab_actuals', 'features.project_record', 'features.quotation_studio')`,
  );
  await signInBrowser(page, phone, 'Meera Owner');
  const firm = await must<{ id: string }>(page, 201, 'POST', '/firms', {
    business_name: 'Neem Interiors',
  });
  const client = await must<{ id: string }>(page, 201, 'POST', `/firms/${firm.id}/clients`, {
    name: 'Made-up client',
    contact: null,
    note: '',
  });
  const job = await must<{ id: string }>(page, 201, 'POST', `/firms/${firm.id}/jobs`, {
    title: 'Bedroom, Sector 57',
    client_id: client.id,
  });
  return { firm: firm.id, job: job.id };
}

keepSwitches();

test('a firm times tasks, with and without a connection', async ({ page, context }, info) => {
  test.skip(info.project.name !== 'real-api', 'the phone width is set inside');
  test.setTimeout(240_000);
  page.setDefaultTimeout(15_000);
  const { firm, job } = await aJob(page, PHONES.estimateOwner);
  const url = `${WEB}/firm/${firm}/jobs/${job}/time`;

  // Off until an owner allows it, on the page that says what is kept.
  await page.goto(url, { waitUntil: 'load' });
  await expect(page.getByTestId('timer-off')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Start' })).toHaveCount(0);
  await page.getByRole('link', { name: 'Data and privacy' }).click();
  await page.getByRole('switch', { name: 'Let us time tasks' }).click();
  await expect(page.getByRole('switch', { name: 'Let us time tasks' })).toBeChecked();
  await look(page, '01-permission');

  await page.clock.install();
  await page.goto(`${WEB}/firm/${firm}/jobs/${job}`, { waitUntil: 'load' });
  await page.getByRole('link', { name: 'Time a task on this job' }).click();
  await expect(page.getByRole('button', { name: 'Start' })).toBeVisible();
  await look(page, '02-start');

  /** 'gone': no connection. 'lost': the server keeps the taps, and its answer never arrives. */
  let net: 'up' | 'gone' | 'lost' = 'up';
  const lost: string[] = [];
  await page.route(`${WEB}/api/v1/firms/**/timings**`, async (route) => {
    if (net === 'gone') return route.abort('internetdisconnected');
    if (net === 'lost' && route.request().url().endsWith('/taps')) {
      net = 'up';
      const u = new URL(route.request().url());
      const { API } = await import('./helpers');
      const res = await route.fetch({ url: `${API}${u.pathname.replace('/api/v1', '')}` });
      expect(res.status()).toBe(200);
      lost.push(route.request().postData()!);
      return route.abort('connectionreset');
    }
    return route.fallback();
  });
  const cut = async () => {
    net = 'gone';
    await context.setOffline(true);
  };
  const back = async () => {
    await context.setOffline(false);
    await page.clock.runFor(15_000);
  };
  const press = (name: string) => page.getByRole('button', { name, exact: true }).click();
  const wait = (minutes: number) => page.clock.runFor(minutes * MIN);
  const start = async (code: string, method: string) => {
    await page.getByLabel('Number of the job in the test').fill(code);
    await page.getByLabel('Way of working').selectOption(method);
    await press('Start');
    await expect(page.getByTestId('timer')).toBeVisible();
  };
  const change = async (activity: string, by = 'firm') => {
    await page.getByLabel('What are you doing?').selectOption(activity);
    await page.getByLabel('Whose time is it?').selectOption(by);
  };
  const finish = async (result: string, unknown: string) => {
    await press('Finish');
    const d = page.getByRole('dialog');
    await d.getByLabel('How did it end?').selectOption(result);
    await d.getByLabel('How many items are still Not known?').fill(unknown);
    await d.getByRole('button', { name: 'Finish' }).click();
    await expect(page.getByTestId('timer')).toHaveCount(0);
  };

  // The way they work today: 40 min work, 15 checking, 30 break, 30 again by hand.
  await cut();
  await start('J03', 'A');
  await wait(20);
  await page.getByLabel('Found a mistake?').selectOption('size');
  await press('Write it down');
  await wait(20);
  await change('check');
  await press('Change to this');
  await wait(15);
  await press('Pause');
  await wait(30);
  await change('by_hand');
  await press('Go on');
  await wait(29);
  await expect(page.getByRole('timer')).toContainText('1:24:');
  await expect(page.getByTestId('timer-waiting')).toContainText('taps are kept on this device');
  await look(page, '03-running-offline');
  await wait(1);
  await finish('after_correction', '1');
  net = 'lost';
  await back();
  await expect.poll(() => lost.length).toBe(1);
  await expect(page.getByTestId('timer-waiting')).toBeVisible();
  await page.waitForTimeout(200);
  await page.clock.runFor(15_000);
  await expect(page.getByTestId('timer-waiting')).toHaveCount(0);

  // The new software: 38 min work with the question answered, 12 by Tatva, 8 more.
  await cut();
  await start('J03', 'C');
  await wait(31);
  await expect(page.getByText('Are you still working on this?')).toBeVisible();
  await look(page, '04-still-working');
  await press('Yes, all of that time');
  await wait(7);
  await change('work', 'tatva');
  await press('Change to this');
  await wait(12);
  await change('check');
  await press('Change to this');
  await wait(8);
  await finish('first_time', '0');
  net = 'up';
  await back();
  await expect(page.getByTestId('timer-waiting')).toHaveCount(0);

  // The device's time of day is moved by three hours while it has no connection.
  await cut();
  await start('J04', 'C');
  await wait(10);
  await press('Pause');
  const now = await page.evaluate(() => Date.now());
  await page.clock.setSystemTime(now + 180 * MIN);
  net = 'up';
  await back();
  await expect(page.getByTestId('timer-waiting')).toHaveCount(0);
  await expect(page.getByRole('timer')).toContainText('0:00:0');

  const kept = await query<{ job_code: string; method: string; n: number; none: number }>(
    `SELECT t.job_code, t.method, count(*)::int AS n, count(*) FILTER (WHERE e.at IS NULL)::int AS none
       FROM firm_timings t JOIN firm_timing_events e ON e.timing_id = t.id
      WHERE t.project_id = $1 GROUP BY t.id ORDER BY t.created_at`,
    [job],
  );
  // Sent twice after the lost answer, kept once.
  expect(kept).toEqual([
    { job_code: 'J03', method: 'A', n: 6, none: 0 },
    { job_code: 'J03', method: 'C', n: 5, none: 0 },
    { job_code: 'J04', method: 'C', n: 2, none: 2 },
  ]);
  const over = page.getByTestId('timed').getByRole('listitem');
  await expect(over).toHaveCount(2);
  await expect(over.nth(1)).toContainText('1 h 25 min');
  await expect(over.nth(0)).toContainText('58 min');

  // One time is corrected, both are said to be right, and the third stays out.
  await over
    .nth(1)
    .getByRole('button', { name: /^Correct a time/ })
    .click();
  const d = page.getByRole('dialog');
  await d.getByLabel('What are you doing?').selectOption('check');
  await d.getByLabel('Right time in minutes').fill('20');
  await d.getByLabel('Why was it wrong?').selectOption('forgot_to_start');
  await d.getByRole('button', { name: 'Save' }).click();
  await expect(over.nth(1)).toContainText('20 min (measured 15 min)');
  for (const i of [0, 1]) {
    await over
      .nth(i)
      .getByRole('button', { name: /^These times are right/ })
      .click();
    await expect(over.nth(i)).toContainText('Meera says these times are right.');
  }
  await look(page, '05-timed');
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Download the times' }).click(),
  ]);
  expect(file.suggestedFilename()).toBe('task-times.xlsx');
  if (OUT) await file.saveAs(`${OUT}/task-times.xlsx`);
});

test('a person checks a quote, and the job is put beside what it cost', async ({ page }, info) => {
  test.skip(info.project.name !== 'real-api', 'the phone width is set inside');
  test.setTimeout(150_000);
  page.setDefaultTimeout(15_000);
  const { firm, job } = await aJob(page, PHONES.export);
  const at = `/firms/${firm}/jobs/${job}/estimates`;
  const line = (label: string, quantity: number, rate_paise: number) => ({
    line_key: randomUUID(),
    room: 'Main bedroom',
    kind: 'material',
    label,
    unit: 'sq_ft',
    rate_paise,
    spec: null,
    source: null,
    description: null,
    pricing_method: 'unit',
    quantity,
    length: null,
    width: null,
    discount: null,
    tax_treatment: 'taxable',
    tax_rate_percent: 18,
  });
  await must(page, 200, 'PUT', `/firms/${firm}/details`, {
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
  await must(page, 200, 'PUT', `${at}/draft/priced`, {
    lines: [line('Wardrobe with sliding shutters', 96.5, 185_000), line('Loft', 21.25, 92_550)],
    payment_terms: '',
    gst_mode: 'exclusive',
    place_of_supply_state_code: '06',
    document_discount: null,
    round_to_rupee: false,
    valid_until: null,
  });
  await must(page, 200, 'POST', `${at}/draft/finalise`, {});

  await page.goto(`${WEB}/firm/${firm}/jobs/${job}/quote/1`, { waitUntil: 'load' });
  const check = page.getByTestId('quote-check');
  await expect(check).toContainText('Nobody has checked this quote yet');
  await expect(page.getByRole('button', { name: 'Copy the link' })).toHaveCount(0);
  await look(page, '06-not-checked');
  const answer = async (name: string) => {
    await check.getByRole('button').click();
    await page.getByRole('dialog').getByRole('radio', { name }).check();
  };
  const save = () =>
    page.getByRole('dialog').getByRole('button', { name: 'Save my check' }).click();
  await answer('Something is wrong');
  await page.getByLabel('Where?').selectOption({ label: 'Loft, Main bedroom' });
  await page.getByLabel('What is wrong?').selectOption('size');
  await look(page, '07-check');
  await save();
  await expect(check).toContainText('Your client cannot get this version');
  await answer('I read it all and it is right');
  await save();
  await expect(check).toContainText('Checked by a person: Meera');
  await expect(page.getByRole('button', { name: /link/i }).first()).toBeVisible();
  await look(page, '08-checked');

  const doc = await must<{ totals: { total: { paise: number } } }>(
    page,
    200,
    'GET',
    `${at}/1/document`,
  );
  await must(page, 200, 'POST', `${at}/1/approval`, {
    total_paise: doc.totals.total.paise,
    approved_on: new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date()),
    proof_kind: 'phone',
    proof_note: '',
  });
  await page.goto(`${WEB}/firm/${firm}/jobs/${job}`, { waitUntil: 'load' });
  await page.getByRole('link', { name: 'Compare the quote with what it cost' }).click();
  const totals = page.getByTestId('actual-totals');
  await expect(totals).toContainText('The job is not done');
  const cost = async (name: string, rupees: string, reason?: string) => {
    await page.getByRole('button', { name }).click();
    const d = page.getByRole('dialog');
    await d.getByLabel('What it cost, in rupees').fill(rupees);
    await d.getByLabel('Number of the paper').fill('Bill 17');
    await d.getByLabel('Day on the paper').fill('2026-12-20');
    if (reason) await d.getByLabel('Why is it different from the quote?').selectOption(reason);
    if (reason) await look(page, '09-cost-form');
    await d.getByRole('button', { name: 'Save' }).click();
    await expect(d).toHaveCount(0);
  };
  await cost('Add the cost of Wardrobe', '1,41,250.50');
  await cost('Add the cost of Loft', '21000', 'measurement');
  await must(page, 200, 'POST', `/firms/${firm}/jobs/${job}/close`, { outcome: 'done' });
  await page.reload({ waitUntil: 'load' });
  await expect(totals).toContainText('The job is done and every line has a cost.');
  await look(page, '10-costs');
});

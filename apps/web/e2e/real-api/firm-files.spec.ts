import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { expect, test, type Download, type Page } from '@playwright/test';
import { keepSwitches, query } from './db';
import { PHONES, WEB, must, signInBrowser } from './helpers';

/**
 * A firm looks at what its client would get, says what is included, and downloads the PDF
 * and both Excel files the worker really made. Everything is made up. SHOTS_DIR keeps the screens.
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
const line = (label: string, room: string | null, quantity: number, rate_paise: number) => ({
  line_key: randomUUID(),
  room,
  kind: 'material',
  label,
  unit: 'sq_ft',
  rate_paise,
  spec: label.startsWith('Wardrobe') ? { note: 'Supplier price list, page 4' } : null,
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
const names = (d: Download) => d.suggestedFilename();
/** The first sheet of a saved workbook, as one text. */
const sheet = async (d: Download) =>
  execFileSync('python3', [
    '-I',
    '-c',
    'import sys,zipfile;z=zipfile.ZipFile(sys.argv[1]);assert z.testzip() is None;sys.stdout.write(z.read("xl/worksheets/sheet1.xml").decode())',
    await d.path(),
  ]).toString();

keepSwitches();

test('a firm downloads what its client gets, and keeps its own copy apart', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'real-api', 'desktop only; the phone width is set below');
  test.setTimeout(150_000);
  page.setDefaultTimeout(15_000);
  await query(
    `UPDATE settings SET value = '{"enabled":true}'::jsonb
      WHERE key IN ('features.lab_firms', 'features.lab_firm_exports',
                    'features.project_record', 'features.quotation_studio')`,
  );
  await signInBrowser(page, PHONES.export, 'Meera Owner');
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
    number_prefix: 'NEEM',
    default_terms: '',
    payment_instructions: '',
  });
  const client = await must<{ id: string }>(page, 201, 'POST', `/firms/${firm.id}/clients`, {
    name: 'रवि कुमार',
    contact: null,
    note: '',
  });
  const job = await must<{ id: string }>(page, 201, 'POST', `/firms/${firm.id}/jobs`, {
    title: 'Two bedrooms, Sector 57',
    client_id: client.id,
  });
  const at = `/firms/${firm.id}/jobs/${job.id}/estimates`;
  const lines = [
    line('Wardrobe with sliding shutters', 'Main bedroom', 96.5, 185_000),
    line('Study table, wall hung', 'Main bedroom', 8, 0),
    line('Loft above the wardrobe', 'Second bedroom', 21.25, 92_550),
  ];
  const put = (rows: object[]) =>
    must(page, 200, 'PUT', `${at}/draft/priced`, {
      lines: rows,
      payment_terms: 'Half at the start, the rest when the work is handed over.',
      gst_mode: 'exclusive',
      place_of_supply_state_code: '06',
      document_discount: null,
      round_to_rupee: false,
      valid_until: null,
    });
  await put(lines);

  // The draft, with a line that has no rate yet.
  await page.goto(`${WEB}/firm/${firm.id}/jobs/${job.id}`, { waitUntil: 'load' });
  await page.getByRole('link', { name: 'PDF and Excel files' }).click();
  await expect(page.getByTestId('file-state')).toContainText('Rate needed on 1 line.');
  await page.getByRole('button', { name: 'Choose' }).click();
  await page.getByLabel('Cabinets', { exact: true }).selectOption('included');
  await page.getByLabel('Electrical points', { exact: true }).selectOption('by_others');
  await page.getByLabel('Note on electrical points (optional)').fill('By your electrician');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByTestId('file-scope')).toContainText('By your electrician');
  await shot(page, '01-draft');
  const save = async (name: string) => {
    const [file] = await Promise.all([
      page.waitForEvent('download', { timeout: 40_000 }),
      page.getByRole('button', { name }).click(),
    ]);
    return file;
  };
  expect(names(await save('Download the PDF'))).toBe('quote-v1.pdf');

  // With every rate there it is made final, and both copies are made.
  await put(lines.map((l) => (l.rate_paise ? l : { ...l, rate_paise: 64_000 })));
  await must(page, 200, 'POST', `${at}/draft/finalise`, {});
  await page.reload({ waitUntil: 'load' });
  await expect(page.getByRole('button', { name: 'Download the PDF' })).toBeVisible();
  await expect(page.getByTestId('file-state')).toHaveCount(0);
  await shot(page, '02-final');
  const ours = await save('Download the Excel file');
  expect(names(ours)).toBe('quote-v1.xlsx');
  expect(await sheet(ours)).not.toContain('Supplier price list');
  await page.getByRole('radio', { name: /Internal copy/ }).check();
  const own = await save('Download the internal Excel file');
  expect(names(own)).toBe('quote-v1-internal.xlsx');
  expect(await sheet(own)).toContain('Supplier price list');

  await page.setViewportSize({ width: 390, height: 844 });
  await shot(page, '03-internal-phone');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
});

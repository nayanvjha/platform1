import { expect, test, type Page } from '@playwright/test';
import type {
  AdminProfessionalListItem,
  AdminProfessionalRecord,
  AdminProfessionalSummary,
} from '@tatva/contracts';
import { apiError, routeOps, uid, type OpsAnswer, type OpsCall } from './operations-routes';
import { AT, ID, LIVE, TRADE, WITH_EXTRAS } from './professional-record';
import { signInStaff } from './session';
import { PNG } from './verification-routes';

const ADMIN = 'http://admin.localhost:3000';

const SUMMARY: AdminProfessionalSummary = {
  registered: 4,
  incomplete: 1,
  pending: 1,
  under_review: 0,
  corrections: 0,
  approved: 2,
  live: 1,
  hidden: 1,
  rejected: 0,
  suspended: 0,
  generated_at: AT,
};

const item = (
  n: number,
  name: string,
  extra: Partial<AdminProfessionalListItem> = {},
): AdminProfessionalListItem => ({
  id: uid(n),
  display_name: name,
  business_name: null,
  primary_category: TRADE,
  areas: ['Sector 56'],
  area_count: 1,
  stage: 'live',
  live: true,
  is_sample: false,
  registered_at: AT,
  open_case: null,
  ...extra,
});

const HIDDEN: AdminProfessionalRecord = {
  ...LIVE,
  stage: 'hidden',
  listing: { live: false, blockers: ['listing_hidden'], hidden_at: AT, hidden_by: 'Meera Ops' },
};

/** Everything that follows a change here takes the professional out of the marketplace. */
const offMarket = (status: string, blocker: string) => ({
  status: 200,
  body: {
    professional_id: ID,
    verification_status: status,
    listing_hidden_at: blocker === 'listing_hidden' ? AT : null,
    live: false,
    blockers: [blocker],
  },
});

const LATER = '2026-12-16T06:00:00.000Z';
/** The staff link of a private image. */
const LOGO = (): OpsAnswer => ({
  status: 200,
  body: { url: PNG, expires_at: LATER, mime: 'image/png', width: 1, height: 1 },
});

async function routes(
  page: Page,
  reply: (c: OpsCall) => OpsAnswer,
  file: () => OpsAnswer = () => null,
) {
  return routeOps(page, (c) => {
    if (c.path.startsWith('/files/') && !c.path.startsWith('/files/review')) return file();
    if (!c.path.startsWith('/professionals')) return null;
    if (c.path === '/professionals/summary') return { status: 200, body: SUMMARY };
    // The badges panel reads beside the record (HZ-11): switched off here, and never counted as a
    // read of the record itself.
    if (c.path.endsWith('/badges')) return { status: 404, body: apiError('NOT_FOUND') };
    return reply(c);
  });
}

async function openRecord(page: Page) {
  await page.goto(`${ADMIN}/professionals/${ID}`);
  const ask = page.getByRole('dialog', { name: 'Why are you opening this record?' });
  await expect(ask).toBeVisible();
  await ask.getByLabel('Reason').selectOption({ index: 1 });
  await ask.getByRole('button', { name: 'Open record' }).click();
}

test.describe('Professionals register', () => {
  test.skip(({ isMobile }) => isMobile, 'The console is used on a computer');
  test.beforeEach(async ({ page, context }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await signInStaff(context, 'ops');
  });

  test('Counts, stages and a name search that never reaches the address', async ({ page }) => {
    const calls = await routes(page, (c) => {
      const b = c.body as { name?: string; stage?: string };
      const rows = [
        item(5101, 'Asha Electricals'),
        item(5103, 'Ravi Kumar', { stage: 'pending', live: false }),
      ].filter((r) => !b.name || r.display_name.toLowerCase().includes(b.name));
      return { status: 200, body: { data: rows, next_cursor: null } };
    });
    await page.goto(`${ADMIN}/professionals`);
    await expect(page.getByRole('heading', { level: 1, name: 'Professionals' })).toBeVisible();
    const table = page.getByRole('table', { name: 'Professionals, newest first' });
    await expect(table.getByRole('row', { name: /Asha Electricals.*Live.*Yes/ })).toBeVisible();
    await expect(table.getByRole('row', { name: /Ravi Kumar.*Pending.*No/ })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Pending, 1' })).toBeVisible();
    // Every stage can be reached: none is cut off at the edge.
    await expect(page.getByRole('link', { name: 'Suspended, 0' })).toBeInViewport({ ratio: 1 });
    await page.getByLabel('Name or business').fill('asha');
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    await expect(table.getByRole('row', { name: /Ravi Kumar/ })).toHaveCount(0);
    expect(page.url()).toBe(`${ADMIN}/professionals`);
    await expect
      .poll(() => calls.filter((c) => c.method === 'POST').at(-1)!.body)
      .toEqual({ name: 'asha' });
    await page.getByRole('link', { name: 'Pending, 1' }).click();
    await expect(page).toHaveURL(`${ADMIN}/professionals?stage=pending`);
    await expect
      .poll(() => calls.some((c) => (c.body as { stage?: string })?.stage === 'pending'))
      .toBe(true);
  });

  test('Filters by what the profile misses, keeps it with a stage, and clears it (HZ-02)', async ({
    page,
  }) => {
    const calls = await routes(page, () => ({
      status: 200,
      body: { data: [item(5101, 'Asha Electricals')], next_cursor: null },
    }));
    const last = () => calls.filter((c) => c.path === '/professionals/search').at(-1)?.body;
    await page.goto(`${ADMIN}/professionals`);
    await page.getByLabel('Missing from the profile').selectOption('cover');
    await expect(page).toHaveURL(`${ADMIN}/professionals?missing=cover`);
    await expect.poll(last).toEqual({ missing: 'cover' });
    await page.getByRole('link', { name: 'Pending, 1' }).click();
    await expect.poll(last).toEqual({ stage: 'pending', missing: 'cover' });
    await page.getByRole('button', { name: 'Clear filters' }).click();
    await expect(page).toHaveURL(`${ADMIN}/professionals?stage=pending`);
    await expect.poll(last).toEqual({ stage: 'pending' });
    // An unknown value in the address is ignored, never sent.
    await page.goto(`${ADMIN}/professionals?missing=score`);
    await expect.poll(last).toEqual({});
  });

  test('A new registration shows without a reload', async ({ page }) => {
    await page.clock.install();
    let rows = [item(5101, 'Asha Electricals')];
    await routes(page, () => ({ status: 200, body: { data: rows, next_cursor: null } }));
    await page.goto(`${ADMIN}/professionals`);
    await page.clock.runFor(1_000);
    await expect(page.getByRole('link', { name: 'Asha Electricals' })).toBeVisible();
    rows = [item(5104, 'New Painter', { stage: 'incomplete', live: false }), ...rows];
    await page.clock.runFor(16_000);
    await expect(page.getByRole('link', { name: 'New Painter' })).toBeVisible();
  });

  test('"Show more" during a quiet refresh adds its page once', async ({ page }) => {
    await page.clock.install();
    const first = [item(5101, 'Asha Electricals')];
    await routes(page, (c) => {
      const { cursor } = c.body as { cursor?: string };
      return {
        status: 200,
        body: cursor
          ? { data: [item(5103, 'Ravi Kumar')], next_cursor: null }
          : { data: first, next_cursor: 'c1' },
      };
    });
    await page.goto(`${ADMIN}/professionals`);
    await page.clock.runFor(1_000);
    await expect(page.getByRole('link', { name: 'Asha Electricals' })).toBeVisible();
    // The next quiet refresh hangs until after "Show more" has answered.
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    let holding = true;
    await page.route('**/professionals/summary', async (route) => {
      if (holding) await held;
      await route.fallback();
    });
    await page.clock.runFor(15_000);
    await page.getByRole('button', { name: 'Show more' }).click();
    await expect(page.getByRole('link', { name: 'Ravi Kumar' })).toBeVisible();
    holding = false;
    const late = page.waitForResponse('**/professionals/summary');
    release();
    await late;
    await expect(page.getByRole('link', { name: 'Ravi Kumar' })).toHaveCount(1);
    await expect(page.getByRole('button', { name: 'Show more' })).toHaveCount(0);
  });

  test('Record: nothing is read before a reason; hide asks why and reads the result back', async ({
    page,
  }) => {
    let record = LIVE;
    const calls = await routes(page, (c) => {
      if (c.method === 'GET') return { status: 200, body: record };
      record = HIDDEN;
      return offMarket('verified', 'listing_hidden');
    });
    await page.goto(`${ADMIN}/professionals/${ID}`);
    await expect(page.getByRole('dialog')).toBeVisible();
    expect(calls.filter((c) => c.path === `/professionals/${ID}`)).toHaveLength(0);
    await openRecord(page);
    await expect(page.getByText('Live in the marketplace.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Open person record' })).toBeVisible();
    const read = calls.find((c) => c.path === `/professionals/${ID}`)!;
    expect(read.headers['x-access-reason']).toBeTruthy();
    await page.getByRole('button', { name: 'Hide listing' }).click();
    const dialog = page.getByRole('dialog', { name: /Hide Asha Electricals/ });
    await dialog.getByLabel('Reason (required)').fill('Ticket 5101');
    await dialog.getByRole('button', { name: 'Hide listing' }).click();
    await expect(page.getByText('Asha Electricals is not in the marketplace.')).toBeVisible();
    await expect(page.getByText(/Staff hid the listing\. Meera Ops/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Show listing' })).toBeVisible();
    const sent = calls.find((c) => c.path.endsWith('/listing'))!;
    expect(sent.body).toEqual({ action: 'hide' });
    expect(decodeURIComponent(sent.headers['x-action-reason']!)).toBe('Ticket 5101');
  });

  test('Suspending needs a reason the professional sees, and a colleague must reinstate', async ({
    page,
  }) => {
    let record = LIVE;
    const calls = await routes(page, (c) => {
      if (c.method === 'GET') return { status: 200, body: record };
      record = {
        ...LIVE,
        stage: 'suspended',
        verification_status: 'suspended',
        verification_suspension: {
          at: AT,
          reason_code: 'fraud_suspected',
          staff_name: 'Meera Ops',
          by_you: true,
        },
        listing: { ...LIVE.listing, live: false, blockers: ['verification_suspended'] },
      };
      return offMarket('suspended', 'verification_suspended');
    });
    await openRecord(page);
    await page.getByRole('button', { name: 'Suspend verification' }).click();
    const dialog = page.getByRole('alertdialog');
    await dialog.getByLabel('Reason (required)').fill('Two complaints, ticket 5102');
    // The button reads as unavailable until a reason is chosen; pressing it says what is missing.
    await dialog.getByRole('button', { name: 'Suspend verification' }).click({ force: true });
    await expect(dialog.getByText('Choose a reason.')).toBeVisible();
    await dialog.getByLabel('Reason the professional sees').selectOption('fraud_suspected');
    await dialog.getByRole('button', { name: 'Suspend verification' }).click();
    await expect(page.getByText(/Verification is suspended\. Suspected fraud\./)).toBeVisible();
    expect(calls.find((c) => c.path.endsWith('/verification-status'))!.body).toEqual({
      action: 'revoke',
      reason_code: 'fraud_suspected',
    });
    await page.getByRole('button', { name: 'Reinstate verification' }).click();
    await expect(page.getByText(/a different staff member must reinstate it/)).toBeVisible();
  });

  test('A refused change keeps the typed text; a conflict asks for a reload', async ({ page }) => {
    let status = 500;
    await routes(page, (c) =>
      c.method === 'GET'
        ? { status: 200, body: LIVE }
        : { status, body: apiError(status === 409 ? 'INVALID_STATE' : 'INTERNAL') },
    );
    await openRecord(page);
    await page.getByRole('button', { name: 'Hide listing' }).click();
    const dialog = page.getByRole('dialog', { name: /Hide Asha Electricals/ });
    await dialog.getByLabel('Reason (required)').fill('Ticket 5101');
    await dialog.getByRole('button', { name: 'Hide listing' }).click();
    await expect(dialog.getByText(/We couldn't save this change/)).toBeVisible();
    await expect(dialog.getByLabel('Reason (required)')).toHaveValue('Ticket 5101');
    status = 409;
    await dialog.getByRole('button', { name: 'Hide listing' }).click();
    await expect(dialog.getByText(/This was changed by someone else/)).toBeVisible();
  });

  test('A saved change stays on screen when the record cannot be read again', async ({ page }) => {
    let reads = 0;
    let record = LIVE;
    await routes(page, (c) => {
      if (c.method === 'GET') {
        reads += 1;
        return reads === 2
          ? { status: 500, body: apiError('INTERNAL') }
          : { status: 200, body: record };
      }
      record = HIDDEN;
      return offMarket('verified', 'listing_hidden');
    });
    await openRecord(page);
    await page.getByRole('button', { name: 'Hide listing' }).click();
    const dialog = page.getByRole('dialog', { name: /Hide Asha Electricals/ });
    await dialog.getByLabel('Reason (required)').fill('Ticket 5101');
    await dialog.getByRole('button', { name: 'Hide listing' }).click();
    await expect(page.getByText(/Your change was saved, but/)).toBeVisible();
    await expect(page.getByRole('heading', { level: 1, name: 'Asha Electricals' })).toBeVisible();
    await page.getByRole('button', { name: 'Read it again' }).click();
    await expect(page.getByText(/Staff hid the listing/)).toBeVisible();
    await expect(page.getByText(/Your change was saved, but/)).toHaveCount(0);
  });

  test('What the professional added: logo, qualifications, prices and the declaration', async ({
    page,
  }) => {
    const calls = await routes(page, () => ({ status: 200, body: WITH_EXTRAS }), LOGO);
    await openRecord(page);
    const logo = page.getByRole('region', { name: 'Logo' });
    await expect(logo.getByRole('img', { name: 'Logo of Asha Electricals' })).toBeVisible();
    const opened = calls.find((c) => c.path === `/files/${WITH_EXTRAS.logo_file_id}`)!;
    const read = calls.find((c) => c.path === `/professionals/${ID}`)!;
    expect(opened.headers['x-access-reason']).toBe(read.headers['x-access-reason']);
    const list = page.getByRole('list', { name: 'Qualifications' });
    const wireman = list.getByRole('listitem').filter({ hasText: 'Wireman licence' });
    await expect(wireman.getByText('Licence · Sample State Licensing Board · 2014')).toBeVisible();
    await expect(wireman.getByText('Not checked by Tatva')).toBeVisible();
    await expect(
      list
        .getByRole('listitem')
        .filter({ hasText: 'Home automation course' })
        .getByText('Checked by Meera Ops, Wed 16 Dec 2026'),
    ).toBeVisible();
    const prices = page.getByRole('table', { name: 'Typical prices, typed by the professional' });
    await expect(prices.getByRole('cell', { name: 'Rs 450 to Rs 600 per point' })).toBeVisible();
    await expect(prices.getByRole('cell', { name: 'Rs 1,50,000 per project' })).toBeVisible();
    await expect(
      page
        .getByRole('region', { name: 'Declaration' })
        .getByText('Accepted on Wed 16 Dec 2026, wording 2026-12-draft-1'),
    ).toBeVisible();
  });

  test('Nothing added: each panel says so, and a missing declaration says why', async ({
    page,
  }) => {
    const calls = await routes(page, () => ({ status: 200, body: LIVE }));
    await openRecord(page);
    await expect(page.getByText('No logo added.')).toBeVisible();
    await expect(page.getByText('No qualifications added.')).toBeVisible();
    await expect(page.getByText('No prices added.')).toBeVisible();
    await expect(
      page.getByText('Not recorded: sent from an earlier version of the app.'),
    ).toBeVisible();
    expect(calls.filter((c) => c.path.startsWith('/files/'))).toHaveLength(0);
  });

  test('A logo that cannot be opened says so and can be tried again', async ({ page }) => {
    let up = false;
    await routes(
      page,
      () => ({ status: 200, body: WITH_EXTRAS }),
      () => (up ? LOGO() : { status: 500, body: apiError('INTERNAL') }),
    );
    await openRecord(page);
    await expect(page.getByText("We couldn't open the logo.")).toBeVisible();
    up = true;
    await page.getByRole('button', { name: 'Try the logo again' }).click();
    await expect(page.getByRole('img', { name: 'Logo of Asha Electricals' })).toBeVisible();
  });

  test('A qualification is marked as checked with a reason, and the mark can be removed', async ({
    page,
  }) => {
    let record = WITH_EXTRAS;
    const calls = await routes(
      page,
      (c) => {
        if (c.method === 'GET') return { status: 200, body: record };
        const { checked } = c.body as { checked: boolean };
        const [first, second] = record.qualifications;
        const next = {
          ...first!,
          checked_at: checked ? AT : null,
          checked_by: checked ? 'Meera Ops' : null,
        };
        record = { ...record, qualifications: [next, second!] };
        return { status: 200, body: next };
      },
      LOGO,
    );
    await openRecord(page);
    const mark = page.getByRole('button', { name: 'Mark as checked: Wireman licence' });
    await mark.focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Mark this entry as checked?' });
    await expect(dialog.getByText('Wireman licence')).toBeVisible();
    // Esc leaves it alone and gives the keyboard back to the button.
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(mark).toBeFocused();
    await page.keyboard.press('Enter');
    // No reason, no change.
    await dialog.getByRole('button', { name: 'Mark as checked' }).click({ force: true });
    await expect(dialog.getByText('Add a reason. It is saved in the audit log.')).toBeVisible();
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(0);
    await dialog.getByLabel('Reason (required)').fill('Saw the licence, ticket 5101');
    await dialog.getByRole('button', { name: 'Mark as checked' }).click();
    const row = page.getByRole('listitem').filter({ hasText: 'Wireman licence' });
    await expect(row.getByText('Checked by Meera Ops, Wed 16 Dec 2026')).toBeVisible();
    const sent = calls.find((c) => c.method === 'POST')!;
    expect(sent.path).toBe(`/professionals/${ID}/qualifications/${uid(5111)}/check`);
    expect(sent.body).toEqual({ checked: true, if_updated_at: AT });
    expect(decodeURIComponent(sent.headers['x-action-reason']!)).toBe(
      'Saw the licence, ticket 5101',
    );
    const remove = page.getByRole('button', { name: 'Remove check: Wireman licence' });
    await expect(remove).toBeFocused();
    await remove.click();
    const undo = page.getByRole('dialog', { name: 'Remove the check from this entry?' });
    await undo.getByLabel('Reason (required)').fill('Wrong licence, ticket 5102');
    await undo.getByRole('button', { name: 'Remove check' }).click();
    await expect(row.getByText('Not checked by Tatva')).toBeVisible();
    expect(calls.filter((c) => c.method === 'POST').at(-1)!.body).toEqual({
      checked: false,
      if_updated_at: AT,
    });
  });

  test('Words changed since they were read: nothing is marked and the record is read again', async ({
    page,
  }) => {
    let record = WITH_EXTRAS;
    await routes(
      page,
      (c) => {
        if (c.method === 'GET') return { status: 200, body: record };
        const [first, second] = record.qualifications;
        const edited = { ...first!, title: 'Wireman licence, class A', updated_at: LATER };
        record = { ...record, qualifications: [edited, second!] };
        return {
          status: 409,
          body: apiError('INVALID_STATE', { reason: 'changed', updated_at: LATER }),
        };
      },
      LOGO,
    );
    await openRecord(page);
    await page.getByRole('button', { name: 'Mark as checked: Wireman licence' }).click();
    const dialog = page.getByRole('dialog', { name: 'Mark this entry as checked?' });
    await dialog.getByLabel('Reason (required)').fill('Saw the licence, ticket 5101');
    const confirm = dialog.getByRole('button', { name: 'Mark as checked' });
    await confirm.click();
    await expect(
      dialog.getByText(/The professional changed this entry after you opened the record/),
    ).toBeVisible();
    await expect(confirm).toHaveAttribute('aria-disabled', 'true');
    await dialog.getByRole('button', { name: 'Reload the record' }).click();
    await expect(dialog).toBeHidden();
    const row = page.getByRole('listitem').filter({ hasText: 'Wireman licence, class A' });
    await expect(row.getByText('Not checked by Tatva')).toBeVisible();
  });

  test('Support cannot open the register, and nothing is requested', async ({ page, context }) => {
    await context.clearCookies();
    await signInStaff(context, 'support');
    const calls = await routes(page, () => null);
    await page.goto(`${ADMIN}/professionals`);
    await expect(page.getByText('You cannot open professionals')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Professionals' })).toHaveCount(0);
    await page.goto(`${ADMIN}/professionals/${ID}`);
    await expect(page.getByText('You cannot open professionals')).toBeVisible();
    expect(calls.filter((c) => c.path.startsWith('/professionals'))).toHaveLength(0);
  });
});

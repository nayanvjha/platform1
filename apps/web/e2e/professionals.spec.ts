import { expect, test, type Page } from '@playwright/test';
import type {
  AdminProfessionalListItem,
  AdminProfessionalRecord,
  AdminProfessionalSummary,
} from '@tatva/contracts';
import { apiError, routeOps, uid, type OpsAnswer, type OpsCall } from './operations-routes';
import { signInStaff } from './session';

const ADMIN = 'http://admin.localhost:3000';
const AT = '2026-12-16T05:00:00.000Z';
const ID = uid(5101);
const CASE = uid(5102);
const TRADE = { id: uid(11), name: 'Electrician' };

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

const LIVE: AdminProfessionalRecord = {
  id: ID,
  user_id: uid(5100),
  slug: 'asha-electricals',
  display_name: 'Asha Electricals',
  business_name: 'Asha Electricals',
  headline: 'Home wiring and repairs',
  bio: 'Twelve years of home wiring.',
  years_experience: 12,
  team_size: 3,
  phone_masked: '+91 XXXXX X3210',
  account_status: 'active',
  is_sample: false,
  registered_at: AT,
  onboarding_completed_at: AT,
  missing_items: [],
  stage: 'live',
  verification_status: 'verified',
  verified_at: AT,
  verification_suspension: null,
  listing: { live: true, blockers: [], hidden_at: null, hidden_by: null },
  primary_category: TRADE,
  additional_categories: [],
  services: [{ id: uid(12), name: 'Wiring' }],
  areas: [{ id: uid(13), name: 'Sector 56' }],
  coa_registration_no: null,
  coa_checked_at: null,
  projects: [
    {
      id: uid(14),
      title: 'Flat rewiring',
      status: 'published',
      photos: 3,
      ready_photos: 3,
      moderation_hidden: false,
    },
  ],
  cases: [
    {
      id: CASE,
      kind: 'initial',
      status: 'verified',
      submitted_at: AT,
      review_started_at: AT,
      decided_at: AT,
      decided_by: 'Meera Ops',
      decision_reason_code: null,
    },
  ],
  notes: [],
  history: [
    {
      action: 'professional.create',
      actor: 'member',
      staff_name: null,
      reason: null,
      created_at: AT,
    },
  ],
};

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

async function routes(page: Page, reply: (c: OpsCall) => OpsAnswer) {
  return routeOps(page, (c) => {
    if (!c.path.startsWith('/professionals')) return null;
    if (c.path === '/professionals/summary') return { status: 200, body: SUMMARY };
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

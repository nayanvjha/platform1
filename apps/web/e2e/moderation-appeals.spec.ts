import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import type { Me, MemberRemoval } from '@tatva/contracts';
import { expect, test, type Page, type Route } from '@playwright/test';
import { signInStaff } from './session';
import { SAMPLE_APPEAL, SAMPLE_APPEAL_CASE } from './stub-console';

/**
 * PT-10 part 3 (web and console): decisions about my content and the second look; the staff appeals
 * and the one queue, at 1440, 768 and 375 px (the console at 1440, 1024 and 900). TEST FIXTURES only; the rules
 * are in apps/api/test/moderation-appeals.e2e.test.ts. Runs only with COMMUNITY_E2E=on.
 */
test.skip(process.env.COMMUNITY_E2E !== 'on', 'COMMUNITY_E2E=on only');

const BASE = 'http://localhost:3000';
const ADMIN = 'http://admin.localhost:3000';
const AXE = createRequire(join(process.cwd(), 'package.json')).resolve('axe-core/axe.min.js');
const SITE = [
  { width: 1440, height: 900 },
  { width: 768, height: 1024 },
  { width: 375, height: 812 },
];
const CONSOLE = [
  { width: 1440, height: 900 },
  { width: 1024, height: 768 },
  { width: 900, height: 900 },
];
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const json = (route: Route, status: number, body: unknown) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

async function shot(page: Page, name: string) {
  const dir = process.env.SHOTS_DIR;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  await page.screenshot({ path: join(dir, `${name}-${page.viewportSize()!.width}.png`) });
}
/** Nothing past the edge, and no serious accessibility fault. */
async function sound(page: Page) {
  expect(
    await page.evaluate(() =>
      [...document.querySelectorAll('main *')]
        // A cell may run past a table that scrolls sideways; the table itself may not.
        .filter((e) => !e.parentElement?.closest('table'))
        .filter((e) => e.getBoundingClientRect().right > innerWidth + 1)
        .map((e) => e.outerHTML.slice(0, 80)),
    ),
  ).toEqual([]);
  await page.addScriptTag({ path: AXE });
  const bad = await page.evaluate(async () => {
    const w = window as unknown as {
      axe: {
        run: (
          c: Element,
          o: object,
        ) => Promise<{
          violations: { id: string; impact: string | null; nodes: { target: string[] }[] }[];
        }>;
      };
    };
    const r = await w.axe.run(document.querySelector('main') ?? document.body, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
    });
    return r.violations
      .filter((v) => v.impact === 'serious' || v.impact === 'critical')
      .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join('; ')}`);
  });
  expect(bad).toEqual([]);
}

const ME: Me = {
  id: id(9),
  name: 'Sample Member',
  phone_last2: '04',
  email: null,
  email_verified: false,
  email_pending: false,
  locale: 'en-IN',
  roles: ['homeowner'],
  active_role: 'homeowner',
  status: 'active',
  push_quiet_hours: false,
  contact_warning_seen: false,
  consent: { required: false, reason: null, notice_ids: [] },
  onboarding: {
    name_done: true,
    role_done: true,
    homeowner_done: true,
    professional_step: null,
    professional_done: null,
  },
  suspension: null,
  deletion: null,
  professional: null,
  created_at: '2026-11-01T00:00:00.000Z',
};
const decisions = (): MemberRemoval[] => [
  {
    id: id(1),
    content: 'photo',
    title: 'Sample kitchen',
    reason: 'We removed it after a complaint about who owns it.',
    decided_at: '2026-12-20T10:00:00.000Z',
    can_appeal: true,
    appeal: null,
  },
  {
    id: id(2),
    content: 'photo_question',
    title: null,
    reason: 'We hid it because of spam.',
    decided_at: '2026-12-11T10:00:00.000Z',
    can_appeal: false,
    appeal: {
      state: 'upheld',
      requested_at: '2026-12-12T10:00:00.000Z',
      decided_at: '2026-12-13T10:00:00.000Z',
    },
  },
];

test('A member reads the decisions and asks once for a second look', async ({ page }) => {
  await page.context().addCookies(
    [
      { name: '__Host-tatva_member', value: 'e2e-member', httpOnly: true },
      { name: '__Host-tatva_csrf', value: 'e2e-csrf', httpOnly: false },
    ].map((c) => ({
      ...c,
      domain: 'localhost',
      path: '/',
      secure: true,
      sameSite: 'Lax' as const,
    })),
  );
  const list = decisions();
  let sent: unknown = null;
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/api/v1/auth/web/status') return json(route, 200, { enabled: true });
    if (url.pathname === '/api/v1/me') return json(route, 200, ME);
    if (url.pathname === '/api/v1/auth/sessions') return json(route, 200, { items: [] });
    if (url.pathname === '/api/v1/me/removals') return json(route, 200, { data: list });
    if (url.pathname === '/api/v1/me/rights-cases') return json(route, 200, { data: [] });
    if (url.pathname.endsWith('/appeal')) {
      sent = route.request().postDataJSON();
      const requested_at = '2026-12-21T10:00:00.000Z';
      list[0] = {
        ...list[0]!,
        can_appeal: false,
        appeal: { state: 'requested', requested_at, decided_at: null },
      };
      return json(route, 201, { removal_id: id(1), state: 'requested', requested_at });
    }
    const r = await route.fetch({ url: `http://127.0.0.1:4100${url.pathname}${url.search}` });
    await route.fulfill({ response: r });
  });
  for (const size of SITE) {
    await page.setViewportSize(size);
    // The way in: Account, Privacy.
    await page.goto(`${BASE}/account#privacy`);
    const way = page.getByRole('link', { name: 'Decisions about your content' });
    // On a phone the sections are closed until pressed, unless the address names one.
    await expect(way).toBeVisible();
    await way.scrollIntoViewIfNeeded();
    await shot(page, '00-account');
    await way.click();
    await expect(page).toHaveURL(/account\/decisions/);
    await expect(
      page.getByRole('heading', { level: 1, name: 'Decisions about your content' }),
    ).toBeVisible();
    await expect(page.getByText('Your photo in Sample kitchen').first()).toBeVisible();
    await sound(page);
    await shot(page, '01-decisions');
    await page.getByRole('button', { name: /^Ask for a second look/ }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await shot(page, '02-ask');
    await page.keyboard.press('Escape');
  }
  await page.getByRole('button', { name: /^Ask for a second look/ }).click();
  await page.getByLabel('Why should we look again?').fill('Sample words: I took this photo.');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByText('Sent. We will tell you what we decide.')).toBeVisible();
  await expect(page.getByText(/A different person is checking it/)).toBeVisible();
  expect(sent).toEqual({ reason: 'Sample words: I took this photo.' });
  await shot(page, '03-sent');
});

test('Staff see every case together and open an appeal with a reason', async ({
  page,
  context,
}) => {
  await signInStaff(context, 'ops');
  for (const size of CONSOLE) {
    await page.setViewportSize(size);
    await page.goto(`${ADMIN}/moderation`);
    await expect(page.getByRole('heading', { level: 1, name: 'All cases' })).toBeVisible();
    await expect(page.getByRole('table').getByRole('row')).toHaveCount(4);
    await sound(page);
    await shot(page, '04-cases');
    await page.goto(`${ADMIN}/appeals`);
    await expect(page.getByText('2 waiting')).toBeVisible();
    await expect(page.getByText('Someone else must decide')).toBeVisible();
    await sound(page);
    await shot(page, '05-appeals');
  }
  await page.goto(`${ADMIN}/moderation`);
  await page.getByLabel('Why').selectOption('privacy');
  await page.getByRole('button', { name: 'Show' }).click();
  await expect(page).toHaveURL(/reason=privacy/);
  await expect(page.getByRole('table').getByRole('row')).toHaveCount(2);

  let why: string | undefined;
  await page.route(`**/api/v1/admin/appeals/${SAMPLE_APPEAL}`, (route) => {
    why = route.request().headers()['x-access-reason'];
    return json(route, 200, SAMPLE_APPEAL_CASE);
  });
  await page.goto(`${ADMIN}/appeals/${SAMPLE_APPEAL}`);
  await expect(page.getByText('Why are you opening this appeal?')).toBeVisible();
  await shot(page, '06-why');
  expect(why).toBeUndefined();
  await page.getByRole('button', { name: 'Open appeal' }).click();
  await expect(page.getByText(/this is my own project/)).toBeVisible();
  expect(why).toBeTruthy();
  for (const size of CONSOLE) {
    await page.setViewportSize(size);
    await sound(page);
    await shot(page, '07-case');
  }
  await page.getByRole('button', { name: 'Change it and put the content back' }).click();
  await expect(page.getByRole('button', { name: 'Put it back' })).toBeVisible();
  await shot(page, '08-decide');
});

test('Support sees the queue but no way into an appeal', async ({ page, context }) => {
  await signInStaff(context, 'support');
  await page.goto(`${ADMIN}/appeals`);
  await expect(page.getByText('Requires Ops role').first()).toBeVisible();
  await expect(page.getByRole('table').getByRole('link')).toHaveCount(0);
});

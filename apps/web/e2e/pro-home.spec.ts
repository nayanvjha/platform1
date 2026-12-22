import { expect, type Page, type Route, test } from '@playwright/test';
import { expectNoSeriousAxe } from './ai-workspace-helpers';

/**
 * HZ-10: the professional's web home against the stub. The switches are on in the stub
 * (PRO_HOME_E2E=on); the browser's API calls are answered here by a small in-memory lead, so a
 * stage move changes the next read (the rules are in apps/api/test). This is not the staging walk
 * the prompt names. TEST FIXTURES only.
 */
test.skip(process.env.PRO_HOME_E2E !== 'on', 'PRO_HOME_E2E=on only');

const CONV = '00000000-0000-4000-8000-0000000e0001';
const T = '2026-12-10T05:00:00.000Z';
const json = (route: Route, status: number, body: unknown) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

const BADGE = {
  code: 'verified',
  label: 'Verified by Tatva',
  meaning: 'Tatva staff checked this profile and verified it.',
  basis: [{ label: 'Verification', value: 'Verified' }],
  granted_at: T,
};

async function signIn(page: Page, role: 'professional' | 'homeowner') {
  let stage = 'new';
  let replied = false;
  const lead = () => ({
    conversation_id: CONV,
    stage,
    manual: stage === 'site_visit',
    stage_changed_at: null,
    homeowner_first_name: 'Asha',
    created_at: T,
    last_message_at: T,
    reply_due: !replied,
    request: null,
    note: null,
    waiting_since: replied ? null : T,
    lost_reason: null,
    project_id: null,
    consultation: { date: '2026-12-30', part: 'evening' },
  });
  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/v1', '');
    if (path === '/me')
      return json(route, 200, {
        id: '00000000-0000-4000-8000-0000000e0002',
        name: 'Meera Shah',
        phone_last2: '02',
        email: null,
        email_verified: false,
        email_pending: false,
        locale: 'en-IN',
        roles: role === 'professional' ? ['homeowner', 'professional'] : ['homeowner'],
        active_role: role,
        status: 'active',
        push_quiet_hours: false,
        contact_warning_seen: true,
        consent: { required: false, reason: null, notice_ids: [] },
        onboarding: {
          name_done: true,
          role_done: true,
          homeowner_done: true,
          professional_step: null,
          professional_done: role === 'professional' ? true : null,
        },
        suspension: null,
        deletion: null,
        professional:
          role === 'professional'
            ? {
                id: '00000000-0000-4000-8000-0000000e0003',
                slug: 'meera-shah',
                verification_status: 'verified',
              }
            : null,
        created_at: T,
      });
    if (role !== 'professional') return json(route, 404, { error: { code: 'NOT_FOUND' } });
    if (path === '/professionals/me/pipeline')
      return json(route, 200, {
        counts: {
          new: 0,
          contacted: 0,
          site_visit: 0,
          quote_sent: 0,
          negotiating: 0,
          won: 0,
          lost: 0,
          [stage]: 1,
        },
        leads: [lead()],
        reply_due: replied ? 0 : 1,
        review_requests_due: 0,
      });
    if (path === '/professionals/me/metrics')
      return json(route, 200, {
        median_first_reply_s: null,
        reply_sample: 1,
        reply_window_days: 90,
        reply_rate_percent: null,
        reply_rate_sample: 1,
        rate_window_days: 30,
        requests_received_30d: 1,
        jobs_won_90d: 0,
        min_sample: 10,
        note: 'These numbers help clients choose. You can change them by replying sooner.',
      });
    if (path === '/professionals/me/badges')
      return json(route, 200, {
        held: [BADGE],
        to_earn: [
          {
            code: 'responds_quickly',
            label: 'Replies within 4 hours',
            how: '3 of 10 replies, median 2 h (needs 4 h or less).',
          },
        ],
        removed: [
          {
            code: 'complete_profile',
            label: 'Complete profile',
            reason: 'Details did not match',
            held_until: '2027-01-09T05:00:00.000Z',
          },
        ],
      });
    if (path === '/professionals/me/completeness')
      return json(route, 200, {
        missing: [],
        visible: true,
        reason_if_hidden: null,
        rule: 'TEST rule',
      });
    if (path === `/professionals/me/conversations/${CONV}/stage`) {
      stage = (route.request().postDataJSON() as { stage: string }).stage;
      // The reply happens in the app or the thread; here the move stands in for it.
      replied = true;
      return json(route, 200, lead());
    }
    return json(route, 404, { error: { code: 'NOT_FOUND' } });
  });
  await page.context().addCookies([
    {
      name: '__Host-tatva_member',
      value: 'e2e-spine',
      domain: 'localhost',
      path: '/',
      secure: true,
      httpOnly: true,
      sameSite: 'Lax',
    },
  ]);
}

test('a request comes in, the stage moves, and thin numbers say so', async ({ page }) => {
  await signIn(page, 'professional');
  await page.goto('http://localhost:3000/pro');
  await page.getByRole('link', { name: 'Leads', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Leads' })).toBeVisible();
  await expect(page.getByText('1 reply due.')).toBeVisible();
  await expect(page.getByText('Verification: Verified')).toBeVisible();
  await expect(page.getByText('Next: reply to the client')).toBeVisible();
  await expect(page.getByText('Not enough requests yet').first()).toBeVisible();
  await expect(page.getByRole('link', { name: 'Conversation with Asha' })).toHaveAttribute(
    'href',
    `/messages/${CONV}`,
  );
  await page.getByLabel('Stage for Asha').selectOption('site_visit');
  await expect(page.getByRole('heading', { name: 'Site visit 1' })).toBeVisible();
  await expect(page.getByText('Next: send a quote')).toBeVisible();
  await expect(page.getByText('No replies due.')).toBeVisible();
  await expectNoSeriousAxe(page);
});

// HZ-11 FR-4: what is held, what each other badge takes, and what staff removed and why.
test('the professional reads how to earn each badge', async ({ page }) => {
  await signIn(page, 'professional');
  await page.goto('http://localhost:3000/pro');
  const badges = page.getByRole('region', { name: 'How to earn badges' });
  await expect(badges).toBeVisible();
  await expect(badges.getByRole('listitem')).toHaveCount(3);
  await expect(badges).toContainText('Verified by Tatva Held since 10 Dec 2026');
  await expect(badges).toContainText('3 of 10 replies, median 2 h (needs 4 h or less).');
  await expect(badges).toContainText('Removed by Tatva until 9 Jan 2027: Details did not match');
  // Badges are never sold: there is nothing to press here.
  await expect(badges.getByRole('button')).toHaveCount(0);
  await expect(badges.getByRole('link')).toHaveCount(0);
  await expectNoSeriousAxe(page);
});

test('a homeowner has no way in and sees no leads', async ({ page }) => {
  await signIn(page, 'homeowner');
  await page.goto('http://localhost:3000/pro');
  await expect(page.getByText('Leads are not available for this account.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Leads', exact: true })).toHaveCount(0);
});

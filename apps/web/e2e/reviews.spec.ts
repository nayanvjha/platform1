import { expect, test } from '@playwright/test';
import { signInStaff } from './session';

const ADMIN = 'http://admin.localhost:3000';
/** The review's id in stub-api.ts (`id(9501)`). */
const REVIEW = '00000000-0000-4000-8000-000000009501';

// HZ-05: review moderation in the console. The queue comes from the stub API (stub-api.ts, test
// words only); the decisions and every rule behind them are covered against the real API by
// apps/api/test/reviews.e2e.test.ts. No real review or person is involved.
test.describe('Review moderation (HZ-05, SCR-82)', () => {
  test('a disputed review shows its job, words and the dispute reason', async ({
    page,
    context,
  }) => {
    await signInStaff(context, 'ops');
    await page.goto(`${ADMIN}/reviews`);
    await expect(page.getByRole('heading', { level: 1, name: 'Reviews' })).toBeVisible();
    const table = page.getByRole('table', { name: 'Held and disputed reviews, oldest first' });
    const row = table.getByRole('row', { name: /Kitchen in Sector 56/ });
    await expect(row).toBeVisible();
    await expect(row.getByText('2 of 5: TEST review title')).toBeVisible();
    await expect(row.getByText('Disputed: Factually wrong')).toBeVisible();
    await expect(row.getByText('TEST dispute note')).toBeVisible();
  });

  test('Ops holds a review with a reason code and an action reason', async ({ page, context }) => {
    await signInStaff(context, 'ops');
    let sent: unknown = null;
    await page.route(`**/api/v1/admin/reviews/${REVIEW}/decision`, async (route) => {
      sent = route.request().postDataJSON();
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          id: REVIEW,
          professional_id: '00000000-0000-4000-8000-000000009502',
          project_id: '00000000-0000-4000-8000-000000009503',
          project_title: 'Kitchen in Sector 56',
          rating: 2,
          title: 'TEST review title',
          body: 'TEST review body written for the moderation check.',
          status: 'held',
          status_reason: 'Held by Tatva',
          created_at: '2026-12-01T05:00:00.000Z',
          edits: [],
          dispute: null,
        }),
      });
    });
    await page.goto(`${ADMIN}/reviews`);
    await page.getByRole('button', { name: /^Hold review/ }).click();
    const dialog = page.getByRole('dialog', { name: 'Hold this review?' });
    await expect(dialog).toBeVisible();
    // The confirm waits for an action reason.
    await expect(dialog.getByRole('button', { name: 'Hold review' })).toBeDisabled();
    await dialog
      .getByRole('textbox', { name: 'Reason (required)' })
      .fill('Case 1234, the dispute needs a closer look');
    await dialog.getByRole('button', { name: 'Hold review' }).click();
    await expect(page.getByText('Review held')).toBeVisible();
    expect(sent).toMatchObject({ decision: 'hold', reason_code: 'private_data' });
  });

  test('Support sees the queue with the decisions disabled', async ({ page, context }) => {
    await signInStaff(context, 'support');
    await page.goto(`${ADMIN}/reviews`);
    await expect(page.getByRole('row', { name: /Kitchen in Sector 56/ })).toBeVisible();
    for (const b of await page.getByRole('button', { name: /^(Publish|Hold|Remove) review/ }).all())
      await expect(b).toHaveAttribute('aria-disabled', 'true');
  });
});

// The homeowner's side of the review link (SCR-53). Its rules are in reviews.e2e.test.ts.
test.describe('Review link on the web (HZ-05)', () => {
  const LINK = 'http://localhost:3000/reviews/TEST-review-link-token-0001';
  const JOB = '00000000-0000-4000-8000-000000009511';

  test('the homeowner writes a review from the link', async ({ page }) => {
    let sent: unknown = null;
    await page.route('**/api/v1/review-requests/*', (r) =>
      r.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          project_id: JOB,
          project_title: 'TEST kitchen',
          professional_name: 'TEST Studio',
          already_reviewed: false,
        }),
      }),
    );
    await page.route(`**/api/v1/projects/${JOB}/review`, async (r) => {
      sent = r.request().postDataJSON();
      await r.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify({
          id: REVIEW,
          rating: 4,
          title: null,
          body: 'TEST neat work and a clean site.',
          answers: { on_time: true },
          author_label: 'A.',
          city: null,
          verified_job: true,
          created_at: '2026-12-20T05:00:00.000Z',
          edited_at: null,
          reply: null,
          status: 'published',
          can_edit: true,
          can_reply: false,
          can_dispute: false,
          dispute: null,
        }),
      });
    });
    await page.goto(LINK);
    await expect(
      page.getByRole('heading', { name: 'TEST kitchen, with TEST Studio' }),
    ).toBeVisible();
    const send = page.getByRole('button', { name: 'Send review' });
    await expect(send).toBeDisabled();
    await page.getByRole('radio', { name: /^4 of 5/ }).check();
    await page.getByLabel('What was it like?').fill('Too short');
    await expect(send).toBeDisabled();
    await page.getByLabel('What was it like?').fill('TEST neat work and a clean site.');
    await page.getByRole('checkbox').first().check();
    await send.click();
    await expect(page.getByText('Thank you. Your review is on their profile.')).toBeVisible();
    expect(sent).toMatchObject({ rating: 4, request_token: 'TEST-review-link-token-0001' });
  });

  test('someone else, and a used link, read why in plain words', async ({ page }) => {
    let answer = { status: 403, rule: 'not_job_homeowner', code: 'FORBIDDEN' };
    await page.route('**/api/v1/review-requests/*', (r) =>
      r.fulfill({
        status: answer.status,
        contentType: 'application/json',
        body: JSON.stringify({
          error: {
            code: answer.code,
            message: 'TEST',
            details: { rule: answer.rule },
            request_id: 'e2e',
          },
        }),
      }),
    );
    await page.goto(LINK);
    await expect(page.getByText('This link is for the homeowner of this job.')).toBeVisible();
    answer = { status: 409, rule: 'link_expired', code: 'INVALID_STATE' };
    await page.reload();
    await expect(page.getByText(/This link has been used or has expired/)).toBeVisible();
  });
});

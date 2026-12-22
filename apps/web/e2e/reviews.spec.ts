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

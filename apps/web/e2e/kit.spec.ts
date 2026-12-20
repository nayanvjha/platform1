import { expect, test } from '@playwright/test';
import { signInStaff } from './session';

const KIT = 'http://admin.localhost:3000/kit';

test.describe('web kit (P2)', () => {
  test.beforeEach(async ({ context }) => signInStaff(context));

  test('DataTable is a real table: caption, column headers, aria-sort and row links in the first cell', async ({
    page,
  }) => {
    await page.goto(KIT);
    const table = page.getByRole('table', { name: 'Verification queue (sample)' });
    await expect(table.getByRole('columnheader', { name: /Waiting/ })).toHaveAttribute(
      'aria-sort',
      'descending',
    );
    await expect(table.getByRole('columnheader', { name: 'Professional' })).not.toHaveAttribute(
      'aria-sort',
    );
    await expect(table.getByRole('link', { name: 'Sample studio one' })).toBeVisible();
    await expect(page.getByRole('table', { name: 'Loading' })).toHaveAttribute('aria-busy', 'true');
    await expect(
      page.getByRole('table', { name: 'Empty' }).getByText('Nothing waiting'),
    ).toBeVisible();
  });

  test('destructive Dialog focuses Cancel, closes on Escape and returns focus', async ({
    page,
  }) => {
    await page.goto(KIT);
    const trigger = page.getByRole('button', { name: 'Suspend account' }).first();
    await trigger.click();
    const dialog = page.getByRole('alertdialog', { name: 'Suspend this account?' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();
  });

  test('disabled and loading buttons announce their state', async ({ page }) => {
    await page.goto(KIT);
    await expect(page.getByRole('button', { name: 'Saving' })).toHaveAttribute('aria-busy', 'true');
    await expect(page.getByRole('button', { name: 'Verify professional' }).nth(1)).toHaveAttribute(
      'aria-disabled',
      'true',
    );
  });

  test('the page never scrolls sideways; wide tables scroll inside their own box', async ({
    page,
  }) => {
    await page.goto(KIT);
    const widths = await page.evaluate(() => ({
      doc: document.documentElement.scrollWidth,
      win: window.innerWidth,
    }));
    expect(widths.doc).toBeLessThanOrEqual(widths.win);
  });

  test('operations parts (P14): ledger region, history, notice and the access reason', async ({
    page,
  }) => {
    await page.goto(KIT);
    const region = page.getByRole('region', { name: 'Sample queue' });
    await expect(region.getByText('2 pending · oldest 31 h')).toBeVisible();
    await expect(region.getByText('1 past 24 hours')).toBeVisible();
    await expect(region.getByRole('table', { name: 'Sample ledger rows' })).toBeVisible();
    await expect(
      page.getByRole('region', { name: 'Sample history' }).getByText(/^Warn · spam/),
    ).toBeVisible();
    await expect(
      page.getByText('Opening this record was recorded with your reason: Support ticket.'),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Open sample record' }).click();
    const dialog = page.getByRole('dialog', { name: 'Why are you opening this record?' });
    await expect(dialog.getByLabel('Reason')).toHaveValue('');
    await expect(dialog.getByRole('button', { name: 'Open record' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Suspend sample account' }).click();
    const c2 = page.getByRole('alertdialog', { name: 'Suspend the sample account?' });
    await expect(c2.getByText('At least 10 characters. Recorded in the audit log.')).toBeVisible();
  });
});

// UX-03: the five shared states and the honest labels from @tatva/ui-web, on the console kit page.
test.describe('shared states kit (UX-03)', () => {
  test.beforeEach(async ({ context }) => signInStaff(context));

  test('loading, empty, error, offline and denied each render their catalogue words', async ({
    page,
  }) => {
    await page.goto(KIT);
    const kit = page.getByTestId('states-kit');
    const panel = kit.getByTestId('states-kit-panel');
    const pick = (name: string) => kit.getByRole('radio', { name }).click();

    // Loading: a busy region that says "Loading" to screen readers.
    await expect(panel.locator('[aria-busy="true"]')).toHaveText('Loading');

    await pick('Empty');
    await expect(panel.getByRole('heading', { name: 'Nothing here yet' })).toBeVisible();
    await expect(panel.getByRole('button', { name: 'Start a project' })).toBeVisible();

    // Error: plain words, work is safe, no code, focus on the heading, Retry keeps the content.
    await pick('Error');
    const title = panel.getByRole('heading', { name: 'Could not load this' });
    await expect(title).toBeFocused();
    await expect(panel.getByText('Your work is safe. Not charged.')).toBeVisible();
    await expect(panel.getByText(/Code:/)).toHaveCount(0);
    await panel.getByRole('button', { name: 'Retry' }).click();
    await expect(panel.getByRole('button', { name: 'Trying again' })).toHaveAttribute(
      'aria-busy',
      'true',
    );
    await expect(panel.getByText('Last good content stays here.')).toBeVisible();

    await pick('Offline');
    await expect(panel).toContainText(
      'You are offline. Showing what was saved on this device. Last synced 14:05.',
    );

    // Denied: never says whether the record exists; Back always, Request access where wired.
    await pick('Denied');
    await expect(
      panel.getByRole('heading', { name: 'You do not have access to this project' }),
    ).toBeVisible();
    await expect(panel.getByText('Ask the owner to invite you.')).toBeVisible();
    await expect(panel.getByRole('button', { name: 'Back' })).toBeVisible();
    await expect(panel.getByRole('button', { name: 'Request access' })).toBeVisible();
  });

  test('the live offline strip appears only while the browser is offline', async ({
    page,
    context,
  }) => {
    await page.goto(KIT);
    const kit = page.getByTestId('states-kit');
    const line = 'You are offline. Showing what was saved on this device. Last synced 14:05.';
    await expect(kit.getByText(line)).toHaveCount(0);
    await context.setOffline(true);
    await expect(kit.getByText(line)).toBeVisible();
    await context.setOffline(false);
    await expect(kit.getByText(line)).toHaveCount(0);
  });

  test('honest labels show icon and text, and Verified and Estimate say what they are not', async ({
    page,
  }) => {
    await page.goto(KIT);
    const labels = page.getByTestId('states-kit').getByRole('group', { name: 'Honest labels' });
    for (const text of [
      'Tatva AI concept, not measured',
      'Estimate, not a quote',
      'Measured',
      'Inferred, please check',
      'Verified',
    ]) {
      await expect(labels.getByText(text, { exact: true })).toBeVisible();
    }
    await expect(labels.locator('svg')).toHaveCount(5);
    await expect(labels.locator('[data-honesty-kind="verified"]')).toContainText(
      'It is not a guarantee of workmanship, quality or safety.',
    );
    await expect(labels.locator('[data-honesty-kind="estimate"]')).toContainText(
      'confirmed by your professional',
    );
  });
});

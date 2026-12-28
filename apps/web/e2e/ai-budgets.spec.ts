import { expect, test } from '@playwright/test';
import { signInStaff } from './session';

/** The budgets page fits a computer and a phone, over the stub's made-up figures. */
const ADMIN = 'http://admin.localhost:3000';

test('Ops see what is left of each Tatva AI budget; Support does not', async ({
  page,
  context,
}, info) => {
  await signInStaff(context, 'ops');
  await page.goto(`${ADMIN}/ai/budgets`);
  await expect(page.getByRole('heading', { name: 'Tatva AI budgets' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Claude, testers and demos' })).toContainText(
    'left',
  );
  await expect(page.getByRole('region', { name: 'Gemini, pictures' })).toContainText('Used up');
  const wide = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(wide).toBeLessThanOrEqual(0);
  await page.screenshot({ path: info.outputPath('budgets.png'), fullPage: true });
  await signInStaff(context, 'support');
  await page.goto(`${ADMIN}/ai/budgets`);
  await expect(page.getByText('This page is for Ops')).toBeVisible();
});

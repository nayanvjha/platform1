import { expect, test, type Page } from '@playwright/test';
import { stagingBase } from './ahs-staging-guard';
import { browserApi } from './real-api/helpers';

/**
 * HZ-01 (FR-9): professional registration on the web, walked on staging with a staging test
 * account (never a real professional). It runs only with
 *
 *   PRO_REG_E2E=on PRO_REG_E2E_BASE_URL=<the staging web address> PRO_REG_E2E_PHONE=<staging test number> \
 *   OTP_TEST_CODE=<staging test code> \
 *   pnpm --filter @tatva/web exec playwright test e2e/pro-registration.spec.ts --project=desktop
 *
 * and skips, saying why, when any of them is missing or when the web switch reads off on staging.
 * The base address goes through the same guard as the AHS staging walk (the staging edge host over
 * https only; production and tatvaenvironment.com are refused). The number and the code come from
 * the environment and are never printed. The journey: sign in, open registration at 360 px, finish
 * the six saving screens, reload on step 4 and see the saved values, end on a draft status.
 */
const ON = process.env.PRO_REG_E2E === 'on';
const PHONE = process.env.PRO_REG_E2E_PHONE ?? '';
const CODE = process.env.OTP_TEST_CODE ?? '';

test.skip(!ON, 'Set PRO_REG_E2E=on to walk professional registration on staging.');
test.skip(!ON || !PHONE || !CODE, 'PRO_REG_E2E_PHONE and OTP_TEST_CODE must be set in this shell.');

async function signIn(page: Page, base: string) {
  await page.goto(`${base}/healthz`);
  const step = (m: string, p: string, b?: unknown) =>
    browserApi<Record<string, unknown>>(page, m, p, b);
  expect((await step('POST', '/auth/otp/request', { phone: PHONE })).status).toBe(202);
  expect((await step('POST', '/auth/web/verify', { phone: PHONE, code: CODE })).status).toBe(200);
  // Registration is for a professional; the account keeps its homeowner role (FR-6).
  await step('PATCH', '/me/roles', { add: 'professional' });
  const me = (await step('GET', '/me')).body as { consent?: { required?: boolean } };
  if (me.consent?.required) {
    const notices = (await step('GET', '/legal/notices/current')).body as unknown as {
      data: { id: string; purposes: string[] }[];
    };
    const given = await step('POST', '/me/consents', {
      action: 'given',
      consents: notices.data.map((n) => ({ notice_id: n.id, purposes: n.purposes })),
    });
    expect(given.status, 'consent').toBe(201);
  }
}

test('professional registration, six screens, resumes on reload', async ({ page }) => {
  const base = stagingBase(process.env.PRO_REG_E2E_BASE_URL);
  await page.setViewportSize({ width: 360, height: 740 });
  await signIn(page, base);

  const reg = await browserApi(page, 'GET', '/professionals/me/registration');
  test.skip(
    reg.status === 404 && !JSON.stringify(reg.body).includes('not_started'),
    'Registration v2 reads off on staging.',
  );
  const res = await page.goto(`${base}/professionals/register`);
  test.skip(res?.status() === 404, 'The web registration switch reads off on staging.');

  // A fresh number has no professional side yet: the page offers to add it (PR 272), then step 1.
  const addRole = page.getByRole('button', { name: 'Add professional to my account' });
  await expect(page.getByText('Step 1 of 6').or(addRole)).toBeVisible({ timeout: 15000 });
  if (await addRole.isVisible()) {
    await addRole.click();
    // An account with no name yet is asked for one first (the server needs it to add a role).
    const nameField = page.getByLabel('Your name');
    await expect(page.getByText('Step 1 of 6').or(nameField)).toBeVisible({ timeout: 15000 });
    if (await nameField.isVisible()) {
      await nameField.fill('TEST Pro');
      await addRole.click();
    }
  }

  const heading = page.getByTestId('step-heading');
  const save = page.getByRole('button', { name: 'Save and continue' });
  const noSideScroll = async () =>
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);

  // 1 Trade
  await expect(page.getByText('Step 1 of 6')).toBeVisible();
  await page.getByRole('radio').first().check();
  await noSideScroll();
  await save.click();
  // 2 Areas
  await expect(page.getByText('Step 2 of 6')).toBeVisible();
  await expect(heading).toBeFocused();
  await page.getByRole('checkbox').first().check();
  await save.click();
  // 3 Reach: a wrong pincode is refused at the field, a right one is kept
  await expect(page.getByText('Step 3 of 6')).toBeVisible();
  const pin = page.getByLabel('Add a pincode');
  await pin.fill('12345');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.getByText('Enter a six-digit pincode.')).toBeVisible();
  await pin.fill('122001');
  await pin.press('Enter');
  await expect(page.getByRole('button', { name: 'Remove pincode 122001' })).toBeVisible();
  await save.click();
  // 4 Work: with the keyboard alone
  await expect(page.getByText('Step 4 of 6')).toBeVisible();
  const band = page.getByRole('checkbox', { name: 'Up to 5 lakh rupees' });
  await band.focus();
  await page.keyboard.press('Space');
  const english = page.getByRole('checkbox', { name: 'English' });
  await english.focus();
  await page.keyboard.press('Space');
  await expect(band).toBeChecked();
  await save.focus();
  await page.keyboard.press('Enter');
  // 5 Styles: reload on step 4 first and see the saved values
  await expect(page.getByText('Step 5 of 6')).toBeVisible();
  await page.goto(`${base}/professionals/register?step=4`);
  await expect(page.getByText('Step 4 of 6')).toBeVisible();
  await expect(page.getByRole('checkbox', { name: 'Up to 5 lakh rupees' })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'English' })).toBeChecked();
  await save.click();
  await expect(page.getByText('Step 5 of 6')).toBeVisible();
  await save.click();
  // 6 The listing rule and the draft status
  await expect(page.getByText('Step 6 of 6')).toBeVisible();
  await expect(
    page.getByText('Tatva lists only verified professionals with a complete profile.'),
  ).toBeVisible();
  await expect(page.getByTestId('draft-status')).toContainText('draft');
  await noSideScroll();
});

import { expect, test } from '@playwright/test';
import { APP_PAGES_AGENT } from '@tatva/contracts';
import { keepSwitches, query } from './db';
import { bearerMember, PHONES, routeToRealApi, WEB } from './helpers';

/**
 * A firm's pages as the phone app shows them: a browser with no sign-in of its own gets the page
 * from the app's session, without the site's header or menu, and can write from it. SHOTS_DIR keeps
 * the screens.
 */
const PHONE = { width: 390, height: 780 };
keepSwitches();

test('a firm’s pages open inside the phone app, signed in by the app', async ({
  browser,
  request,
}, info) => {
  test.skip(info.project.name !== 'real-api', 'the phone width is set here');
  await query(
    `UPDATE settings SET value = '{"enabled":true}'::jsonb
      WHERE key IN ('features.web_member_signin', 'features.lab_firms')`,
  );
  const m = await bearerMember(request, PHONES.accessibilityOther, 'Meera Owner', 'homeowner');
  const { url } = await m.ok<{ url: string }>(200, 'POST', '/auth/app-page', { page: '/firm' });
  expect(new URL(url).origin).toBe(WEB);

  const plain = await browser.newContext({ viewport: PHONE });
  const outside = await plain.newPage();
  const context = await browser.newContext({
    viewport: PHONE,
    userAgent: `Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/143.0 Mobile Safari/537.36 ${APP_PAGES_AGENT}`,
    deviceScaleFactor: process.env.SHOTS_DIR ? 2 : 1,
  });
  const page = await context.newPage();
  await routeToRealApi(page);
  // As the app does: its session goes with this one request, and the answer leads to the page.
  await page.route(`${WEB}/api/v1/auth/app-page?**`, async (route) => {
    const to = new URL(route.request().url());
    const res = await route.fetch({
      url: `${process.env.REAL_API_URL ?? 'http://127.0.0.1:4000'}${to.pathname}${to.search}`,
      headers: { ...route.request().headers(), authorization: `Bearer ${m.token}` },
      maxRedirects: 0,
    });
    expect(res.status()).toBe(303);
    await route.fulfill({ response: res });
  });
  const shot = async (name: string) => {
    if (process.env.SHOTS_DIR)
      await page.screenshot({ path: `${process.env.SHOTS_DIR}/${name}.png`, fullPage: true });
  };

  await page.goto(url, { waitUntil: 'load' });
  await expect(page).toHaveURL(`${WEB}/firm`);
  await expect(page.getByTestId('app-frame')).toBeVisible();
  await expect(page.getByRole('banner')).toHaveCount(0);
  await expect(page.getByRole('contentinfo')).toHaveCount(0);
  await shot('01-firm');
  await page.getByLabel('Business name').fill('Neem Interiors');
  await page.getByRole('button', { name: 'Start your firm' }).click();
  await expect(page).toHaveURL(/\/firm\/[0-9a-f-]{36}$/);
  await expect(page.getByTestId('app-frame')).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Main' })).toHaveCount(0);
  const wide = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(wide).toBeLessThanOrEqual(0);
  await shot('02-firm-page');

  // Any other browser has the site's own frame, and is asked to sign in.
  await outside.goto(`${WEB}/firm`, { waitUntil: 'load' });
  await expect(outside.getByTestId('app-frame')).toHaveCount(0);
  await expect(outside).toHaveURL(/\/sign-in/);
  await plain.close();
  await context.close();
});

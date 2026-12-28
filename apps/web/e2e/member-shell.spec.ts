import { mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { expect, type BrowserContext, type Locator, type Page, test } from '@playwright/test';
import { BASE, memberJson, signIn, stubApi, THREAD, uid } from './member-fixtures';

/**
 * UX-08: the signed-in website with stubbed data (TEST FIXTURES only). MEMBER_E2E=on runs the
 * member pages with `web_member_shell` on in the stub; MEMBER_E2E=off runs the check that with the
 * switch off there is no member area and the public header is unchanged.
 */
const mode = process.env.MEMBER_E2E;
const SHOTS = process.env.UX08_SHOTS;
const AXE = createRequire(join(process.cwd(), 'package.json')).resolve('axe-core/axe.min.js');
const WIDTHS = [1440, 820, 390] as const;

async function noSerious(page: Page, label: string) {
  // Evaluated over the protocol: a script tag is subject to the page's CSP.
  await page.evaluate(readFileSync(AXE, 'utf8'));
  const bad = await page.evaluate(async () => {
    const w = window as unknown as {
      axe: {
        run: (
          c: Element,
          o: object,
        ) => Promise<{
          violations: { id: string; impact: string; nodes: { target: string[] }[] }[];
        }>;
      };
    };
    const r = await w.axe.run(document.body, { resultTypes: ['violations'] });
    return r.violations
      .filter((v) => v.impact === 'serious' || v.impact === 'critical')
      .map((v) => `${v.id} at ${v.nodes.map((n) => n.target.join(' ')).join('; ')}`);
  });
  expect(bad, label).toEqual([]);
}

test.describe('UX-08 member pages', () => {
  test.skip(mode !== 'on', 'MEMBER_E2E=on only');

  const PAGES = [
    { name: 'home', path: '/home', ready: 'Waiting on you' },
    { name: 'inbox', path: `/inbox?c=${THREAD}`, ready: 'Attachments and voice notes' },
    { name: 'updates', path: '/inbox?segment=updates', ready: 'Studio Aangan replied' },
    { name: 'saved', path: '/library', ready: 'Warm kitchens' },
    { name: 'account', path: '/account', ready: 'Chrome on Mac' },
  ];

  for (const width of WIDTHS) {
    test(`pages at ${width}: axe, no sideways scrolling`, async ({ page, context }) => {
      await signIn(context);
      await stubApi(page);
      await page.setViewportSize({ width, height: 900 });
      for (const p of PAGES) {
        await page.goto(`${BASE}${p.path}`);
        await expect(page.getByText(p.ready).first()).toBeVisible();
        await noSerious(page, `${p.name} at ${width}`);
        const over = await page.evaluate(
          () => document.documentElement.scrollWidth - window.innerWidth,
        );
        expect(over, `${p.name} at ${width}`).toBeLessThanOrEqual(0);
      }
    });
  }

  test('a Google member reads what happens, proves it is them, and deletes the account', async ({
    page,
    context,
  }) => {
    await signIn(context);
    await stubApi(page);
    let asked: unknown = null;
    await page.route(`${BASE}/api/v1/me`, (route) =>
      route.fulfill({ json: { ...memberJson('homeowner'), phone_last2: null } }),
    );
    await page.route(`${BASE}/api/v1/me/deletion-preview`, (route) =>
      route.fulfill({
        json: {
          grace_days: 14,
          execute_after_if_requested_now: '2027-01-11T06:00:00.000Z',
          open_conversations: 2,
          upcoming_consultations: 0,
          requested_consultations: 0,
          is_professional: false,
          published_projects: 0,
          has_verified_email: false,
        },
      }),
    );
    await page.route(`${BASE}/api/v1/me/deletion-request`, (route) => {
      asked = route.request().postDataJSON();
      return route.fulfill({
        status: 201,
        json: {
          request_id: uid(950),
          status: 'pending',
          requested_at: '2026-12-28T06:00:00.000Z',
          execute_after: '2027-01-11T06:00:00.000Z',
        },
      });
    });
    // Google and the server's callback: straight back to the page that asked, on the new session.
    await page.route(`${BASE}/api/v1/auth/google/start**`, (route) =>
      route.fulfill({
        status: 302,
        headers: { location: new URL(route.request().url()).searchParams.get('next')! },
      }),
    );
    const shot = async (name: string) => {
      if (SHOTS) await page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: true });
    };
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`${BASE}/account/delete`);
      await expect(page.getByText('First confirm with Google')).toBeVisible();
      await expect(page).toHaveTitle('Delete account | Tatva');
      await noSerious(page, `delete at ${width}`);
      await shot(`delete-1-${width}`);
      await page.getByTestId('google-sign-in').click();
      await page.getByLabel('I understand what happens').check();
      await noSerious(page, `delete, proven, at ${width}`);
      await shot(`delete-2-${width}`);
      const over = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(over, `delete at ${width}`).toBeLessThanOrEqual(0);
    }
    expect(asked).toBeNull();
    await page.getByRole('button', { name: 'Delete my account' }).click();
    await page
      .getByRole('alertdialog')
      .getByRole('button', { name: 'Delete', exact: true })
      .click();
    await expect(page.getByText('It will be deleted on 11 January 2027.')).toBeVisible();
    expect(asked).toEqual({ confirmed_with: 'google' });
    await shot('delete-3-390');
  });

  /** Evidence pictures, only when UX08_SHOTS names a folder. */
  const PICTURES = [
    { name: 'home', path: '/home', ready: 'Waiting on you' },
    { name: 'inbox-list', path: '/inbox', ready: 'Rohit Bansal Interiors' },
    { name: 'inbox-thread', path: `/inbox?c=${THREAD}`, ready: 'Attachments and voice notes' },
    { name: 'updates', path: '/inbox?segment=updates', ready: 'Studio Aangan replied' },
    { name: 'saved', path: '/library', ready: 'Warm kitchens' },
    { name: 'account', path: '/account', ready: 'Chrome on Mac' },
  ];
  const shot = async (page: Page, name: string, fullPage = false) => {
    mkdirSync(SHOTS!, { recursive: true });
    // The dev server's own overlay button; a production build has none.
    await page.evaluate(() => document.querySelector('nextjs-portal')?.remove());
    await page.evaluate(() => [...document.images].forEach((i) => (i.loading = 'eager')));
    await page.waitForFunction(() => [...document.images].every((i) => i.complete));
    await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage, animations: 'disabled' });
  };
  const sideways = (page: Page) =>
    page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

  for (const width of WIDTHS) {
    test(`pictures at ${width}`, async ({ page, context }) => {
      test.skip(!SHOTS, 'UX08_SHOTS only');
      await signIn(context);
      await stubApi(page);
      await page.setViewportSize({ width, height: 900 });
      for (const p of PICTURES) {
        await page.goto(`${BASE}${p.path}`);
        await expect(page.getByText(p.ready).first()).toBeVisible();
        const long = ['home', 'saved', 'account'].includes(p.name);
        await shot(page, `${p.name}-${width}`, long && width > 390);
        // At phone width the sticky bar sits mid-picture in a full one, so both are kept.
        if (long && width === 390) await shot(page, `${p.name}-${width}-full`, true);
      }
      await page.goto(`${BASE}/home`);
      await expect(page.getByText('Waiting on you')).toBeVisible();
      const places = page.getByTestId(width < 768 ? 'member-bar' : 'member-rail');
      await places.getByRole('button', { name: 'Create' }).click();
      await expect(page.getByRole('menu')).toBeVisible();
      await shot(page, `create-menu-${width}`);
      await page.keyboard.press('Escape');
      await page.getByRole('button', { name: 'Account menu' }).click();
      await expect(page.getByRole('menu')).toBeVisible();
      await shot(page, `account-menu-${width}`);
    });

    test(`professional Home pictures at ${width}`, async ({ page, context }) => {
      test.skip(!SHOTS, 'UX08_SHOTS only');
      await signIn(context, 'professional');
      await stubApi(page, { pro: true });
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`${BASE}/home`);
      await expect(page.getByText('Waiting on you')).toBeVisible();
      await shot(page, `home-pro-${width}`, width > 390);
      if (width === 390) await shot(page, `home-pro-${width}-full`, true);
    });

    test(`Home and Inbox at ${width}: text at 200%, reduced motion`, async ({ page, context }) => {
      await signIn(context);
      await stubApi(page);
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.setViewportSize({ width, height: 900 });
      for (const p of PICTURES.filter((x) => /home|inbox/.test(x.name))) {
        await page.goto(`${BASE}${p.path}`);
        await expect(page.getByText(p.ready).first()).toBeVisible();
        if (SHOTS) await shot(page, `${p.name}-${width}-reduced-motion`);
        // Text only, as a reader's larger text setting does: every drawn size doubled.
        await page.evaluate(() => {
          const all = [...document.querySelectorAll<HTMLElement>('body *')];
          const sizes = all.map((e) => parseFloat(getComputedStyle(e).fontSize));
          all.forEach((e, i) => {
            e.style.fontSize = `${sizes[i]! * 2}px`;
            e.style.lineHeight = '1.4';
          });
        });
        expect.soft(await sideways(page), `${p.name} at ${width}, 200%`).toBeLessThanOrEqual(0);
        // The unread count sits beside the bell, never over it.
        const covered = await page.evaluate(() => {
          const bell = document.querySelector('[data-testid="member-bell"]');
          const icon = bell?.querySelector('svg')?.getBoundingClientRect();
          const count = bell?.querySelector('span[aria-hidden="true"]:not(:has(svg))');
          const b = count?.getBoundingClientRect();
          if (!icon?.width || !b?.width) return 'no bell or count';
          return b.left < icon.right - 1 && b.right > icon.left + 1 && b.top < icon.bottom - 1
            ? `over by ${Math.round(icon.right - b.left)}px`
            : '';
        });
        expect.soft(covered, `${p.name} at ${width}, bell at 200%`).toBe('');
        // Bottom-bar places keep their words whole and clear of each other.
        const squeezed = await page.evaluate(() =>
          [...document.querySelectorAll<HTMLElement>('[data-testid="member-bar"] li > *')]
            .filter((e) => e.offsetParent && e.scrollWidth > e.clientWidth)
            .map((e) => e.textContent),
        );
        expect.soft(squeezed, `${p.name} at ${width}, bar at 200%`).toEqual([]);
        if (SHOTS) await shot(page, `${p.name}-${width}-text-200`);
      }
    });
  }

  /**
   * UX-08 AC-5 and AC-6: signed out, by keyboard only. The code and the member are stubbed; the
   * redirect to sign-in and the way back are the website's own.
   */
  async function signedOut(page: Page, context: BrowserContext) {
    const stub = await stubApi(page);
    await page.route('**/api/v1/auth/**', async (route) => {
      const path = new URL(route.request().url()).pathname.replace('/api/v1', '');
      if (path === '/auth/otp/request')
        return route.fulfill({ status: 202, json: { resend_after_s: 30, expires_in_s: 300 } });
      if (path === '/auth/web/verify') {
        await signIn(context);
        return route.fulfill({
          json: {
            user: memberJson('homeowner'),
            is_new: false,
            next: 'home',
            session: { expires_at: '2027-01-22T09:30:00.000Z' },
          },
        });
      }
      if (path === '/auth/web/logout') {
        await context.clearCookies();
        return route.fulfill({ status: 204 });
      }
      return route.fallback();
    });
    // Any mouse or touch press on any page of this context is counted.
    await context.addInitScript(() => {
      for (const type of ['pointerdown', 'mousedown', 'touchstart'])
        addEventListener(
          type,
          () => sessionStorage.setItem('pointer', `${Number(sessionStorage.pointer ?? 0) + 1}`),
          true,
        );
    });
    return stub;
  }

  /** Presses Tab until `target` has the focus; fails when the keyboard cannot reach it. */
  async function tabTo(page: Page, target: Locator) {
    await expect(target).toBeVisible();
    for (let i = 0; i < 80; i += 1) {
      if (await target.evaluate((el) => el === document.activeElement)) return;
      await page.keyboard.press('Tab');
    }
    await expect(target, 'not reachable with Tab').toBeFocused();
  }

  async function signInByKeyboard(page: Page) {
    const phone = page.getByLabel('Mobile number');
    await tabTo(page, phone);
    await page.keyboard.type('9876543210');
    await page.keyboard.press('Enter');
    const code = page.getByLabel('6 digit code');
    await tabTo(page, code);
    await page.keyboard.type('123456');
    await page.keyboard.press('Enter');
  }

  for (let trial = 1; trial <= 5; trial += 1)
    test(`signed out at /inbox: sign-in, then back to /inbox (trial ${trial} of 5)`, async ({
      page,
      context,
    }) => {
      await signedOut(page, context);
      await page.goto(`${BASE}/inbox`);
      await expect(page).toHaveURL(`${BASE}/sign-in?next=%2Finbox`);
      await signInByKeyboard(page);
      await expect(page).toHaveURL(`${BASE}/inbox`);
      await expect(page.getByText('Rohit Bansal Interiors')).toBeVisible();
    });

  test('keyboard only: sign in, reply, Create and sign out', async ({ page, context }) => {
    const { sent } = await signedOut(page, context);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${BASE}/inbox?c=${THREAD}`);
    await signInByKeyboard(page);
    await expect(page.getByText('Attachments and voice notes')).toBeVisible();

    await tabTo(page, page.getByLabel('Your reply'));
    await page.keyboard.type('Saturday at ten works for us.');
    await page.keyboard.press('Enter');
    await expect.poll(() => sent.map((m) => m.body)).toEqual(['Saturday at ten works for us.']);

    const inbox = page.url();
    const create = page.getByTestId('member-rail').getByRole('button', { name: 'Create' });
    await page.keyboard.press('Shift+Tab');
    for (let i = 0; i < 80; i += 1) {
      if (await create.evaluate((el) => el === document.activeElement)) break;
      await page.keyboard.press('Shift+Tab');
    }
    await expect(create).toBeFocused();
    await page.keyboard.press('Enter');
    const first = page.getByRole('menuitem').first();
    await expect(first).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page).not.toHaveURL(inbox);
    expect(await page.evaluate(() => sessionStorage.getItem('pointer'))).toBeNull();

    await page.goto(`${BASE}/home`);
    await tabTo(page, page.getByRole('button', { name: 'Account menu' }));
    await page.keyboard.press('Enter');
    const out = page.getByRole('menuitem', { name: 'Sign out' });
    await expect(page.getByRole('menuitem').first()).toBeFocused();
    for (let i = 0; i < 6 && !(await out.evaluate((el) => el === document.activeElement)); i += 1)
      await page.keyboard.press('ArrowDown');
    await expect(out).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(`${BASE}/`);
    expect((await context.cookies()).map((c) => c.name)).not.toContain('__Host-tatva_member');
    expect(await page.evaluate(() => sessionStorage.getItem('pointer'))).toBeNull();
  });

  const labels = async (page: Page, testId: string) =>
    (await page.getByTestId(testId).locator('li').allInnerTexts()).map((t) => t.trim());

  test('rail order for a homeowner, the same in the bottom bar', async ({ page, context }) => {
    await signIn(context);
    await stubApi(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${BASE}/home`);
    const order = ['Home', 'Ideas', 'Create', 'Projects', 'Community'];
    expect(await labels(page, 'member-rail')).toEqual(order);
    await expect(
      page.getByRole('link', { name: 'Redesign my room with Tatva AI' }),
    ).toHaveAttribute('href', '/studio/ai/workspace');
    await expect(page.getByTestId('member-bell')).toHaveAccessibleName('Inbox, 3 unread');
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByTestId('member-rail')).toBeHidden();
    expect(await labels(page, 'member-bar')).toEqual(order);
  });

  test('rail order for a professional, with today on Home', async ({ page, context }) => {
    await signIn(context, 'professional');
    await stubApi(page, { pro: true });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${BASE}/home`);
    // Moodboards and plans, all a professional can create on the web, are off in this server.
    expect(await labels(page, 'member-rail')).toEqual(['Home', 'Leads', 'Portfolio', 'Community']);
    for (const h of ['Waiting for your reply', 'Your profile', 'Next milestones'])
      await expect(page.getByRole('heading', { name: h })).toBeVisible();
    await noSerious(page, 'professional home');

    await page.getByTestId('member-rail').getByRole('link', { name: 'Portfolio' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Portfolio' })).toBeVisible();
    await expect(page.getByTestId('portfolio-projects').locator('li')).toHaveCount(3);
    await expect(page.getByRole('link', { name: /A calm living room/ })).toBeVisible();
    await expect(page.getByRole('link', { name: /Kitchen/ })).toHaveCount(0);
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 900 });
      const over = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(over).toBe(0);
      // A status tag stays inside its card.
      const spills = await page
        .getByTestId('portfolio-projects')
        .locator('li')
        .evaluateAll((cards) =>
          cards.some((li) => {
            const edge = li.getBoundingClientRect().right + 1;
            return [...li.querySelectorAll('span')].some((el) =>
              el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).display !== 'inline'
                ? true
                : el.getBoundingClientRect().right > edge,
            );
          }),
        );
      expect(spills).toBe(false);
      if (SHOTS) await page.screenshot({ path: join(SHOTS, `portfolio-${width}.png`) });
    }
    await noSerious(page, 'professional portfolio');
  });

  test('keyboard: skip link, rail, Create menu and Escape', async ({ page, context }) => {
    await signIn(context);
    await stubApi(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${BASE}/home`);
    await page.keyboard.press('Tab');
    await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused();
    const rail = page.getByTestId('member-rail');
    const create = rail.getByRole('button', { name: 'Create' });
    for (let i = 0; i < 12 && !(await create.evaluate((e) => e === document.activeElement)); i++)
      await page.keyboard.press('Tab');
    await expect(create).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('menuitem').first()).toBeFocused();
    expect((await page.getByRole('menuitem').allInnerTexts()).map((t) => t.trim())).toEqual(
      expect.arrayContaining(['Find inspiration', 'Find an architect or interior designer']),
    );
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toHaveCount(0);
    await expect(create).toBeFocused();
    const account = page.getByRole('button', { name: 'Account menu' });
    await account.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('menuitem', { name: 'Sign out' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(account).toBeFocused();
  });

  test('at 390 the Create menu opens inside the window', async ({ page, context }) => {
    await signIn(context);
    await stubApi(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${BASE}/home`);
    await page.getByTestId('member-bar').getByRole('button', { name: 'Create' }).click();
    const box = (await page.getByRole('menu').boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(390);
    expect(box.y + box.height).toBeLessThanOrEqual(844);
  });

  test('reply: a failure keeps the words and the id, then Enter sends', async ({
    page,
    context,
  }) => {
    await signIn(context);
    const api = await stubApi(page, { failSends: 1 });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${BASE}/inbox`);
    await page.getByRole('button', { name: /Studio Aangan/ }).click();
    const box = page.getByLabel('Your reply');
    await box.fill('Saturday works.');
    await box.press('Shift+Enter');
    await box.pressSequentially('After ten.');
    await box.press('Enter');
    await expect(page.getByRole('alert').filter({ hasText: 'Not sent' })).toBeVisible();
    await expect(box).toHaveValue('Saturday works.\nAfter ten.');
    await expect(page).toHaveTitle('Inbox | Tatva');
    await page.reload();
    await expect(box).toHaveValue('Saturday works.\nAfter ten.');
    await box.press('Enter');
    await expect(box).toHaveValue('');
    await expect(page.getByRole('listitem').filter({ hasText: 'After ten.' })).toContainText(
      'Sent',
    );
    expect(api.sent).toHaveLength(2);
    expect(api.sent[1]!.client_msg_id).toBe(api.sent[0]!.client_msg_id);
    await page.getByRole('button', { name: 'Back to messages' }).click();
    await expect(page.getByRole('list', { name: 'Conversations' })).toBeVisible();
  });

  test('a thread the member is not in shows the denied panel', async ({ page, context }) => {
    await signIn(context);
    await stubApi(page);
    await page.goto(`${BASE}/inbox?c=${uid(999)}`);
    await expect(
      page.getByRole('heading', { name: 'You cannot open this conversation' }),
    ).toBeVisible();
  });

  test('old /notifications lands on Updates; signed out goes to sign-in and keeps the page', async ({
    page,
    context,
  }) => {
    await page.goto(`${BASE}/inbox?segment=updates`);
    await expect(page).toHaveURL(
      `${BASE}/sign-in?next=${encodeURIComponent('/inbox?segment=updates')}`,
    );
    await signIn(context);
    await stubApi(page);
    await page.goto(`${BASE}/notifications`);
    await expect(page).toHaveURL(`${BASE}/inbox?segment=updates`);
  });
});

test.describe('UX-08 with the member shell off', () => {
  test.skip(mode !== 'off', 'MEMBER_E2E=off only');

  test('member pages are not found and the public header has no member frame', async ({
    page,
    context,
  }) => {
    await signIn(context);
    // Asked without following redirects: a switched-off page must not even redirect.
    for (const path of ['/inbox', '/home', '/library', '/account', '/notifications']) {
      const res = await page.request.get(`${BASE}${path}`, { maxRedirects: 0 });
      expect(res.status(), path).toBe(404);
    }
    await page.goto(`${BASE}/`);
    await expect(page.getByTestId('member-shell')).toHaveCount(0);
    await expect(page.getByTestId('member-bell')).toHaveCount(0);
  });
});

import { mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { expect, type BrowserContext, type Locator, type Page, test } from '@playwright/test';

/**
 * UX-08: the signed-in website with stubbed data (TEST FIXTURES only). MEMBER_E2E=on runs the
 * member pages with `web_member_shell` on in the stub; MEMBER_E2E=off runs the check that with the
 * switch off there is no member area and the public header is unchanged.
 */
const mode = process.env.MEMBER_E2E;
const BASE = process.env.MEMBER_BASE ?? 'http://localhost:3000';
const SHOTS = process.env.UX08_SHOTS;
const AXE = createRequire(join(process.cwd(), 'package.json')).resolve('axe-core/axe.min.js');
const WIDTHS = [1440, 820, 390] as const;

const uid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const NOW = '2026-12-22T09:30:00.000Z';
const THREAD = uid(100);
const PROJECT = uid(200);

const summary = (n: number, name: string, unread: number) => ({
  id: uid(100 + n),
  status: 'active',
  origin: 'enquiry',
  counterpart: {
    kind: 'professional',
    professional_id: uid(300 + n),
    slug: `pro-${n}`,
    display_name: name,
    cover: null,
    is_former_member: false,
    available: true,
  },
  category: null,
  locality: null,
  last_message: {
    snippet: 'We can visit on Saturday morning to measure the kitchen.',
    kind: 'text',
    sender_is_me: false,
    created_at: NOW,
  },
  last_message_at: NOW,
  unread_count: unread,
  can_send: true,
  read_only_reason: null,
  has_open_consultation: false,
  created_at: NOW,
  enquiry_at: NOW,
});

const detail = {
  ...summary(0, 'Studio Aangan', 1),
  project_name: 'Our flat in Whitefield',
  declined: null,
  reenquiry_after: null,
  can_decline: false,
  counterpart_last_read_at: null,
  consultations: [],
};

const message = (n: number, sender: 'me' | 'counterpart', body: string) => ({
  id: uid(400 + n),
  kind: 'text',
  sender,
  body,
  call_link: null,
  system_event: null,
  attachments: [],
  hidden: false,
  hidden_state: null,
  reported_by_me: false,
  client_msg_id: null as string | null,
  created_at: `2026-12-22T09:${String(30 + n).padStart(2, '0')}:00.000Z`,
});

const home = (face: 'homeowner' | 'professional') => ({
  face,
  order: ['waiting', 'continue', 'projects'],
  continue: {
    status: 'ok',
    items: [
      {
        kind: 'canvas',
        id: uid(500),
        title: 'Living room canvas',
        updated_at: NOW,
        home_project: null,
        image: null,
      },
    ],
  },
  projects: {
    status: 'ok',
    total: 2,
    items: [
      {
        id: PROJECT,
        name: 'Our flat in Whitefield',
        role: 'owner',
        has_cover: true,
        asset_count: 4,
        last_activity_at: NOW,
        waiting_count: 1,
      },
      {
        id: uid(201),
        name: 'Parents’ house',
        role: 'owner',
        has_cover: false,
        asset_count: 1,
        last_activity_at: NOW,
        waiting_count: 0,
      },
    ],
  },
  waiting: {
    status: 'ok',
    total: 1,
    items: [
      {
        kind: 'review_estimate',
        id: uid(600),
        subject_id: uid(600),
        count: 1,
        actor_first_name: null,
        job_title: 'Kitchen and living room',
        home_project: { id: PROJECT, name: 'Our flat in Whitefield' },
        amount_paise: 4500000,
        created_at: NOW,
      },
    ],
  },
  jobs:
    face === 'professional'
      ? {
          status: 'ok',
          total: 1,
          items: [
            {
              id: uid(700),
              title: 'Kitchen for the Rao family',
              status: 'active',
              client_first_name: 'Asha',
              next: { title: 'Shutters fitted', due_date: '2026-12-22' },
              updated_at: NOW,
            },
          ],
        }
      : { status: 'off' },
  saved: { status: 'off' },
});

/** Answers every browser read and write of the member pages; returns what was posted. */
async function stubApi(page: Page, opts: { pro?: boolean; failSends?: number } = {}) {
  const sent: { body: string; client_msg_id: string }[] = [];
  let failSends = opts.failSends ?? 0;
  const messages = [
    message(0, 'me', 'Hello, we have a 3 BHK and want the kitchen redone.'),
    message(1, 'counterpart', 'We can visit on Saturday morning to measure the kitchen.'),
  ];
  await page.route('**/api/v1/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname.replace('/api/v1', '');
    const ok = (body: unknown, status = 200) => route.fulfill({ status, json: body });
    // A project's cover: one of the app's own sample photos.
    if (path.endsWith('/cover/image'))
      return route.fulfill({ path: join(process.cwd(), '../mobile/assets/home/canvas.jpg') });
    if (path === '/me/inbox-summary') return ok({ unread_messages: 1, unread_updates: 2 });
    if (path === '/me/home') return ok(home(opts.pro ? 'professional' : 'homeowner'));
    if (path === '/professionals/me/completeness')
      return ok({
        missing: [
          {
            code: 'cover',
            label: 'Add a cover photo',
            reason: 'Listings need one.',
            jump_to: '/x',
          },
        ],
        visible: false,
        reason_if_hidden: 'Your profile is not listed yet.',
        rule: 'x',
      });
    if (path === '/professionals/me/portfolio-projects') {
      const project = (n: number, title: string, over: Record<string, unknown> = {}) => ({
        id: uid(700 + n),
        title,
        status: 'published',
        moderation_hidden: false,
        public: true,
        public_reason: null,
        cover_image_url: n < 3 ? '/api/v1/test/cover/image' : null,
        room_type: 'living',
        locality: { id: uid(790), name: 'Sector 56' },
        year: 2026,
        image_count: 4,
        ready_image_count: 4,
        held_image_count: 0,
        checking_image_count: 0,
        ai_edited: false,
        rights_confirmed: true,
        sort_order: n,
        first_published_at: null,
        published_at: null,
        created_at: NOW,
        updated_at: NOW,
        ...over,
      });
      return ok({
        data: [
          project(1, 'A calm living room'),
          project(2, 'Family room with a long window seat', { public: false }),
          project(3, 'Kitchen', { status: 'draft', public: false, checking_image_count: 2 }),
        ],
      });
    }
    if (path === '/conversations')
      return ok({
        data: [summary(0, 'Studio Aangan', 1), summary(1, 'Rohit Bansal Interiors', 0)],
        next_cursor: null,
        meta: { unread_conversations: 1, new_total: null },
      });
    if (path === `/conversations/${THREAD}`) return ok(detail);
    if (path === `/conversations/${THREAD}/read`) return route.fulfill({ status: 204 });
    if (path === `/conversations/${THREAD}/messages`) {
      if (req.method() === 'POST') {
        const body = req.postDataJSON() as { body: string; client_msg_id: string };
        sent.push(body);
        if (failSends > 0) {
          failSends -= 1;
          return route.abort();
        }
        const m = {
          ...message(2 + sent.length, 'me', body.body),
          client_msg_id: body.client_msg_id,
        };
        messages.push(m);
        return ok(m, 201);
      }
      const since = url.searchParams.has('since');
      return ok({ data: since ? [] : messages, next_cursor: null, server_time: NOW });
    }
    if (path.startsWith('/conversations/'))
      return ok(
        { error: { code: 'NOT_FOUND', message: 'x', details: {}, request_id: 'e2e' } },
        404,
      );
    if (path === '/notifications')
      return ok({
        data: [
          {
            id: uid(800),
            event_code: 'NTF-01',
            event_group: 'messages',
            title: 'Studio Aangan replied',
            body: 'Open Messages to read it.',
            deep_link: null,
            entity_type: null,
            entity_id: null,
            read_at: null,
            created_at: NOW,
            stale: false,
          },
        ],
        next_cursor: null,
        unread_count: 1,
      });
    if (path === '/boards')
      return ok({
        data: [
          {
            id: uid(850),
            name: 'Warm kitchens',
            room_type: null,
            cover: {
              file_id: uid(851),
              url: '/brand/sample-room-after.jpg',
              width: null,
              height: null,
              alt: '',
            },
            cover_kind: 'first_image',
            cover_swatches: [],
            thumbs: [],
            item_count: 6,
            tag: null,
            last_edited_at: NOW,
          },
        ],
        next_cursor: null,
      });
    if (path === '/boards/invitations' || path === '/boards/shared-with-me')
      return ok({ data: [] });
    if (path === '/me/library')
      return ok({ data: [], next_cursor: null, counts: {}, viewer_role: null });
    if (path === '/auth/web/status') return ok({ enabled: true });
    if (path === '/me') return ok(memberJson(opts.pro ? 'professional' : 'homeowner'));
    if (path === '/auth/sessions')
      return ok({
        items: [
          {
            id: uid(900),
            platform: 'web',
            device_label: 'Chrome on Mac',
            created_at: NOW,
            last_seen_at: NOW,
            current: true,
          },
        ],
      });
    if (path === '/me/notification-preferences')
      return ok({
        groups: [
          { group: 'messages', channel: 'push', enabled: true, locked: false },
          { group: 'security', channel: 'push', enabled: true, locked: true },
          { group: 'account', channel: 'push', enabled: true, locked: true },
        ],
        push_available: true,
        device: null,
        email_available: false,
        email: null,
        sms_available: false,
        sms: null,
      });
    if (path === '/me/credits')
      return ok({ balance: 14, held: 2, available: 12, enabled: true, prices: {} });
    if (path === '/events') return route.fulfill({ status: 204 });
    return ok({ error: { code: 'NOT_FOUND', message: 'x', details: {}, request_id: 'e2e' } }, 404);
  });
  return { sent };
}

const memberJson = (role: 'homeowner' | 'professional') => ({
  id: uid(901),
  name: role === 'professional' ? 'Meera Nair' : 'Asha Rao',
  phone_last2: '01',
  email: null,
  email_verified: false,
  email_pending: false,
  locale: 'en-IN',
  roles: [role],
  active_role: role,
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
  created_at: NOW,
});

const signIn = (context: BrowserContext, role: 'homeowner' | 'professional' = 'homeowner') =>
  context.addCookies(
    [
      ['__Host-tatva_member', role === 'professional' ? 'e2e-pro' : 'e2e-home'],
      ['__Host-tatva_csrf', 'e2e-csrf'],
    ].map(([name, value]) => ({
      name: name!,
      value: value!,
      domain: new URL(BASE).hostname,
      path: '/',
      secure: true,
      sameSite: 'Lax' as const,
    })),
  );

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

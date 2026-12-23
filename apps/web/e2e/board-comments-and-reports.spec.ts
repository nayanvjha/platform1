import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import type {
  BoardComment,
  BoardComments,
  BoardDetail,
  BoardMembers,
  ConversationDetail,
  Me,
  MemberRightsCase,
  Message,
} from '@tatva/contracts';
import { expect, test, type Page, type Route } from '@playwright/test';

/**
 * PT-02 FR-6 (the Ideas filter), PT-05 "Can comment" and PT-10 (open rights cases, and Report on the
 * member's other pages) on the web, at 1440, 768 and 375 px. TEST FIXTURES only; the rules are in
 * the API tests. Runs only with COMMUNITY_E2E=on.
 */
test.skip(process.env.COMMUNITY_E2E !== 'on', 'COMMUNITY_E2E=on only');

const BASE = 'http://localhost:3000';
const AXE = createRequire(join(process.cwd(), 'package.json')).resolve('axe-core/axe.min.js');
const SITE = [
  { width: 1440, height: 900 },
  { width: 768, height: 1024 },
  { width: 375, height: 812 },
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
    return (
      r.violations
        .filter((v) => v.impact === 'serious' || v.impact === 'critical')
        // The review stars (HZ-05) name a plain span: an older fault, reported and not hidden elsewhere.
        .filter((v) => !v.nodes.every((n) => / of 5, /.test(n.target.join(' '))))
        .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join('; ')}`)
    );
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

const AT = '2026-12-20T10:00:00.000Z';
const BOARD = id(41);
const THREAD = id(51);
const IDEA = '00000000-0000-4000-8000-0000000d0301';
const DESIGN = '00000000-0000-4000-8000-0000000c7101/kitchen-design-01-in-an-l-shape';

const item = (n: number, note_text: string): BoardDetail['items'][number] => ({
  id: id(n),
  board_id: BOARD,
  kind: 'note',
  state: 'ok',
  sort_order: n,
  idea: null,
  note_text,
  swatch: null,
  snapshot: { title: null, professional_name: null, placeholder_hash: null, w: null, h: null },
  created_at: AT,
  is_sample: false,
});
const board: BoardDetail = {
  id: BOARD,
  name: 'Sample flat',
  room_type: null,
  cover: null,
  cover_kind: 'empty',
  cover_swatches: [],
  thumbs: [],
  item_count: 2,
  tag: 'shared',
  last_edited_at: AT,
  items: [item(42, 'Sample: warm lamp by the window'), item(43, 'Sample: brass taps')],
  palette: [],
  shares: { conversation_count: 0, link_active: false },
};
const members: BoardMembers = {
  board_id: BOARD,
  viewer_role: 'owner',
  members: [
    {
      user_id: id(9),
      name: 'Sample Member',
      role: 'owner',
      status: 'active',
      is_professional: false,
    },
    {
      user_id: id(8),
      name: 'Sample Sister',
      role: 'commenter',
      status: 'active',
      is_professional: false,
    },
  ],
};
const comment = (n: number, over: Partial<BoardComment>): BoardComment => ({
  id: id(n),
  item_id: null,
  on_item: false,
  author_name: 'Sample Sister',
  mine: false,
  can_delete: true,
  body: 'Sample words: I like the lamp.',
  created_at: AT,
  ...over,
});
const message = (n: number, sender: Message['sender'], body: string): Message => ({
  id: id(n),
  kind: 'text',
  sender,
  body,
  call_link: null,
  system_event: null,
  attachments: [],
  hidden: false,
  hidden_state: null,
  reported_by_me: false,
  client_msg_id: null,
  created_at: `2026-12-20T10:0${n - 60}:00.000Z`,
});
const thread: ConversationDetail = {
  id: THREAD,
  status: 'active',
  origin: 'enquiry',
  counterpart: {
    kind: 'professional',
    professional_id: id(52),
    slug: 'rohit-bansal',
    display_name: 'Rohit Bansal',
    cover: null,
    is_former_member: false,
    available: true,
  },
  category: null,
  locality: null,
  last_message: null,
  last_message_at: AT,
  unread_count: 0,
  can_send: true,
  read_only_reason: null,
  has_open_consultation: false,
  created_at: AT,
  enquiry_at: AT,
  declined: null,
  reenquiry_after: null,
  can_decline: false,
  counterpart_last_read_at: null,
  consultations: [],
};
const rightsCase = (n: number, over: Partial<MemberRightsCase>): MemberRightsCase => ({
  id: id(n),
  content: 'photo',
  title: 'Sample kitchen',
  received_at: AT,
  answered_at: null,
  ...over,
});

const PICTURE = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800"><rect width="1200" height="800" fill="#b9a68c"/><rect x="150" y="420" width="900" height="260" fill="#6f5a44"/><rect x="430" y="120" width="340" height="230" fill="#e9e1d3"/></svg>`;

async function start(page: Page, member: boolean) {
  if (member)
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
  const sent: { path: string; body: unknown }[] = [];
  const comments: BoardComment[] = [
    comment(71, { item_id: id(42), on_item: true }),
    comment(72, { author_name: 'Sample Member', mine: true, body: 'Sample words: taps next.' }),
  ];
  const cases: MemberRightsCase[] = [
    rightsCase(81, {}),
    rightsCase(82, { content: 'project', title: 'Sample veranda', answered_at: AT }),
  ];
  await page.route('**/said-photo.jpg', (route) =>
    route.fulfill({ status: 200, contentType: 'image/svg+xml', body: PICTURE }),
  );
  await page.route('**/api/v1/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const p = url.pathname.replace('/api/v1', '');
    if (req.method() === 'POST') {
      const body: unknown = req.postDataJSON();
      // The page's own view counts are not what is under test.
      if (!/\/(read|views|events)$/.test(p)) sent.push({ path: p, body });
      if (p === `/boards/${BOARD}/comments`) {
        const c = comment(73, {
          mine: true,
          author_name: 'Sample Member',
          body: (body as { body: string }).body,
        });
        comments.unshift(c);
        return json(route, 201, c);
      }
      if (p.endsWith('/counter-notice')) {
        cases[0] = rightsCase(81, { answered_at: '2026-12-23T10:00:00.000Z' });
        return json(route, 200, {
          removal_id: id(81),
          counter_notice_at: '2026-12-23T10:00:00.000Z',
          status: 'with_staff',
        });
      }
      if (p === '/reports')
        return json(route, 409, {
          error: { code: 'REPORT_EXISTS', message: 'x', details: {}, request_id: 'e2e' },
        });
      return route.fulfill({ status: 204 });
    }
    if (p === '/auth/web/status') return json(route, 200, { enabled: true });
    if (p === '/me') return json(route, 200, ME);
    if (p === '/me/removals') return json(route, 200, { data: [] });
    if (p === '/me/rights-cases') return json(route, 200, { data: cases });
    if (p === `/boards/${BOARD}/as-member`) return json(route, 200, board);
    if (p === `/boards/${BOARD}/members`) return json(route, 200, members);
    if (p === `/boards/${BOARD}/added-by`) return json(route, 200, { board_id: BOARD, items: [] });
    if (p === `/boards/${BOARD}/privacy`)
      return json(route, 200, { board_id: BOARD, privacy: 'collaborative', link_expires_at: null });
    if (p === `/boards/${BOARD}/comments`)
      return json(route, 200, {
        board_id: BOARD,
        can_comment: true,
        data: comments,
        next_before: null,
      } satisfies BoardComments);
    if (p === `/conversations/${THREAD}`) return json(route, 200, thread);
    if (p === `/conversations/${THREAD}/messages`)
      return json(route, 200, {
        data: [
          message(61, 'me', 'Sample words: can you visit?'),
          message(62, 'counterpart', 'Sample words: yes, on Friday.'),
        ],
        next_cursor: null,
        server_time: AT,
      });
    const r = await route.fetch({ url: `http://127.0.0.1:4100${url.pathname}${url.search}` });
    await route.fulfill({ response: r });
  });
  return sent;
}
const each = async (page: Page, run: () => Promise<void>) => {
  for (const size of SITE) {
    await page.setViewportSize(size);
    await run();
  }
};

test('Ideas shows Tatva AI concepts only when asked, each one labelled', async ({ page }) => {
  await start(page, false);
  await each(page, async () => {
    await page.goto(`${BASE}/ideas`);
    await expect(page.getByText('Teak dining nook').first()).toBeVisible();
    await expect(page.getByText('Sample quiet study')).toHaveCount(0);
    await shot(page, '01-ideas');
    await page.getByRole('link', { name: 'Made with Tatva AI' }).click();
    await expect(page).toHaveURL(/made_with=tatva-ai/);
    await expect(page.getByText('Sample quiet study').first()).toBeVisible();
    await expect(page.getByText('Teak dining nook')).toHaveCount(0);
    await sound(page);
    await shot(page, '02-ideas-tatva-ai');
    await page.getByRole('link', { name: /Sample quiet study/ }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Sample quiet study' })).toBeVisible();
    await expect(page.locator('main')).toHaveCount(1);
    await sound(page);
    await shot(page, '02b-tatva-ai-picture');
  });
});

test('A board: read the comments and add one', async ({ page }) => {
  const sent = await start(page, true);
  await each(page, async () => {
    await page.goto(`${BASE}/boards/${BOARD}`);
    await expect(page.getByRole('heading', { level: 1, name: 'Sample flat' })).toBeVisible();
    await sound(page);
    await shot(page, '03-board');
    await page
      .getByRole('tab', { name: 'Comments' })
      .or(page.getByRole('button', { name: 'Comments', exact: true }))
      .first()
      .click();
    await expect(page.getByText('Sample words: I like the lamp.')).toBeVisible();
    await sound(page);
    await shot(page, '04-comments');
    await page
      .getByRole('tab', { name: 'People' })
      .or(page.getByRole('button', { name: 'People', exact: true }))
      .first()
      .click();
    await expect(page.getByText('Sample Sister').first()).toBeVisible();
    await sound(page);
    await shot(page, '05-people');
  });
  await page
    .getByRole('tab', { name: 'Comments' })
    .or(page.getByRole('button', { name: 'Comments', exact: true }))
    .first()
    .click();
  await page.locator('main textarea').fill('Sample words: a new comment.');
  await page.locator('main form button[type="submit"]').click();
  await expect(
    page.getByRole('list', { name: 'Comments' }).getByText('Sample words: a new comment.'),
  ).toBeVisible();
  expect(sent).toEqual([
    { path: `/boards/${BOARD}/comments`, body: { body: 'Sample words: a new comment.' } },
  ]);
});

test('A member answers an open rights case once', async ({ page }) => {
  const sent = await start(page, true);
  await each(page, async () => {
    await page.goto(`${BASE}/account/decisions`);
    await expect(page.getByRole('heading', { name: 'Complaints about ownership' })).toBeVisible();
    await expect(page.getByText('Your photo in Sample kitchen').first()).toBeVisible();
    await sound(page);
    await shot(page, '06-rights');
    await page.getByRole('button', { name: /^Answer this/ }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await shot(page, '07-answer');
    await page.keyboard.press('Escape');
  });
  await page.getByRole('button', { name: /^Answer this/ }).click();
  await page.getByLabel('Why is this yours to show?').fill('Sample words: I took it.');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByText('Tick the box to confirm this first.')).toBeVisible();
  expect(sent).toEqual([]);
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByText('Sent. Our team will read it.')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Answer this/ })).toHaveCount(0);
  await shot(page, '08-answered');
  expect(sent).toEqual([
    {
      path: `/me/removals/${id(81)}/counter-notice`,
      body: { text: 'Sample words: I took it.', statement: true },
    },
  ]);
});

/** Where a member can report on the web, with what each page's control says and sends. */
const PLACES = [
  {
    name: '09-idea',
    path: `/ideas/${IDEA}`,
    title: 'Report this photo',
    target: { target_type: 'portfolio_image', target_id: IDEA },
  },
  {
    name: '10-design',
    path: `/designs/${DESIGN}`,
    title: 'Report this design',
    target: { target_type: 'library_design', target_id: '00000000-0000-4000-8000-0000000d7101' },
  },
  {
    name: '11-review',
    path: '/professionals/rohit-bansal',
    title: 'Report this review',
    target: { target_type: 'review', target_id: id(9981) },
  },
  {
    name: '12-person',
    path: '/professionals/rohit-bansal',
    title: 'Report Rohit Bansal',
    target: { target_type: 'user', professional_id: id(9001) },
  },
  {
    name: '13-thread',
    path: `/messages/${THREAD}`,
    title: 'Report Rohit Bansal',
    target: { target_type: 'user', conversation_id: THREAD },
  },
  {
    name: '14-message',
    path: `/messages/${THREAD}`,
    title: 'Report this message',
    target: { target_type: 'message', target_id: id(62) },
  },
];
for (const x of PLACES)
  test(`Report: ${x.name}`, async ({ page }) => {
    const sent = await start(page, true);
    const open = page.getByRole('button', { name: new RegExp(`^Report.*: ${x.title}$`) }).first();
    await each(page, async () => {
      await page.goto(`${BASE}${x.path}`);
      await open.scrollIntoViewIfNeeded();
      await expect(open).toBeVisible();
      await sound(page);
      await shot(page, x.name);
    });
    await open.click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await shot(page, `${x.name}-sheet`);
    await page.getByRole('dialog').getByRole('radio').first().check();
    await page.getByRole('button', { name: 'Send report' }).click();
    await expect(page.getByText('Thanks. Our team will review this.')).toBeVisible();
    expect(sent).toEqual([{ path: '/reports', body: { ...x.target, reason: 'spam' } }]);
  });

test('A visitor sees the public pages as before', async ({ page }) => {
  await start(page, false);
  for (const path of [`/ideas/${IDEA}`, `/designs/${DESIGN}`, '/professionals/rohit-bansal']) {
    await page.goto(`${BASE}${path}`);
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    await expect(page.getByRole('button', { name: /^Report/ })).toHaveCount(0);
  }
});

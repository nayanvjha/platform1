import { expect, test, type Route } from '@playwright/test';

/**
 * HZ-09 (web): the structured consultation request and the thread. The member shell comes from the
 * stub (SPINE_E2E=on); the professional read and the conversation routes are answered per test (the
 * rules are in apps/api/test). Test professionals only; nobody real is contacted.
 */
test.skip(process.env.SPINE_E2E !== 'on', 'SPINE_E2E=on only');

const CONV = '00000000-0000-4000-8000-0000000d0001';
const json = (route: Route, status: number, body: unknown) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

test.beforeEach(async ({ context, page }) => {
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url());
    const r = await route.fetch({ url: `http://127.0.0.1:4100${url.pathname}${url.search}` });
    await route.fulfill({ response: r });
  });
  await context.addCookies([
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
});

test('the thread shows a reply and lets the homeowner answer', async ({ page }) => {
  const sent: unknown[] = [];
  const msg = (id: string, sender: string, body: string, at: string) => ({
    id,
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
    created_at: at,
  });
  const list = [
    msg(
      '00000000-0000-4000-8000-0000000d0002',
      'me',
      'Consultation request: kitchen',
      '2026-12-10T05:00:00.000Z',
    ),
    msg(
      '00000000-0000-4000-8000-0000000d0003',
      'counterpart',
      'Saturday morning works',
      '2026-12-10T06:00:00.000Z',
    ),
  ];
  await page.route(`**/api/v1/conversations/${CONV}/messages`, async (r) => {
    if (r.request().method() === 'POST') {
      sent.push(r.request().postDataJSON());
      list.push(
        msg('00000000-0000-4000-8000-0000000d0004', 'me', 'Thank you', '2026-12-10T07:00:00.000Z'),
      );
      await json(r, 201, list[list.length - 1]);
      return;
    }
    await json(r, 200, { data: list, next_cursor: null, server_time: '2026-12-10T07:00:00.000Z' });
  });
  await page.goto(`http://localhost:3000/messages/${CONV}`);
  await expect(page.getByText('Saturday morning works')).toBeVisible();
  await page.getByRole('textbox', { name: 'Your reply' }).fill('Thank you');
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByText('Thank you')).toBeVisible();
  expect(sent[0]).toMatchObject({ body: 'Thank you' });
});

test('the request keeps its answers and its key after a refusal', async ({ page }) => {
  const keys: (string | undefined)[] = [];
  let sent: unknown;
  const area = '00000000-0000-4000-8000-0000000d0056';
  await page.route('**/api/v1/locations', (r) =>
    json(r, 200, {
      data: [{ id: area, slug: 'sector-56', name: 'Sector 56', zone: null, sort_order: 1 }],
    }),
  );
  await page.route('**/api/v1/conversations/consultation', async (r) => {
    keys.push(r.request().headers()['idempotency-key']);
    sent = r.request().postDataJSON();
    await json(r, 409, {
      error: {
        code: 'CONVERSATION_CLOSED',
        message: 'closed',
        details: { reason: 'declined', reenquiry_after: null },
        request_id: 'r',
      },
    });
  });
  await page.goto('http://localhost:3000/professionals/rohit-bansal/enquire');
  await page.getByTestId('consult-send').click();
  await expect(page.getByText('Choose a room.')).toBeVisible();
  await page.getByRole('combobox', { name: /^Room/ }).selectOption('kitchen');
  await page.getByLabel('Budget').selectOption('5_to_15l');
  await page.getByLabel('When do you want to start').selectOption('exploring');
  await page.getByLabel('Where is the work?').selectOption('Sector 56');
  await page.getByTestId('consult-send').click();
  await expect(page.getByText(/declined recently/)).toBeVisible();
  expect(sent).toMatchObject({ locality_id: area });
  await page.getByTestId('consult-send').click();
  await expect.poll(() => keys.length).toBe(2);
  // The same answers are the same request.
  expect(keys[1]).toBe(keys[0]);
  await page.reload();
  await expect(page.getByRole('combobox', { name: /^Room/ })).toHaveValue('kitchen');
});

test('a reply sent again after a lost answer keeps one id, and a closed thread is read only', async ({
  page,
}) => {
  const ids: string[] = [];
  let canSend = true;
  await page.route(`**/api/v1/conversations/${CONV}**`, async (r) => {
    const path = new URL(r.request().url()).pathname;
    if (path.endsWith('/messages') && r.request().method() === 'POST') {
      ids.push((r.request().postDataJSON() as { client_msg_id: string }).client_msg_id);
      await r.abort();
    } else if (path.endsWith('/messages'))
      await json(r, 200, { data: [], next_cursor: null, server_time: '2026-12-10T07:00:00.000Z' });
    else if (path.endsWith('/consultation'))
      await json(r, 200, {
        id: '00000000-0000-4000-8000-0000000d0009',
        conversation_id: CONV,
        room_type: 'kitchen',
        area_sqft: 120,
        budget_band: '5_to_15l',
        timeline: 'exploring',
        locality_id: null,
        pincode: null,
        mode: 'video_call',
        windows: [],
        message: null,
        status: 'requested',
        accepted_window: null,
        created_at: '2026-12-10T05:00:00.000Z',
        home_project_id: null,
      });
    else
      await json(r, 200, {
        id: CONV,
        status: 'active',
        origin: 'enquiry',
        counterpart: {
          kind: 'professional',
          professional_id: '00000000-0000-4000-8000-0000000d0008',
          slug: 'rohit-bansal',
          display_name: 'Rohit Bansal',
          cover: null,
          is_former_member: false,
          available: true,
        },
        category: null,
        locality: null,
        last_message: null,
        last_message_at: null,
        unread_count: 0,
        can_send: canSend,
        read_only_reason: canSend ? null : 'blocked',
        has_open_consultation: false,
        created_at: '2026-12-10T05:00:00.000Z',
        enquiry_at: '2026-12-10T05:00:00.000Z',
        declined: null,
        reenquiry_after: null,
        can_decline: false,
        counterpart_last_read_at: null,
        consultations: [],
      });
  });
  await page.goto(`http://localhost:3000/messages/${CONV}`);
  await expect(page.getByRole('heading', { name: 'Rohit Bansal' })).toBeVisible();
  await expect(page.getByTestId('consult-status')).toHaveText('Waiting for their answer');
  await page.getByRole('textbox', { name: 'Your reply' }).fill('Thank you');
  for (const n of [1, 2]) {
    await page.getByRole('button', { name: 'Send' }).click();
    await expect.poll(() => ids.length).toBe(n);
  }
  expect(ids[1]).toBe(ids[0]);
  await expect(page.getByRole('textbox', { name: 'Your reply' })).toHaveValue('Thank you');
  canSend = false;
  await page.reload();
  await expect(page.getByTestId('read-only')).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Your reply' })).toHaveCount(0);
});

test('nothing about the project goes with the request without its own tick', async ({ page }) => {
  const bodies: Record<string, unknown>[] = [];
  await page.route('**/api/v1/conversations/consultation', async (r) => {
    bodies.push(r.request().postDataJSON() as Record<string, unknown>);
    await json(r, 409, {
      error: { code: 'AI_OUTPUT_UNDER_REVIEW', message: 'r', details: {}, request_id: 'r' },
    });
  });
  // Plan Studio off: no brief and no plans, while boards and concepts are still offered.
  await page.route(/\/api\/v1\/home-projects\/[^/?]+$/, (r) =>
    json(r, 404, {
      error: { code: 'NOT_FOUND', message: 'n', details: {}, request_id: 'r' },
    }),
  );
  await page.goto('http://localhost:3000/professionals/rohit-bansal/enquire');
  const concept = page.getByRole('checkbox', { name: 'Tatva AI concept: Bedroom, version 2' });
  await expect(concept).toBeVisible();
  for (const box of await page.getByRole('checkbox').all()) await expect(box).not.toBeChecked();
  await page.getByRole('combobox', { name: /^Room/ }).selectOption('kitchen');
  await page.getByLabel('Budget').selectOption('5_to_15l');
  await page.getByLabel('When do you want to start').selectOption('exploring');
  await expect(page.getByTestId('consult-shared')).toContainText('Nothing from your project');
  await page.getByTestId('consult-send').click();
  await expect.poll(() => bodies.length).toBe(1);
  for (const key of ['update_project', 'project_share', 'concept_version_ids'])
    expect(bodies[0]).not.toHaveProperty(key);
  await concept.check();
  await page.getByRole('checkbox', { name: 'Update my project too' }).check();
  await page.getByTestId('consult-send').click();
  await expect(page.getByText(/still being checked/)).toBeVisible();
  expect(bodies[1]).toMatchObject({
    update_project: true,
    concept_version_ids: ['00000000-0000-4000-8000-0000000d0004'],
  });
  expect(bodies[1]).not.toHaveProperty('project_share');
});

test('a professional accepts a time from the thread', async ({ page }) => {
  const day = (n: number) =>
    new Date(Date.now() + 5.5 * 3_600_000 + n * 86_400_000).toISOString().slice(0, 10);
  const windows = [
    { date: day(2), part: 'morning' },
    { date: day(3), part: 'evening' },
  ];
  let status = 'requested';
  const answers: unknown[] = [];
  const request = () => ({
    id: '00000000-0000-4000-8000-0000000d0009',
    conversation_id: CONV,
    room_type: 'kitchen',
    area_sqft: 120,
    budget_band: '5_to_15l',
    timeline: 'exploring',
    locality_id: null,
    pincode: null,
    mode: 'video_call',
    windows,
    message: null,
    status,
    accepted_window: status === 'accepted' ? windows[1] : null,
    created_at: '2026-12-10T05:00:00.000Z',
    home_project_id: null,
  });
  await page.route(`**/api/v1/conversations/${CONV}**`, async (r) => {
    const path = new URL(r.request().url()).pathname;
    if (path.endsWith('/messages'))
      await json(r, 200, { data: [], next_cursor: null, server_time: '2026-12-10T07:00:00.000Z' });
    else if (path.endsWith('/respond')) {
      answers.push(r.request().postDataJSON());
      status = 'accepted';
      await json(r, 200, request());
    } else if (path.endsWith('/consultation')) await json(r, 200, request());
    else
      await json(r, 200, {
        id: CONV,
        status: 'active',
        origin: 'enquiry',
        counterpart: { kind: 'homeowner', name: 'Asha', is_former_member: false },
        category: null,
        locality: null,
        last_message: null,
        last_message_at: null,
        unread_count: 0,
        can_send: true,
        read_only_reason: null,
        has_open_consultation: false,
        created_at: '2026-12-10T05:00:00.000Z',
        enquiry_at: '2026-12-10T05:00:00.000Z',
        declined: null,
        reenquiry_after: null,
        can_decline: false,
        counterpart_last_read_at: null,
        consultations: [],
      });
  });
  await page.goto(`http://localhost:3000/messages/${CONV}`);
  await expect(page.getByTestId('consult-status')).toHaveText('Waiting for your answer');
  await page.getByRole('button', { name: /^Accept .*evening$/ }).click();
  await expect(page.getByTestId('consult-status')).toContainText('Accepted');
  expect(answers).toEqual([
    { action: 'accept', request_id: '00000000-0000-4000-8000-0000000d0009', window_index: 1 },
  ]);
  await expect(page.getByTestId('consult-answer')).toHaveCount(0);
});

test('at 360 px wide, a professional sends a call link and declines another request', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 740 });
  const posts: { path: string; body: unknown }[] = [];
  let declined = false;
  const thread = () => ({
    id: CONV,
    status: declined ? 'declined' : 'new',
    origin: 'enquiry',
    counterpart: { kind: 'homeowner', name: 'Asha', is_former_member: false },
    category: null,
    locality: null,
    last_message: null,
    last_message_at: null,
    unread_count: 0,
    can_send: !declined,
    read_only_reason: declined ? 'declined' : null,
    has_open_consultation: false,
    created_at: '2026-12-10T05:00:00.000Z',
    enquiry_at: '2026-12-10T05:00:00.000Z',
    declined: declined
      ? { reason_code: 'fully_booked', note: null, declined_at: '2026-12-10T07:00:00.000Z' }
      : null,
    reenquiry_after: null,
    can_decline: !declined,
    counterpart_last_read_at: null,
    consultations: [],
  });
  await page.route(`**/api/v1/conversations/${CONV}**`, async (r) => {
    const path = new URL(r.request().url()).pathname;
    const post = r.request().method() === 'POST';
    if (post) posts.push({ path, body: r.request().postDataJSON() });
    if (path.endsWith('/messages') && post)
      await json(r, 400, {
        error: {
          code: 'CALL_LINK_INVALID',
          message: 'n',
          details: { rule: 'host_not_allowed' },
          request_id: 'r',
        },
      });
    else if (path.endsWith('/messages'))
      await json(r, 200, { data: [], next_cursor: null, server_time: '2026-12-10T07:00:00.000Z' });
    else if (path.endsWith('/consultation'))
      await json(r, 404, {
        error: { code: 'NOT_FOUND', message: 'n', details: {}, request_id: 'r' },
      });
    else {
      if (path.endsWith('/decline')) declined = true;
      await json(r, 200, thread());
    }
  });
  const wide = () =>
    page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
  await page.goto(`http://localhost:3000/messages/${CONV}`);
  await page.getByRole('button', { name: 'Send a call link' }).click();
  await page.getByLabel('Call link').fill('https://example.com/room');
  await page.getByRole('button', { name: 'Send link' }).click();
  await expect(page.getByText(/^Use a Google Meet or Zoom link/)).toBeVisible();
  expect(posts[0]!.body).toMatchObject({ kind: 'call_link', url: 'https://example.com/room' });
  expect(await wide()).toBeLessThanOrEqual(0);
  await page.getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('button', { name: 'Decline this request' }).click();
  await page.getByLabel('Reason').selectOption('fully_booked');
  await page.getByRole('button', { name: 'Decline request' }).click();
  await expect(page.getByTestId('read-only')).toBeVisible();
  expect(posts.at(-1)).toMatchObject({ body: { reason_code: 'fully_booked' } });
  await page.goto('http://localhost:3000/professionals/rohit-bansal/enquire');
  await expect(page.getByTestId('consult-send')).toBeVisible();
  expect(await wide()).toBeLessThanOrEqual(0);
});

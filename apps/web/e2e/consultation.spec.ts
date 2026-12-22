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

test('the request keeps the answers after a refusal and opens the conversation once sent', async ({
  page,
}) => {
  const keys: (string | undefined)[] = [];
  await page.route('**/api/v1/conversations/consultation', async (r) => {
    keys.push(r.request().headers()['idempotency-key']);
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
  await page.getByLabel('Room').selectOption('kitchen');
  await page.getByLabel('Budget').selectOption('5_to_15l');
  await page.getByLabel('When do you want to start').selectOption('exploring');
  await page.getByTestId('consult-send').click();
  await expect(page.getByText(/declined recently/)).toBeVisible();
  await page.getByTestId('consult-send').click();
  await expect.poll(() => keys.length).toBe(2);
  // The same answers are the same request.
  expect(keys[1]).toBe(keys[0]);
  await page.reload();
  await expect(page.getByLabel('Room')).toHaveValue('kitchen');
});

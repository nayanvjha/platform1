import { join } from 'node:path';
import type { BrowserContext, Page } from '@playwright/test';

/**
 * The signed-in website's stubbed data (TEST FIXTURES only), shared by member-shell.spec.ts and
 * keyboard-focus.spec.ts. Needs MEMBER_E2E=on, which turns `web_member_shell` on in the stub.
 */
export const BASE = process.env.MEMBER_BASE ?? 'http://localhost:3000';

export const uid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
export const NOW = '2026-12-22T09:30:00.000Z';
export const THREAD = uid(100);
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
export async function stubApi(page: Page, opts: { pro?: boolean; failSends?: number } = {}) {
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

export const memberJson = (role: 'homeowner' | 'professional') => ({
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

export const signIn = (context: BrowserContext, role: 'homeowner' | 'professional' = 'homeowner') =>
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

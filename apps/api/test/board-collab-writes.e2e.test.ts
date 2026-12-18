import { randomUUID } from 'node:crypto';
import {
  BoardActivity,
  BoardAddedBy,
  BoardDetail,
  BoardInvitations,
  BoardInviteLinkCreated,
  BoardInviteLinks,
  BoardJoined,
  BoardPrivacyState,
  BoardSections,
  CLIENT_FEATURE,
  HEADER,
  NotificationList,
} from '@tatva/contracts';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { conversationKit, errorOf } from './conversations';
import { createHarness, type Harness } from './harness';
import { bearer } from './member';

/**
 * PT-05 collaborative boards, server part 2: collaborator writes by role with "Added by", privacy
 * values, view-only 7-day invite links, declining, and the NTF-100 invitation notice (hidden from
 * builds that do not read three-digit codes). Off, the item and section routes are owner only.
 */
let h: Harness;
let k: ReturnType<typeof conversationKit>;
type Member = { token: string; userId: string };
let owner: Member;
let family: Member;
let cousin: Member;
let stranger: Member;

const BOARDS = '/api/v1/boards';
const call = (m: 'get' | 'post' | 'patch' | 'put' | 'delete', path: string, who: Member = owner) =>
  request(k.server())[m](`${BOARDS}${path}`).set(bearer(who.token));
const overrides = (o: Record<string, boolean>) => h.db.sql`
  INSERT INTO settings (key, value) VALUES ('features.flags', ${JSON.stringify({ overrides: o })}::jsonb)
  ON CONFLICT (key) DO UPDATE SET value = excluded.value`;
const ON = { collections: true, mvx_board_collab: true, smc_board_sections: true };

async function board(name: string): Promise<string> {
  const res = await call('post', '').set('Idempotency-Key', randomUUID()).send({ name });
  return BoardDetail.parse(res.body).id;
}
const phoneOf = async (m: Member) =>
  (await h.db.sql<{ phone: string }[]>`SELECT phone FROM users WHERE id = ${m.userId}`)[0]!.phone;
/** Invites `who` with `role` and accepts for them. */
async function join(b: string, who: Member, role: 'viewer' | 'commenter' | 'editor') {
  await call('post', `/${b}/members`)
    .send({ phone: await phoneOf(who), role })
    .expect(200);
  await call('post', `/invitations/${b}/accept`, who).expect(200);
}
const addNote = (b: string, text: string, who: Member = owner) =>
  call('post', `/${b}/items`, who)
    .set('Idempotency-Key', randomUUID())
    .send({ kind: 'note', note_text: text });
const itemId = (res: request.Response) => (res.body as { item: { id: string } }).item.id;
const privacy = async (b: string, who: Member = owner) =>
  BoardPrivacyState.parse((await call('get', `/${b}/privacy`, who).expect(200)).body).privacy;
const makeLink = async (b: string) =>
  BoardInviteLinkCreated.parse((await call('post', `/${b}/invite-links`).expect(200)).body);

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 12 });
  k = conversationKit(h, '9516');
  owner = await k.homeowner('Asha Iyer', 'homeowner');
  family = await k.homeowner('Ravi Iyer', 'homeowner');
  cousin = await k.homeowner('Meera Iyer', 'homeowner');
  stranger = await k.homeowner('Dev Khanna', 'homeowner');
});

beforeEach(async () => {
  await overrides(ON);
});

afterAll(async () => {
  await overrides({});
  await h?.close();
});

describe('collaborator writes (PT-05 part 2)', () => {
  it('an editor adds, moves and removes their own items; the owner sees "Added by" and the line', async () => {
    const b = await board('Kitchen ideas');
    const mine = itemId(await addNote(b, 'Owner note').expect(201));
    await join(b, family, 'editor');
    const theirs = itemId(await addNote(b, 'Brass handles', family).expect(201));
    await call('patch', `/${b}/items/${mine}`, family).send({ sort_order: 1 }).expect(200);

    const added = BoardAddedBy.parse((await call('get', `/${b}/added-by`).expect(200)).body);
    expect(added.data).toEqual([{ item_id: theirs, name: 'Ravi Iyer' }]);
    const act = BoardActivity.parse((await call('get', `/${b}/activity`).expect(200)).body);
    expect(act.data[0]).toMatchObject({ kind: 'items_added', actor_name: 'Ravi Iyer', count: 1 });

    // FR-1: an editor removes only what they added.
    await call('delete', `/${b}/items/${mine}`, family).expect(403);
    await call('delete', `/${b}/items/${theirs}`, family).expect(204);
    // Strangers still read 404 on every write.
    await addNote(b, 'Hello', stranger).expect(404);
    await call('delete', `/${b}/items/${mine}`, stranger).expect(404);
  });

  it('a viewer and a commenter read but cannot write; a downgrade applies on the next request', async () => {
    const b = await board('Living room');
    await join(b, family, 'viewer');
    await join(b, cousin, 'commenter');
    for (const who of [family, cousin]) {
      await addNote(b, 'Nope', who).expect(403);
      await call('post', `/${b}/sections`, who).send({ name: 'Sofa' }).expect(403);
      BoardSections.parse((await call('get', `/${b}/sections`, who).expect(200)).body);
    }
    await call('patch', `/${b}/members/${cousin.userId}`).send({ role: 'editor' }).expect(200);
    await call('post', `/${b}/sections`, cousin).send({ name: 'Sofa' }).expect(200);
    await addNote(b, 'Grey sofa', cousin).expect(201);
    await call('patch', `/${b}/members/${cousin.userId}`).send({ role: 'viewer' }).expect(200);
    const refused = await addNote(b, 'Again', cousin).expect(403);
    expect(errorOf(refused.body).code).toBe('FORBIDDEN');
  });

  it('switch off: item and section routes are owner only again, exactly as before', async () => {
    const b = await board('Off again');
    await join(b, family, 'editor');
    await overrides({ ...ON, mvx_board_collab: false });
    await addNote(b, 'Hidden', family).expect(404);
    await call('get', `/${b}/sections`, family).expect(404);
    await addNote(b, 'Mine').expect(201);
    await call('get', `/${b}/added-by`).expect(404);
  });
});

describe('privacy (PT-05 FR-6)', () => {
  it('private by default, collaborative once someone is invited; public waits for PT-08', async () => {
    const b = await board('Bedroom');
    expect(await privacy(b)).toBe('private');
    await join(b, family, 'viewer');
    expect(await privacy(b)).toBe('collaborative');
    expect(await privacy(b, family)).toBe('collaborative');

    const pub = await call('put', `/${b}/privacy`).send({ privacy: 'public' }).expect(422);
    expect(errorOf(pub.body).code).toBe('BOARD_PUBLISH_NOT_OPEN');
    const gone = await call('put', `/${b}/privacy`).send({ privacy: 'private' }).expect(400);
    expect(errorOf(gone.body).code).toBe('VALIDATION_FAILED');
    // A collaborator never changes privacy; a stranger never reads it.
    await call('put', `/${b}/privacy`, family).send({ privacy: 'link' }).expect(404);
    await call('get', `/${b}/privacy`, stranger).expect(404);

    await call('put', `/${b}/privacy`).send({ privacy: 'link' }).expect(200);
    const act = BoardActivity.parse((await call('get', `/${b}/activity`).expect(200)).body);
    expect(act.data[0]).toMatchObject({ kind: 'privacy_changed', privacy: 'link' });
    // AC-9: no board is public.
    const [n] = await h.db.sql<{ n: number }[]>`
      SELECT count(*)::int AS n FROM boards WHERE privacy = 'public'`;
    expect(n!.n).toBe(0);
  });
});

describe('invite links (PT-05 FR-2)', () => {
  it('a link makes the board "link"; whoever opens it joins as a viewer; revoked and expired links stop', async () => {
    const b = await board('Shared by link');
    const link = await makeLink(b);
    expect(link.path).toBe(`/boards/join/${link.token}`);
    expect(link.privacy).toBe('link');
    const days = (Date.parse(link.expires_at) - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(6.9);
    expect(days).toBeLessThanOrEqual(7);

    const joined = BoardJoined.parse(
      (await call('post', `/join/${link.token}`, family).expect(200)).body,
    );
    expect(joined).toEqual({ board_id: b, role: 'viewer' });
    // A second open keeps the same place; the owner opening it is still the owner.
    await call('post', `/join/${link.token}`, family).expect(200);
    expect((await call('post', `/join/${link.token}`).expect(200)).body.role).toBe('owner');
    await addNote(b, 'Viewer cannot', family).expect(403);

    const listed = BoardInviteLinks.parse(
      (await call('get', `/${b}/invite-links`).expect(200)).body,
    );
    expect(listed.data.map((l) => l.id)).toEqual([link.id]);
    expect(JSON.stringify(listed)).not.toContain(link.token);
    await call('get', `/${b}/invite-links`, family).expect(404);

    await call('delete', `/${b}/invite-links/${link.id}`).expect(204);
    const late = await call('post', `/join/${link.token}`, cousin).expect(410);
    expect(errorOf(late.body).code).toBe('BOARD_LINK_EXPIRED');

    // AC-6: after 7 days the link stops (the clock moved by rewriting its times).
    const old = await makeLink(b);
    await h.db.sql`UPDATE board_invite_links
                      SET created_at = now() - interval '8 days', expires_at = now() - interval '1 day'
                    WHERE id = ${old.id}`;
    await call('post', `/join/${old.token}`, cousin).expect(410);
    await call('post', `/join/${'x'.repeat(43)}`, cousin).expect(404);
    await call('post', '/join/short', cousin).expect(404);
  });

  it('back to collaborative ends every link; at most 10 links a day per board', async () => {
    const b = await board('Ten links');
    const first = await makeLink(b);
    await call('put', `/${b}/privacy`).send({ privacy: 'collaborative' }).expect(200);
    await call('post', `/join/${first.token}`, cousin).expect(410);
    for (let i = 1; i < 10; i += 1) await makeLink(b);
    const over = await call('post', `/${b}/invite-links`).expect(409);
    expect(errorOf(over.body).code).toBe('LIMIT_REACHED');
  });
});

describe('invitations and the notice (PT-05 part 2)', () => {
  it('the invited member is told (NTF-100) and may decline; older builds do not see the notice', async () => {
    const b = await board('Dining');
    await call('post', `/${b}/members`)
      .send({ phone: await phoneOf(stranger), role: 'editor' })
      .expect(200);

    const withCode3 = await request(k.server())
      .get('/api/v1/notifications')
      .set(bearer(stranger.token))
      .set(HEADER.clientFeatures, CLIENT_FEATURE.noticeLongCode)
      .expect(200);
    const list = NotificationList.parse(withCode3.body);
    const notice = list.data.find((n) => n.event_code === 'NTF-100');
    expect(notice).toMatchObject({
      title: 'Asha invited you to a board',
      deep_link: '/boards/invitations',
    });
    expect(JSON.stringify(notice)).not.toContain('Dining');
    // A build without `notice_long_code` parses two digits only: no NTF-100 in its list or count.
    const older = await request(k.server())
      .get('/api/v1/notifications')
      .set(bearer(stranger.token))
      .expect(200);
    const olderList = NotificationList.parse(older.body);
    expect(olderList.data.some((n) => n.event_code === 'NTF-100')).toBe(false);
    expect(olderList.unread_count).toBe(list.unread_count - 1);

    await call('post', `/invitations/${b}/decline`, stranger).expect(204);
    const inv = BoardInvitations.parse(
      (await call('get', '/invitations', stranger).expect(200)).body,
    );
    expect(inv.data.map((i) => i.board_id)).not.toContain(b);
    await call('post', `/invitations/${b}/decline`, stranger).expect(404);
    await call('get', `/${b}/as-member`, stranger).expect(404);
  });
});

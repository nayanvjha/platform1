import { randomUUID } from 'node:crypto';
import {
  BoardActivity,
  BoardDetail,
  BoardInvitations,
  BoardMembers,
  SharedWithMe,
} from '@tatva/contracts';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { conversationKit } from './conversations';
import { createHarness, type Harness } from './harness';
import { bearer } from './member';

/**
 * PT-05 collaborative boards, server part 1: members, roles, invitations, leaving, the member's
 * read of the board and the activity list. Strangers read 404; owner-only routes stay owner only.
 */
let h: Harness;
let k: ReturnType<typeof conversationKit>;
type Member = { token: string; userId: string };
let owner: Member;
let family: Member;
let stranger: Member;
let pro: Member & { proId: string };

const BOARDS = '/api/v1/boards';
const call = (m: 'get' | 'post' | 'patch' | 'delete', path: string, who: Member = owner) =>
  request(k.server())[m](`${BOARDS}${path}`).set(bearer(who.token));
const overrides = (o: Record<string, boolean>) => h.db.sql`
  INSERT INTO settings (key, value) VALUES ('features.flags', ${JSON.stringify({ overrides: o })}::jsonb)
  ON CONFLICT (key) DO UPDATE SET value = excluded.value`;
const ON = { collections: true, mvx_board_collab: true };

async function board(name: string, who: Member = owner): Promise<string> {
  const res = await call('post', '', who).set('Idempotency-Key', randomUUID()).send({ name });
  return BoardDetail.parse(res.body).id;
}
const phoneOf = async (m: Member) =>
  (await h.db.sql<{ phone: string }[]>`SELECT phone FROM users WHERE id = ${m.userId}`)[0]!.phone;
const invite = (b: string, body: object, who: Member = owner) =>
  call('post', `/${b}/members`, who).send(body);
const memberRows = (b: string) =>
  h.db.sql<{ user_id: string; role: string; status: string }[]>`
    SELECT user_id, role::text, status::text FROM board_members WHERE board_id = ${b}`;

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 12 });
  k = conversationKit(h, '9515');
  owner = await k.homeowner('Asha Iyer', 'homeowner');
  family = await k.homeowner('Ravi Iyer', 'homeowner');
  stranger = await k.homeowner('Dev Khanna', 'homeowner');
  pro = await k.verifiedPro('Studio Kiran');
});

beforeEach(async () => {
  await overrides(ON);
});

afterAll(async () => {
  await overrides({});
  await h?.close();
});

describe('collaborative boards (PT-05)', () => {
  it('every route answers 404 while the switch is off', async () => {
    const b = await board('Off board');
    await overrides({ ...ON, mvx_board_collab: false });
    await call('get', `/${b}/members`).expect(404);
    await invite(b, { phone: await phoneOf(family), role: 'viewer' }).expect(404);
    await call('get', '/invitations', family).expect(404);
    await call('get', '/shared-with-me', family).expect(404);
    await call('get', `/${b}/activity`).expect(404);
    await call('get', `/${b}/as-member`).expect(404);
  });

  it('invite by phone, accept, read as a member, see the activity', async () => {
    const b = await board('Our flat');
    const sent = await invite(b, { phone: await phoneOf(family), role: 'editor' }).expect(200);
    expect(sent.body).toEqual({ status: 'sent' });
    // Invited is not yet a member: the board reads 404, the invitation is listed.
    await call('get', `/${b}/as-member`, family).expect(404);
    const inv = BoardInvitations.parse(
      (await call('get', '/invitations', family).expect(200)).body,
    );
    expect(inv.data.map((i) => [i.board_id, i.role, i.owner_name])).toEqual([
      [b, 'editor', 'Asha Iyer'],
    ]);
    const joined = BoardMembers.parse(
      (await call('post', `/invitations/${b}/accept`, family).expect(200)).body,
    );
    expect(joined.viewer_role).toBe('editor');
    expect(joined.members.map((m) => [m.name, m.role])).toEqual([
      ['Asha Iyer', 'owner'],
      ['Ravi Iyer', 'editor'],
    ]);
    // No phone number travels in any member answer.
    expect(JSON.stringify(joined)).not.toMatch(/\+?91\d{10}|\d{10}/);
    BoardDetail.parse((await call('get', `/${b}/as-member`, family).expect(200)).body);
    const shared = SharedWithMe.parse(
      (await call('get', '/shared-with-me', family).expect(200)).body,
    );
    expect(shared.data.map((s) => s.board_id)).toContain(b);
    const act = BoardActivity.parse((await call('get', `/${b}/activity`, family).expect(200)).body);
    expect(act.data.map((a) => a.kind)).toEqual(['member_joined', 'member_invited']);
    expect(act.data[1]).toMatchObject({ actor_name: 'Asha Iyer', subject_name: 'Ravi Iyer' });
  });

  it('an unknown number, the owner and a blocked member all read "sent" and store nothing', async () => {
    const b = await board('Quiet board');
    await invite(b, { phone: '9000000001', role: 'viewer' }).expect(200, { status: 'sent' });
    await invite(b, { phone: await phoneOf(owner), role: 'viewer' }).expect(200, {
      status: 'sent',
    });
    await h.db
      .sql`INSERT INTO blocks (blocker_user_id, blocked_user_id) VALUES (${stranger.userId}, ${owner.userId})`;
    try {
      await invite(b, { phone: await phoneOf(stranger), role: 'viewer' }).expect(200, {
        status: 'sent',
      });
    } finally {
      await h.db.sql`DELETE FROM blocks WHERE blocker_user_id = ${stranger.userId}`;
    }
    expect(await memberRows(b)).toEqual([]);
    await invite(b, { phone: 'not a phone', role: 'viewer' }).expect(400);
  });

  it('strangers read 404 everywhere; collaborators cannot invite, change roles or remove others', async () => {
    const b = await board('Private one');
    await invite(b, { phone: await phoneOf(family), role: 'viewer' }).expect(200);
    await call('post', `/invitations/${b}/accept`, family).expect(200);
    for (const path of [`/${b}/members`, `/${b}/activity`, `/${b}/as-member`]) {
      await call('get', path, stranger).expect(404);
    }
    await call('post', `/invitations/${b}/accept`, stranger).expect(404);
    await invite(b, { phone: await phoneOf(stranger), role: 'viewer' }, family).expect(404);
    await call('patch', `/${b}/members/${family.userId}`, family)
      .send({ role: 'editor' })
      .expect(404);
    await call('delete', `/${b}/members/${owner.userId}`, family).expect(404);
    // The owner-only board routes are unchanged for a collaborator.
    await call('get', `/${b}`, family).expect(404);
    await call('delete', `/${b}`, family).expect(404);
  });

  it('a professional joins as commenter or editor only; the owner changes roles', async () => {
    const b = await board('With designer');
    await invite(b, { professional_id: pro.proId, role: 'viewer' }).expect(400);
    await invite(b, { professional_id: pro.proId, role: 'commenter' }).expect(200);
    await call('post', `/invitations/${b}/accept`, pro).expect(200);
    const list = BoardMembers.parse((await call('get', `/${b}/members`).expect(200)).body);
    expect(list.members.find((m) => m.user_id === pro.userId)).toMatchObject({
      role: 'commenter',
      is_professional: true,
    });
    await call('patch', `/${b}/members/${pro.userId}`).send({ role: 'viewer' }).expect(400);
    const up = BoardMembers.parse(
      (await call('patch', `/${b}/members/${pro.userId}`).send({ role: 'editor' }).expect(200))
        .body,
    );
    expect(up.members.find((m) => m.user_id === pro.userId)?.role).toBe('editor');
  });

  it('removal takes effect on the next request, and a member may leave', async () => {
    const b = await board('Short stay');
    await invite(b, { phone: await phoneOf(family), role: 'viewer' }).expect(200);
    await call('post', `/invitations/${b}/accept`, family).expect(200);
    await call('get', `/${b}/as-member`, family).expect(200);
    await call('delete', `/${b}/members/${family.userId}`).expect(204);
    await call('get', `/${b}/as-member`, family).expect(404);
    const shared = SharedWithMe.parse(
      (await call('get', '/shared-with-me', family).expect(200)).body,
    );
    expect(shared.data.map((s) => s.board_id)).not.toContain(b);
    // Invited again, joins, then leaves by themselves.
    await invite(b, { phone: await phoneOf(family), role: 'viewer' }).expect(200);
    await call('post', `/invitations/${b}/accept`, family).expect(200);
    await call('delete', `/${b}/members/${family.userId}`, family).expect(204);
    await call('get', `/${b}/as-member`, family).expect(404);
  });

  it('at most 8 people including the owner', async () => {
    const b = await board('Big family');
    for (const who of ['Anu', 'Bina', 'Chetan', 'Diya', 'Esha', 'Farhan', 'Gita']) {
      const m = await k.homeowner(`${who} Cousin`, 'homeowner');
      await invite(b, { phone: await phoneOf(m), role: 'viewer' }).expect(200);
    }
    expect(await memberRows(b)).toHaveLength(7);
    const ninth = await k.homeowner('Cousin nine', 'homeowner');
    await invite(b, { phone: await phoneOf(ninth), role: 'viewer' }).expect(409);
    expect(await memberRows(b)).toHaveLength(7);
  });

  it('turning the switch off is owner-only again, and the member rows stay', async () => {
    const b = await board('Rollback');
    await invite(b, { phone: await phoneOf(family), role: 'editor' }).expect(200);
    await call('post', `/invitations/${b}/accept`, family).expect(200);
    await overrides({ ...ON, mvx_board_collab: false });
    await call('get', `/${b}/as-member`, family).expect(404);
    await call('get', `/${b}`).expect(200);
    expect(await memberRows(b)).toHaveLength(1);
  });
});

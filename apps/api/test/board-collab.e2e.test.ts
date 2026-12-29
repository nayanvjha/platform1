import { randomUUID } from 'node:crypto';
import {
  BoardActivity,
  BoardAddedBy,
  BoardComment,
  BoardComments,
  BoardInviteLink,
  BoardPrivacyState,
  BoardDetail,
  BoardInvitations,
  BoardMembers,
  SharedWithMe,
} from '@tatva/contracts';
import { connectAs } from '@tatva/db/testing';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { conversationKit } from './conversations';
import { createHarness, type Harness } from './harness';
import { bearer } from './member';
import { ADMIN_ORIGIN, staffSession } from './staff-session';
import { setWebSignin, webGet, webSignIn, webWrite } from './web-member';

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
const call = (m: 'get' | 'post' | 'patch' | 'put' | 'delete', path: string, who: Member = owner) =>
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
/** Everyone on a board, and every invitation still waiting for a number. */
const memberRows = (b: string) =>
  h.db.sql<{ user_id: string; role: string; status: string }[]>`
    SELECT user_id, role::text, status::text FROM board_members WHERE board_id = ${b}
    UNION ALL
    SELECT id, role::text, 'invited' FROM board_number_invites WHERE board_id = ${b}`;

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

  it('an invitation notifies the invited member in the app and by push on Android and iPhone', async () => {
    const b = await board('Push board');
    let seq = 0;
    const register = (platform: 'android' | 'ios') =>
      request(k.server())
        .post('/api/v1/me/devices')
        .set(bearer(family.token))
        .send({
          installation_id: `install-board-${Date.now()}-${seq++}`,
          platform,
          push_token: `ExponentPushToken[board-${platform}-${Date.now()}]`,
          os_permission: 'granted',
          app_version: '0.4.0',
          build_number: null,
          os_version: null,
          locale: null,
        })
        .expect(201);
    await register('android');
    await register('ios');
    await invite(b, { phone: await phoneOf(family), role: 'viewer' }).expect(200);
    // A repeat invitation does not notify twice; a number with no account notifies nobody.
    await invite(b, { phone: await phoneOf(family), role: 'viewer' }).expect(200);
    await invite(b, { phone: '+919000011122', role: 'viewer' }).expect(200);
    const notes = await h.db.sql<{ id: string; title: string; deep_link: string }[]>`
      SELECT id, title, deep_link FROM notifications
       WHERE user_id = ${family.userId} AND event_code = 'NTF-65' AND entity_id = ${b}`;
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatchObject({
      title: 'Asha invited you to a board',
      deep_link: '/boards/invitations',
    });
    const rows = await h.db.sql<{ platform: string; push_title: string; status: string }[]>`
      SELECT dv.platform::text AS platform, d.push_title, d.status::text AS status
        FROM notification_deliveries d JOIN devices dv ON dv.id = d.device_id
       WHERE d.notification_id = ${notes[0]!.id} AND d.channel = 'push' ORDER BY dv.platform`;
    expect(rows.map((r) => [r.platform, r.push_title, r.status])).toEqual([
      ['android', 'You were invited to a board', 'queued'],
      ['ios', 'You were invited to a board', 'queued'],
    ]);
    // The push never names the board or the owner.
    expect(JSON.stringify(rows)).not.toMatch(/Push board|Asha/);
    // Leave no open invitation behind for the later tests.
    for (const row of await memberRows(b))
      await call('delete', `/${b}/members/${row.user_id}`).expect(204);
  });

  it('inviting again after a removal notifies again; Invite only stops a live link', async () => {
    const b = await board('Again board');
    const phone = await phoneOf(family);
    const count = async () =>
      (
        await h.db.sql<{ n: number }[]>`
          SELECT count(*)::int AS n FROM notifications
           WHERE user_id = ${family.userId} AND event_code = 'NTF-65' AND entity_id = ${b}`
      )[0]!.n;
    await invite(b, { phone, role: 'viewer' }).expect(200);
    const notice = async () =>
      (
        await h.db.sql<{ body: string | null; seen: boolean }[]>`
          SELECT body, read_at IS NOT NULL AS seen FROM notifications
           WHERE user_id = ${family.userId} AND event_code = 'NTF-65' AND entity_id = ${b}`
      )[0];
    expect(await notice()).toEqual({ body: 'Open Boards to accept or decline.', seen: false });
    await call('post', `/invitations/${b}/accept`, family).expect(200);
    // Answered: the notice is read and stops asking.
    expect(await notice()).toEqual({ body: null, seen: true });
    await call('delete', `/${b}/members/${family.userId}`).expect(204);
    await new Promise((r) => setTimeout(r, 15));
    await invite(b, { phone, role: 'viewer' }).expect(200);
    expect(await count()).toBe(2);
    // A live link, then "Invite only": the link stops working.
    const link = BoardInviteLink.parse((await call('post', `/${b}/invite-link`).expect(200)).body);
    await call('put', `/${b}/privacy`).send({ privacy: 'collaborative' }).expect(200);
    await request(k.server())
      .post(`${BOARDS}/invite-links/join`)
      .set(bearer(stranger.token))
      .send({ token: link.token })
      .expect(404);
    for (const row of await memberRows(b))
      await call('delete', `/${b}/members/${row.user_id}`).expect(204);
  });

  it('the web session cookie reaches the board routes the web page calls', async () => {
    await setWebSignin(h, true);
    const web = await webSignIn(h, '9715500123');
    await webGet(h, web, '/api/v1/boards/invitations').expect(200);
    await webGet(h, web, '/api/v1/boards/shared-with-me').expect(200);
    const made = await webWrite(h, web, 'post', '/api/v1/boards')
      .set('Idempotency-Key', randomUUID())
      .send({ name: 'Web board' })
      .expect(201);
    const id = BoardDetail.parse(made.body).id;
    await webGet(h, web, `/api/v1/boards/${id}/as-member`).expect(200);
    await webGet(h, web, `/api/v1/boards/${id}/members`).expect(200);
  });

  it('invite by phone, accept, read as a member, see the activity', async () => {
    const b = await board('Our flat');
    const sent = await invite(b, { phone: await phoneOf(family), role: 'editor' }).expect(200);
    expect(sent.body).toEqual({ status: 'sent' });
    // The owner typed a number: whose it is stays unsaid until they join.
    const asked = BoardMembers.parse((await call('get', `/${b}/members`).expect(200)).body);
    expect(asked.members.map((m) => [m.name, m.status])).toEqual([
      ['Asha Iyer', 'active'],
      [`Number ending ${(await phoneOf(family)).slice(-4)}`, 'invited'],
    ]);
    const early = BoardActivity.parse((await call('get', `/${b}/activity`).expect(200)).body);
    expect(early.data[0]).toMatchObject({ kind: 'member_invited', subject_name: null });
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
    // No phone number travels in any member answer. Check the members' real
    // numbers (a bare \d{10} also matches digit runs inside UUIDs, which made
    // this test fail at random), plus any standalone ten-digit run.
    const answer = JSON.stringify(joined);
    for (const m of [owner, family]) {
      const p = await phoneOf(m);
      expect(answer).not.toContain(p);
      expect(answer).not.toContain(p.replace(/^\+91/, ''));
    }
    expect(answer).not.toMatch(/(?<![0-9a-f-])\+?(?:91)?\d{10}(?![0-9a-f-])/i);
    BoardDetail.parse((await call('get', `/${b}/as-member`, family).expect(200)).body);
    const shared = SharedWithMe.parse(
      (await call('get', '/shared-with-me', family).expect(200)).body,
    );
    expect(shared.data.map((s) => s.board_id)).toContain(b);
    const act = BoardActivity.parse((await call('get', `/${b}/activity`, family).expect(200)).body);
    expect(act.data.map((a) => a.kind)).toEqual(['member_joined', 'member_invited']);
    expect(act.data[1]).toMatchObject({ actor_name: 'Asha Iyer', subject_name: 'Ravi Iyer' });
  });

  it('every number reads the same to the owner, with an account, without one or blocked', async () => {
    const b = await board('Quiet board');
    await call('put', `/${b}/privacy`).send({ privacy: 'private' }).expect(200);
    await invite(b, { phone: await phoneOf(owner), role: 'viewer' }).expect(200, {
      status: 'sent',
    });
    const read = async () => {
      const m = BoardMembers.parse((await call('get', `/${b}/members`).expect(200)).body);
      const a = BoardActivity.parse((await call('get', `/${b}/activity`).expect(200)).body);
      return {
        people: m.members.slice(1).map(({ user_id: _id, ...x }) => x),
        ids: m.members.slice(1).map((x) => x.user_id),
        lines: a.data.map((l) => [l.kind, l.subject_name]),
      };
    };
    expect((await read()).people).toEqual([]);
    await invite(b, { phone: 'not a phone', role: 'viewer' }).expect(400);
    const waiting = (phone: string) => ({
      name: `Number ending ${phone.slice(-4)}`,
      role: 'viewer',
      status: 'invited',
      is_professional: false,
    });
    await h.db
      .sql`INSERT INTO blocks (blocker_user_id, blocked_user_id) VALUES (${stranger.userId}, ${owner.userId})`;
    try {
      const numbers = ['9000000001', await phoneOf(family), await phoneOf(stranger)];
      for (const phone of [...numbers, ...numbers])
        await invite(b, { phone, role: 'viewer' }).expect(200, { status: 'sent' });
      const seen = await read();
      expect(seen.people).toEqual(numbers.map(waiting));
      expect(seen.lines).toEqual(numbers.map(() => ['member_invited', null]));
      // No account's id is given away before it joins.
      expect(seen.ids).not.toContain(family.userId);
      expect(seen.ids).not.toContain(stranger.userId);
      const asked = async (who: Member) =>
        BoardInvitations.parse((await call('get', '/invitations', who).expect(200)).body).data.map(
          (i) => i.board_id,
        );
      expect(await asked(family)).toContain(b);
      expect(await asked(stranger)).not.toContain(b);
      await call('post', `/invitations/${b}/accept`, stranger).expect(404);
      // The owner changes or takes back an invitation from the row the list shows.
      await call('patch', `/${b}/members/${seen.ids[1]}`).send({ role: 'editor' }).expect(200);
      await call('delete', `/${b}/members/${seen.ids[0]}`).expect(204);
      await call('delete', `/${b}/members/${seen.ids[0]}`).expect(404);
      await call('post', `/invitations/${b}/accept`, family).expect(200);
      expect((await read()).people).toEqual([
        waiting(numbers[2]!),
        { ...waiting(numbers[1]!), name: 'Ravi Iyer', role: 'editor', status: 'active' },
      ]);
    } finally {
      await h.db.sql`DELETE FROM blocks WHERE blocker_user_id = ${stranger.userId}`;
    }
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

  it('an invited person may decline; the board reads "invite only" while anyone is on it', async () => {
    const b = await board('Not for me');
    const privacy = async () =>
      BoardPrivacyState.parse((await call('get', `/${b}/privacy`).expect(200)).body).privacy;
    expect(await privacy()).toBe('private');
    await invite(b, { phone: await phoneOf(family), role: 'viewer' }).expect(200);
    expect(await privacy()).toBe('collaborative');
    // Asking for private with someone invited does not hide them.
    const asked = await call('put', `/${b}/privacy`).send({ privacy: 'private' }).expect(200);
    expect(BoardPrivacyState.parse(asked.body).privacy).toBe('collaborative');
    await call('delete', `/${b}/members/${family.userId}`, stranger).expect(404);
    await call('delete', `/${b}/members/${family.userId}`, family).expect(204);
    expect(await memberRows(b)).toHaveLength(0);
    expect(await privacy()).toBe('private');
    await call('post', `/invitations/${b}/accept`, family).expect(404);
    const lines = await call('get', `/${b}/activity`).expect(200);
    expect(BoardActivity.parse(lines.body).data.map((a) => a.kind)).toEqual(['member_invited']);
  });

  it('a block with the owner, either way, closes the whole board while it stands, and tells nobody', async () => {
    const b = await board('Closed by a block');
    await invite(b, { phone: await phoneOf(family), role: 'editor' }).expect(200);
    await call('post', `/invitations/${b}/accept`, family).expect(200);
    const waiting = await board('Never answered');
    await invite(waiting, { phone: await phoneOf(family), role: 'viewer' }).expect(200);
    const ids = async (path: string) =>
      (
        (await call('get', path, family).expect(200)).body as { data: { board_id: string }[] }
      ).data.map((r) => r.board_id);
    const lines = async () =>
      (await h.db.sql`SELECT 1 FROM board_activity WHERE board_id = ${b}`).length;
    const before = await lines();
    for (const [from, to] of [
      [owner, family],
      [family, owner],
    ] as const) {
      await h.db
        .sql`INSERT INTO blocks (blocker_user_id, blocked_user_id) VALUES (${from.userId}, ${to.userId})`;
      try {
        for (const path of ['as-member', 'members', 'activity', 'added-by', 'privacy', 'comments'])
          await call('get', `/${b}/${path}`, family).expect(404);
        await call('post', `/${b}/member-items`, family)
          .set('Idempotency-Key', randomUUID())
          .send({ kind: 'note', note_text: 'Hello' })
          .expect(404);
        expect(await ids('/shared-with-me')).not.toContain(b);
        expect(await ids('/invitations')).not.toContain(waiting);
        await call('post', `/invitations/${waiting}/accept`, family).expect(404);
        await call('get', `/${b}/members`).expect(200);
      } finally {
        await h.db.sql`DELETE FROM blocks WHERE blocker_user_id = ${from.userId}`;
      }
    }
    expect(await lines()).toBe(before);
    expect(await ids('/shared-with-me')).toContain(b);
    expect(await ids('/invitations')).toContain(waiting);
    await call('get', `/${b}/as-member`, family).expect(200);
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

describe('collaborative boards, part 2 (PT-05)', () => {
  const addAsMember = (b: string, body: object, who: Member) =>
    call('post', `/${b}/member-items`, who).set('Idempotency-Key', randomUUID()).send(body);

  async function withMember(role: string): Promise<string> {
    const b = await board(`Shared ${role}`);
    await invite(b, { phone: await phoneOf(family), role }).expect(200);
    await call('post', `/invitations/${b}/accept`, family).expect(200);
    return b;
  }

  it('an editor adds and removes their own items; the owner sees "Added by" and the activity', async () => {
    const b = await withMember('editor');
    const res = await addAsMember(b, { kind: 'note', note_text: 'Warm lamp' }, family).expect(201);
    const itemId = (res.body as { item: { id: string } }).item.id;
    const by = BoardAddedBy.parse((await call('get', `/${b}/added-by`).expect(200)).body);
    expect(by.items).toEqual([{ item_id: itemId, name: 'Ravi Iyer', mine: false }]);
    const byFamily = BoardAddedBy.parse(
      (await call('get', `/${b}/added-by`, family).expect(200)).body,
    );
    expect(byFamily.items.map((i) => i.mine)).toEqual([true]);
    const act = BoardActivity.parse((await call('get', `/${b}/activity`).expect(200)).body);
    expect(act.data[0]).toMatchObject({ kind: 'items_added', actor_name: 'Ravi Iyer', count: 1 });
    // The owner's own item cannot be removed by the editor.
    const ownerItem = (
      (
        await call('post', `/${b}/items`).set('Idempotency-Key', randomUUID()).send({
          kind: 'note',
          note_text: 'Owner note',
        })
      ).body as { item: { id: string } }
    ).item.id;
    await call('delete', `/${b}/member-items/${ownerItem}`, family).expect(404);
    await call('delete', `/${b}/member-items/${itemId}`, family).expect(204);
  });

  it('"Recent" joins adds made together and names the section, for apps that read it (FR-8)', async () => {
    await overrides({ ...ON, smc_board_sections: true, mvx_save_v2: true });
    const b = await withMember('editor');
    const ids: string[] = [];
    for (const text of ['Open shelves', 'Brass tap', 'Terrazzo']) {
      const res = await addAsMember(b, { kind: 'note', note_text: text }, family).expect(201);
      ids.push((res.body as { item: { id: string } }).item.id);
    }
    const read = async (feature?: string) => {
      const req = call('get', `/${b}/activity`);
      if (feature) void req.set('x-tatva-client-features', feature);
      return BoardActivity.parse((await req.expect(200)).body).data.filter(
        (a) => a.kind === 'items_added',
      );
    };
    expect((await read('board_activity')).map((a) => [a.count, a.section_name, a.ideas])).toEqual([
      [3, null, false],
    ]);
    for (const item_id of ids.slice(0, 2))
      await call('post', `/${b}/sections/file-item`, family)
        .send({ item_id, room_type: 'kitchen' })
        .expect(200);
    expect((await read('board_activity')).map((a) => [a.count, a.section_name])).toEqual([
      [1, null],
      [2, 'Kitchen'],
    ]);
    // An installed app parses a line strictly: it meets no new key.
    for (const a of await read()) expect(Object.keys(a)).not.toContain('section_name');
    // The line follows a new name, and keeps the last one when the section goes.
    const [s] = await h.db.sql<
      { id: string }[]
    >`SELECT id FROM board_sections WHERE board_id = ${b}`;
    await call('patch', `/${b}/sections/${s!.id}`).send({ name: 'Wet kitchen' }).expect(200);
    expect((await read('board_activity'))[1]!.section_name).toBe('Wet kitchen');
    await call('delete', `/${b}/sections/${s!.id}`).expect(200);
    expect((await read('board_activity'))[1]!.section_name).toBe('Kitchen');
  });

  it('a viewer or commenter reads 403 on a write; a stranger 404', async () => {
    const b = await withMember('viewer');
    await addAsMember(b, { kind: 'note', note_text: 'Hello' }, family).expect(403);
    await call('patch', `/${b}/members/${family.userId}`).send({ role: 'commenter' }).expect(200);
    await addAsMember(b, { kind: 'note', note_text: 'Hello' }, family).expect(403);
    await addAsMember(b, { kind: 'note', note_text: 'Hello' }, stranger).expect(404);
    // Downgraded from editor: the next add fails.
    await call('patch', `/${b}/members/${family.userId}`).send({ role: 'editor' }).expect(200);
    await addAsMember(b, { kind: 'note', note_text: 'Now allowed' }, family).expect(201);
    await call('patch', `/${b}/members/${family.userId}`).send({ role: 'viewer' }).expect(200);
    await addAsMember(b, { kind: 'note', note_text: 'Not now' }, family).expect(403);
  });

  it('a 7-day view-only link: join, revoke, expiry, and privacy words', async () => {
    const b = await board('Link board');
    const link = BoardInviteLink.parse((await call('post', `/${b}/invite-link`).expect(200)).body);
    const days = (Date.parse(link.expires_at) - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(6.9);
    expect(days).toBeLessThanOrEqual(7.01);
    const state = BoardPrivacyState.parse((await call('get', `/${b}/privacy`).expect(200)).body);
    expect(state.privacy).toBe('link');
    const joined = await call('post', '/invite-links/join', stranger)
      .send({ token: link.token })
      .expect(200);
    expect(joined.body).toEqual({ board_id: b, role: 'viewer' });
    await call('get', `/${b}/as-member`, stranger).expect(200);
    // Revoked: the same token is an unknown one.
    await call('delete', `/${b}/invite-link`).expect(200);
    await call('post', '/invite-links/join', family).send({ token: link.token }).expect(404);
    // Expired: a new link moved past its date.
    const again = BoardInviteLink.parse((await call('post', `/${b}/invite-link`).expect(200)).body);
    await h.db.sql`UPDATE board_invite_links SET created_at = now() - interval '8 days',
                     expires_at = now() - interval '1 day' WHERE board_id = ${b} AND revoked_at IS NULL`;
    await call('post', '/invite-links/join', family).send({ token: again.token }).expect(404);
    await call('post', '/invite-links/join', family)
      .send({ token: 'x'.repeat(43) })
      .expect(404);
  });

  it('a stranger reads 404 on the link, the privacy words and the member items (QA-08)', async () => {
    const b = await withMember('editor');
    const res = await addAsMember(b, { kind: 'note', note_text: 'Warm lamp' }, family).expect(201);
    const itemId = (res.body as { item: { id: string } }).item.id;
    await call('post', `/${b}/invite-link`, stranger).expect(404);
    await call('delete', `/${b}/invite-link`, stranger).expect(404);
    await call('get', `/${b}/privacy`, stranger).expect(404);
    await call('put', `/${b}/privacy`, stranger).send({ privacy: 'private' }).expect(404);
    await call('get', `/${b}/added-by`, stranger).expect(404);
    await call('delete', `/${b}/member-items/${itemId}`, stranger).expect(404);
    await call('delete', `/${b}/member-items/${itemId}`, family).expect(204);
  });

  it('public is refused before PT-08; private stops the link', async () => {
    const b = await board('Privacy board');
    await call('put', `/${b}/privacy`).send({ privacy: 'public' }).expect(422);
    const link = BoardInviteLink.parse((await call('post', `/${b}/invite-link`).expect(200)).body);
    const state = BoardPrivacyState.parse(
      (await call('put', `/${b}/privacy`).send({ privacy: 'private' }).expect(200)).body,
    );
    expect(state).toMatchObject({ privacy: 'private', link_expires_at: null });
    await call('post', '/invite-links/join', family).send({ token: link.token }).expect(404);
    const [n] = await h.db.sql<{ n: number }[]>`
      SELECT count(*)::int AS n FROM boards WHERE privacy = 'public'`;
    expect(n!.n).toBe(0);
  });
});

describe('comments on a shared board (PT-05, "Can comment")', () => {
  const read = async (b: string, who: Member = owner, q = '') =>
    BoardComments.parse((await call('get', `/${b}/comments${q}`, who).expect(200)).body);
  const say = (b: string, body: object, who: Member = owner) =>
    call('post', `/${b}/comments`, who).send(body);
  const saying = async (b: string, body: object, who: Member = owner) =>
    BoardComment.parse((await say(b, body, who).expect(201)).body);
  const bodies = (l: { data: { body: string }[] }) => l.data.map((c) => c.body);
  const join = async (b: string, who: Member, role: string) => {
    await invite(b, { phone: await phoneOf(who), role }).expect(200);
    await call('post', `/invitations/${b}/accept`, who).expect(200);
  };
  const setRole = (b: string, who: Member, role: string) =>
    call('patch', `/${b}/members/${who.userId}`).send({ role }).expect(200);
  const note = async (b: string) => {
    const [i] = await h.db.sql<{ id: string }[]>`
      INSERT INTO board_items (board_id, kind, note_text, added_by_user_id)
      VALUES (${b}, 'note', 'Brass handles', ${owner.userId}) RETURNING id`;
    return i!.id;
  };
  // The hourly limit counts what is kept; each test starts with none.
  beforeEach(async () => {
    await h.db.sql`DELETE FROM board_comments`;
  });

  it('every comment route answers 404 while the switch is off', async () => {
    const b = await board('Quiet board');
    const c = await saying(b, { body: 'Hello' });
    await overrides({ ...ON, mvx_board_collab: false });
    await call('get', `/${b}/comments`).expect(404);
    await say(b, { body: 'Hello again' }).expect(404);
    await call('delete', `/${b}/comments/${c.id}`).expect(404);
  });

  it('the owner, an editor and a commenter comment, on the board or one item; a viewer only reads', async () => {
    const b = await board('Talk board');
    const item = await note(b);
    await join(b, family, 'commenter');
    const first = await saying(b, { body: '  यह रंग अच्छा है  ', item_id: item }, family);
    expect(first).toMatchObject({
      body: 'यह रंग अच्छा है',
      item_id: item,
      on_item: true,
      author_name: 'Ravi Iyer',
      mine: true,
      can_delete: true,
    });
    await saying(b, { body: 'I agree' });
    await setRole(b, family, 'editor');
    await saying(b, { body: 'Shall we order?' }, family);

    await setRole(b, family, 'viewer');
    const seen = await read(b, family);
    expect(seen.can_comment).toBe(false);
    expect(bodies(seen)).toEqual(['Shall we order?', 'I agree', 'यह रंग अच्छा है']);
    const res = await say(b, { body: 'Let me in' }, family).expect(403);
    expect((res.body as { error: { code: string } }).error.code).toBe('FORBIDDEN');
    expect((await read(b)).can_comment).toBe(true);
    // The item goes; what was said about it stays, without a way to it.
    await h.db.sql`DELETE FROM board_items WHERE id = ${item}`;
    expect((await read(b)).data.at(-1)).toMatchObject({ item_id: null, on_item: true });
  });

  it('someone who joined by the link is a viewer: no comment', async () => {
    const b = await board('Link talk');
    const link = BoardInviteLink.parse((await call('post', `/${b}/invite-link`).expect(200)).body);
    await call('post', '/invite-links/join', family).send({ token: link.token }).expect(200);
    expect((await read(b, family)).can_comment).toBe(false);
    await say(b, { body: 'Hello' }, family).expect(403);
  });

  it('a stranger, an unanswered invitation and a removed member read the same 404', async () => {
    const b = await board('Closed talk');
    const mine = await saying(b, { body: 'Only us' });
    const shut = async (who: Member) => {
      for (const res of [
        await call('get', `/${b}/comments`, who),
        await say(b, { body: 'Hello' }, who),
        await call('delete', `/${b}/comments/${mine.id}`, who),
      ]) {
        expect(res.status).toBe(404);
        expect((res.body as { error: { code: string } }).error.code).toBe('BOARD_NOT_FOUND');
      }
    };
    await shut(stranger);
    await invite(b, { phone: await phoneOf(family), role: 'commenter' }).expect(200);
    await shut(family);
    await call('post', `/invitations/${b}/accept`, family).expect(200);
    const theirs = await saying(b, { body: 'Hi' }, family);
    await call('delete', `/${b}/members/${family.userId}`).expect(204);
    await shut(family);
    await call('delete', `/${b}/comments/${theirs.id}`, family).expect(404);
  });

  it('a person deletes their own, also once a viewer; the owner any, audited; nobody else', async () => {
    const b = await board('Tidy board');
    await join(b, family, 'commenter');
    await join(b, stranger, 'editor');
    const owners = await saying(b, { body: 'From the owner' });
    const familys = await saying(b, { body: 'From family' }, family);
    const second = await saying(b, { body: 'Family again' }, family);
    expect((await read(b, stranger)).data.map((c) => c.can_delete)).toEqual([false, false, false]);
    await call('delete', `/${b}/comments/${familys.id}`, stranger).expect(404);
    await call('delete', `/${b}/comments/${owners.id}`, family).expect(404);
    // Not through another board either.
    const other = await board('Other board');
    await call('delete', `/${other}/comments/${familys.id}`).expect(404);
    await setRole(b, family, 'viewer');
    await call('delete', `/${b}/comments/${familys.id}`, family).expect(204);
    await call('delete', `/${b}/comments/${second.id}`).expect(204);
    await call('delete', `/${b}/comments/${second.id}`).expect(404);
    expect(bodies(await read(b))).toEqual(['From the owner']);
    const rows = await h.db.sql<{ body: string | null }[]>`
      SELECT body FROM board_comments WHERE id IN (${familys.id}, ${second.id})`;
    expect(rows.map((r) => r.body)).toEqual([null, null]);
    const audits = await h.db.sql<{ after: unknown }[]>`
      SELECT after FROM audit_log WHERE entity_id = ${b} AND action = 'board.comment_removed'`;
    expect(audits).toEqual([{ after: { comment_id: second.id } }]);
  });

  it('two members who blocked each other never read each other; a block with the owner closes it, both ways', async () => {
    const b = await board('Blocked talk');
    await join(b, family, 'commenter');
    await join(b, stranger, 'commenter');
    await saying(b, { body: 'From family' }, family);
    await saying(b, { body: 'From Dev' }, stranger);
    const blocked = async (from: Member, to: Member, check: () => Promise<void>) => {
      await h.db
        .sql`INSERT INTO blocks (blocker_user_id, blocked_user_id) VALUES (${from.userId}, ${to.userId})`;
      try {
        await check();
      } finally {
        await h.db.sql`DELETE FROM blocks WHERE blocker_user_id = ${from.userId}`;
      }
    };
    for (const [from, to] of [
      [family, stranger],
      [stranger, family],
    ] as const)
      await blocked(from, to, async () => {
        expect(bodies(await read(b, family))).toEqual(['From family']);
        expect(bodies(await read(b, stranger))).toEqual(['From Dev']);
        expect(bodies(await read(b))).toEqual(['From Dev', 'From family']);
      });
    for (const [from, to] of [
      [owner, family],
      [family, owner],
    ] as const)
      await blocked(from, to, async () => {
        await call('get', `/${b}/comments`, family).expect(404);
        await say(b, { body: 'Hello' }, family).expect(404);
        expect(bodies(await read(b))).toEqual(['From Dev']);
      });
    expect(bodies(await read(b, family))).toEqual(['From Dev', 'From family']);
  });

  it('a comment is reported, held, hidden for good or given back by staff, and its writer told', async () => {
    const b = await board('Reported talk');
    await join(b, family, 'commenter');
    await join(b, stranger, 'viewer');
    const c = await saying(b, { body: 'My neighbour lives at number 12' }, family);
    const other = await saying(b, { body: 'Fine words' }, family);
    const report = (who: Member, id: string, reason: string) =>
      request(k.server())
        .post('/api/v1/reports')
        .set(bearer(who.token))
        .set('Idempotency-Key', randomUUID())
        .send({ target_type: 'board_comment', target_id: id, reason });
    await report(family, c.id, 'spam').expect(422);
    await report(pro, c.id, 'spam').expect(404);
    await report(owner, randomUUID(), 'spam').expect(404);
    // One ordinary report only waits for staff; a privacy report holds the comment at once.
    const plain = (await report(stranger, other.id, 'spam').expect(201)).body as {
      report_id: string;
    };
    expect(bodies(await read(b))).toEqual(['Fine words', 'My neighbour lives at number 12']);
    const [on] = await h.db.sql<{ value: { overrides: Record<string, boolean> } }[]>`
      SELECT value FROM settings WHERE key = 'features.flags'`;
    await h.db
      .sql`INSERT INTO settings (key, value) VALUES ('features.mvx_moderation_v2', '{"enabled":true}'::jsonb)
                   ON CONFLICT (key) DO UPDATE SET value = excluded.value`;
    await overrides({ ...on!.value.overrides, mvx_moderation_v2: true });
    const { report_id: held } = (await report(owner, c.id, 'privacy').expect(201)).body as {
      report_id: string;
    };
    expect(bodies(await read(b))).toEqual(['Fine words']);
    // PT-10 FR-3: the stranger reported 'Fine words', so it has left their list too.
    expect(bodies(await read(b, stranger))).toEqual([]);
    expect(bodies(await read(b, family))).toHaveLength(2);
    const told = () => h.db.sql<{ title: string; body: string | null }[]>`
      SELECT title, body FROM notifications
       WHERE user_id = ${family.userId} AND event_code = 'NTF-33' ORDER BY created_at`;
    expect(await told()).toHaveLength(1);

    const ops = await staffSession(h, 'ops-board-comment@tatva.test', 'ops');
    const seen = await request(k.server())
      .get(`/api/v1/admin/reports/${held}`)
      .set('Cookie', ops)
      .set('X-Access-Reason', 'Report%20review')
      .expect(200);
    expect(JSON.stringify(seen.body)).toContain('My neighbour lives at number 12');
    const decide = (id: string, body: object) =>
      request(k.server())
        .post(`/api/v1/admin/reports/${id}/decision`)
        .set('Cookie', ops)
        .set('Origin', ADMIN_ORIGIN)
        .set('X-Action-Reason', encodeURIComponent('Checked the report'))
        .send(body);
    await decide(held, { action: 'dismiss', reason_code: 'no_violation', note: 'Fine' }).expect(
      200,
    );
    expect(bodies(await read(b))).toHaveLength(2);
    await decide(plain.report_id, { action: 'hide', reason_code: 'spam', note: 'Spam' }).expect(
      200,
    );
    expect(bodies(await read(b))).toEqual(['My neighbour lives at number 12']);
    const notices = await told();
    expect(notices).toHaveLength(2);
    expect(JSON.stringify(notices)).not.toMatch(/number 12|Fine words|Reported talk/);
    expect(notices[1]!.title).toMatch(/^A comment you wrote was hidden\./);

    // The staff role holds and restores; it never edits the words (0406).
    const admin = connectAs(h.db.url, 'tatva_admin');
    try {
      await admin`UPDATE board_comments SET hidden_at = NULL WHERE id = ${other.id}`;
      await expect(
        admin`UPDATE board_comments SET body = 'Changed' WHERE id = ${other.id}`,
      ).rejects.toThrow(/permission denied/);
    } finally {
      await admin.end();
    }
  });

  it('the writer of a comment can be blocked from it, without their id being shown', async () => {
    const b = await board('Blocked from a comment');
    await join(b, family, 'commenter');
    const c = await saying(b, { body: 'Hello all' }, family);
    const block = (who: Member) =>
      request(k.server())
        .post('/api/v1/blocks')
        .set(bearer(who.token))
        .send({ board_comment_id: c.id });
    await block(pro).expect(404);
    await block(family).expect(422);
    try {
      await block(owner).expect(201);
      expect(bodies(await read(b))).toEqual([]);
      await call('get', `/${b}/as-member`, family).expect(404);
    } finally {
      await h.db.sql`DELETE FROM blocks WHERE blocker_user_id = ${owner.userId}`;
    }
  });

  it('refuses too long, empty, screened words, an item of another board, and the 31st in an hour', async () => {
    const b = await board('Rules board');
    await saying(b, { body: 'क'.repeat(1000) });
    await say(b, { body: 'x'.repeat(1001) }).expect(400);
    await say(b, { body: '   ' }).expect(400);
    const elsewhere = await note(await board('Elsewhere'));
    await say(b, { body: 'On what?', item_id: elsewhere }).expect(404);
    await h.db.sql`INSERT INTO board_comments (board_id, author_user_id, body)
                   SELECT ${b}, ${owner.userId}, 'n' FROM generate_series(1, 29)`;
    await say(b, { body: 'One more' }).expect(429);
  });

  it('pages newest first with nothing repeated, and a deleted comment still marks the place', async () => {
    const b = await board('Long talk');
    await h.db.sql`
      INSERT INTO board_comments (board_id, author_user_id, body, created_at)
      SELECT ${b}, ${owner.userId}, 'c' || n, now() - interval '2 hours' + n * interval '1 second'
        FROM generate_series(1, 53) n`;
    const one = await read(b);
    expect(one.data).toHaveLength(50);
    expect(one.data[0]!.body).toBe('c53');
    await call('delete', `/${b}/comments/${one.next_before!}`).expect(204);
    const two = await read(b, owner, `?before=${one.next_before!}`);
    expect(bodies(two)).toEqual(['c3', 'c2', 'c1']);
    expect(two.next_before).toBeNull();
  });

  it('answers each role on each route as the role table says (AC-1, 40 cells)', async () => {
    const b = await board('Role table');
    const editor = await k.homeowner('Esha Iyer', 'homeowner');
    const commenter = await k.homeowner('Charu Iyer', 'homeowner');
    for (const [who, role] of [
      [editor, 'editor'],
      [commenter, 'commenter'],
      [family, 'viewer'],
    ] as const)
      await h.db.sql`
        INSERT INTO board_members (board_id, user_id, role, status, invited_by, accepted_at)
        VALUES (${b}, ${who.userId}, ${role}, 'active', ${owner.userId}, now())`;
    const add = (who: Member) =>
      call('post', `/${b}/member-items`, who)
        .set('Idempotency-Key', randomUUID())
        .send({ kind: 'note', note_text: 'Warm lamp' });
    const seed = (await add(owner).expect(201)).body as { item: { id: string } };
    const itemId = seed.item.id;
    const phone = '+919000011133';
    const routes: [string, (who: Member) => PromiseLike<{ status: number }>, string][] = [
      ['see the board', (w) => call('get', `/${b}/as-member`, w), 'oecv'],
      ['see the members', (w) => call('get', `/${b}/members`, w), 'oecv'],
      ['see the activity', (w) => call('get', `/${b}/activity`, w), 'oecv'],
      ['read comments', (w) => call('get', `/${b}/comments`, w), 'oecv'],
      [
        'comment',
        (w) => call('post', `/${b}/comments`, w).send({ item_id: itemId, body: 'A note' }),
        'oec',
      ],
      ['add an item', (w) => add(w), 'oe'],
      ['invite', (w) => invite(b, { phone, role: 'viewer' }, w), 'o'],
      [
        'change a role',
        (w) => call('patch', `/${b}/members/${family.userId}`, w).send({ role: 'viewer' }),
        'o',
      ],
      ['make a link', (w) => call('post', `/${b}/invite-link`, w), 'o'],
      [
        'change privacy',
        (w) => call('put', `/${b}/privacy`, w).send({ privacy: 'collaborative' }),
        'o',
      ],
    ];
    const people = [
      ['o', owner],
      ['e', editor],
      ['c', commenter],
      ['v', family],
    ] as const;
    const wrong: string[] = [];
    let cells = 0;
    for (const [name, go, may] of routes)
      for (const [role, who] of people) {
        const { status } = await go(who);
        cells += 1;
        const ok = may.includes(role) ? status < 300 : status === 403 || status === 404;
        if (!ok) wrong.push(`${name} as ${role}: ${status}`);
      }
    expect(cells).toBe(40);
    expect(wrong).toEqual([]);
  });

  it('a removed member is out on the very next request, in 5 of 5 removals (AC-3)', async () => {
    const b = await board('Removals');
    for (let i = 0; i < 5; i++) {
      await h.db.sql`DELETE FROM board_members WHERE board_id = ${b}`;
      await h.db.sql`
        INSERT INTO board_members (board_id, user_id, role, status, invited_by, accepted_at)
        VALUES (${b}, ${family.userId}, 'editor', 'active', ${owner.userId}, now())`;
      await call('get', `/${b}/as-member`, family).expect(200);
      await call('delete', `/${b}/members/${family.userId}`).expect(204);
      await call('get', `/${b}/as-member`, family).expect(404);
    }
  });
});

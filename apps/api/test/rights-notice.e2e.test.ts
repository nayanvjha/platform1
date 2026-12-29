import { randomUUID } from 'node:crypto';
import {
  CounterNoticeSent,
  ErrorEnvelope,
  MemberRightsCaseList,
  RemovalHold,
  RemovalHoldList,
  RightsNoticeReceived,
} from '@tatva/contracts';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createHarness, type Harness } from './harness';
import { conversationKit } from './conversations';
import { bearer, statusWithBody } from './member';
import { ADMIN_ORIGIN, staffSession } from './staff-session';

/**
 * PT-10 part 2 (FR-5, FR-6, FR-10, section 11, AC-8): rights notices from the public and the
 * publisher's counter-notice, behind `mvx_rights_notice`.
 */

const NOTICES = '/api/v1/public/rights-notices';
const counter = (id: string) => `/api/v1/me/removals/${id}/counter-notice`;

let h: Harness;
let k: ReturnType<typeof conversationKit>;
type Member = { token: string; userId: string };
let pro: Member & { proId: string };
let asha: Member;

const overrides = (o: Record<string, boolean>) => h.db.sql`
  INSERT INTO settings (key, value) VALUES ('features.flags', ${JSON.stringify({ overrides: o })}::jsonb)
  ON CONFLICT (key) DO UPDATE SET value = excluded.value`;

const notice = (content_ref: string, extra: object = {}) => ({
  name: 'Kiran Rao',
  email: 'kiran@example.com',
  work: 'My photograph of a teak bedroom, taken in 2025.',
  content_ref,
  statement: true,
  signature: 'Kiran Rao',
  ...extra,
});

const send = (body: object) => request(k.server()).post(NOTICES).send(body);

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 11 });
  k = conversationKit(h, '9887');
  await h.valkey.flushdb();
  pro = await k.kit.professional('Meera Shah');
  await h.db.sql`UPDATE professionals SET verification_status = 'verified', verified_at = now()
                 WHERE id = ${pro.proId}`;
  asha = await k.homeowner('Asha Verma', 'homeowner');
  // AC-8: the clocks come from settings; odd values prove nothing is hardcoded.
  await h.db.sql`UPDATE settings SET value = '7'::jsonb WHERE key = 'moderation.rights_ack_hours'`;
  await h.db
    .sql`UPDATE settings SET value = '53'::jsonb WHERE key = 'moderation.rights_resolve_hours'`;
});

beforeEach(async () => {
  await h.valkey.flushdb();
});

afterAll(async () => {
  await h?.close();
});

async function publishedProject(title: string) {
  await h.valkey.flushdb();
  const p = await k.kit.published(pro.token, 1, title);
  await h.valkey.flushdb();
  return p;
}

const casesFor = (id: string) => h.db.sql<
  {
    id: string;
    kind: string;
    staff_id: string | null;
    claimant_email: string | null;
    received_at: Date | string;
    due_at: Date | string;
    acknowledge_due_at: Date | string;
  }[]
>`SELECT id, kind, staff_id, claimant_email, received_at, due_at, acknowledge_due_at
    FROM removal_requests WHERE target_id = ${id}`;

describe('rights notices from the public (PT-10 part 2)', () => {
  it('answers 404 and stores nothing while mvx_rights_notice is off', async () => {
    await overrides({ mvx_rights_notice: false });
    const project = await publishedProject('Study in oak');
    await send(notice(`https://tatva.example/pro/projects/${project.id}`)).expect(404);
    expect(await casesFor(project.id)).toHaveLength(0);
  });

  it('opens a rights-holder case with clocks from settings and holds nothing on arrival', async () => {
    await overrides({ mvx_rights_notice: true });
    const project = await publishedProject('Bedroom in teak');
    const res = await send(notice(`https://tatva.example/pro/projects/${project.id}`)).expect(202);
    expect(RightsNoticeReceived.parse(res.body).message).toBe('We have received your notice.');
    const [c] = await casesFor(project.id);
    expect(c).toMatchObject({
      kind: 'rights_holder',
      staff_id: null,
      claimant_email: 'kiran@example.com',
    });
    // The driver answers a timestamptz as text here.
    const hours = (a: Date | string, b: Date | string) =>
      (new Date(a).getTime() - new Date(b).getTime()) / 3_600_000;
    expect(hours(c!.due_at, c!.received_at)).toBe(53);
    expect(hours(c!.acknowledge_due_at, c!.received_at)).toBe(7);
    const [stored] = await h.db.sql<
      { ip_hash: string; ack_state: string; removal_request_id: string }[]
    >`
      SELECT ip_hash, ack_state, removal_request_id FROM rights_notices_public
       WHERE removal_request_id = ${c!.id}`;
    expect(stored!.ip_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(stored!.ack_state).toBe('queued');
    // P9: a form with no sign-in never takes content down by itself.
    const [p] = await h.db.sql<{ status: string; moderation_hidden_at: Date | null }[]>`
      SELECT status, moderation_hidden_at FROM portfolio_projects WHERE id = ${project.id}`;
    expect(p).toMatchObject({ status: 'published', moderation_hidden_at: null });
    // No personal values in the audit row.
    const [audit] = await h.db.sql<{ after: unknown }[]>`
      SELECT after FROM audit_log WHERE action = 'rights_notice.receive' ORDER BY created_at DESC LIMIT 1`;
    expect(JSON.stringify(audit!.after)).not.toContain('kiran');
  });

  it('answers the same for unknown content, a repeat notice and a filled honeypot', async () => {
    await overrides({ mvx_rights_notice: true });
    const project = await publishedProject('Kitchen in walnut');
    const link = `https://tatva.example/pro/projects/${project.id}`;
    const first = await send(notice(link)).expect(202);
    const repeat = await send(notice(link, { name: 'Other Sender' })).expect(202);
    const unknown = await send(notice(`https://tatva.example/ideas/${randomUUID()}`)).expect(202);
    const noId = await send(notice('the blue sofa photo on your site')).expect(202);
    const bot = await send(notice(link, { website_url: 'http://spam.example' })).expect(202);
    for (const r of [repeat, unknown, noId, bot]) expect(r.body).toEqual(first.body);
    // The repeat joins the open case; the bot stored nothing.
    const cases = await casesFor(project.id);
    expect(cases).toHaveLength(1);
    const [n] = await h.db.sql<{ n: number }[]>`
      SELECT count(*)::int AS n FROM rights_notices_public WHERE removal_request_id = ${cases[0]!.id}`;
    expect(n!.n).toBe(2);
    const [orphans] = await h.db.sql<{ n: number }[]>`
      SELECT count(*)::int AS n FROM rights_notices_public WHERE removal_request_id IS NULL`;
    expect(orphans!.n).toBeGreaterThanOrEqual(2);
  });

  it('refuses a notice without the signed statement', async () => {
    await overrides({ mvx_rights_notice: true });
    const res = await send(notice(randomUUID(), { statement: false })).expect(400);
    expect(ErrorEnvelope.parse(res.body).error.code).toBe('VALIDATION_FAILED');
  });

  it('allows 5 notices an hour from one IP, then 429', async () => {
    await overrides({ mvx_rights_notice: true });
    for (let i = 0; i < 5; i += 1) await send(notice(randomUUID())).expect(202);
    await send(notice(randomUUID())).expect(429);
  });

  // No email is sent yet (D-RM-10): the queued row is the acknowledgement.
  it('each of 5 notices has a queued acknowledgement within 60 s (PT-10 AC-4)', async () => {
    await overrides({ mvx_rights_notice: true });
    for (let i = 1; i <= 5; i += 1) {
      const [asked] = await h.db.sql<{ at: string }[]>`SELECT clock_timestamp()::text AS at`;
      await send(notice(randomUUID(), { name: `Ack Sender ${i}` })).expect(202);
      const rows = await h.db.sql<{ ack_state: string; seconds: number }[]>`
        SELECT ack_state,
               extract(epoch FROM created_at - ${asked!.at}::timestamptz)::float8 AS seconds
          FROM rights_notices_public WHERE claimant_name = ${`Ack Sender ${i}`}`;
      expect(rows, `notice ${i}`).toHaveLength(1);
      expect(rows[0]!.ack_state, `notice ${i}`).toBe('queued');
      expect(rows[0]!.seconds, `notice ${i}`).toBeGreaterThanOrEqual(0);
      expect(rows[0]!.seconds, `notice ${i}`).toBeLessThan(60);
    }
  });
});

describe('counter-notice (PT-10 part 2)', () => {
  it('lets only the publisher answer, once, and returns the case to staff', async () => {
    await overrides({ mvx_rights_notice: true });
    const project = await publishedProject('Hall in stone');
    await send(notice(`https://tatva.example/pro/projects/${project.id}`)).expect(202);
    const [c] = await casesFor(project.id);
    const body = { text: 'I took this photograph myself at my client site.', statement: true };
    // Someone else's case answers as an unknown one.
    await request(k.server()).post(counter(c!.id)).set(bearer(asha.token)).send(body).expect(404);
    await request(k.server())
      .post(counter(randomUUID()))
      .set(bearer(pro.token))
      .send(body)
      .expect(404);
    const ok = await request(k.server())
      .post(counter(c!.id))
      .set(bearer(pro.token))
      .send(body)
      .expect(200);
    expect(CounterNoticeSent.parse(ok.body)).toMatchObject({
      removal_id: c!.id,
      status: 'with_staff',
    });
    const again = await request(k.server())
      .post(counter(c!.id))
      .set(bearer(pro.token))
      .send(body)
      .expect(409);
    expect(ErrorEnvelope.parse(again.body).error.code).toBe('COUNTER_NOTICE_EXISTS');
  });

  it('answers 404 while the switch is off', async () => {
    await overrides({ mvx_rights_notice: false });
    await request(k.server())
      .post(counter(randomUUID()))
      .set(bearer(pro.token))
      .send({ text: 'Mine.', statement: true })
      .expect(404);
  });
});

describe('the open cases a member can answer (PT-10 FR-6)', () => {
  const read = async (who: Member) => {
    const res = await request(k.server())
      .get('/api/v1/me/rights-cases')
      .set(bearer(who.token))
      .expect(200);
    return { text: res.text, data: MemberRightsCaseList.parse(res.body).data };
  };

  it('lists the case to its owner only, with nothing about who complained', async () => {
    await overrides({ mvx_rights_notice: true });
    const project = await publishedProject('Veranda in brick');
    const canary = {
      name: 'Canary Claimant',
      email: 'canary-claimant@example.com',
      work: 'Canary words about a picture',
      signature: 'Canary Signature',
    };
    await send(notice(`https://tatva.example/pro/projects/${project.id}`, canary)).expect(202);
    const [c] = await casesFor(project.id);
    const mine = await read(pro);
    const entry = mine.data.find((x) => x.id === c!.id);
    expect(entry).toEqual({
      id: c!.id,
      content: 'project',
      title: 'Veranda in brick',
      received_at: new Date(c!.received_at).toISOString(),
      answered_at: null,
    });
    // Nor its reference, its deadline or its staff side.
    expect(mine.text).not.toMatch(/canary|public notice|due|claimant|staff/i);
    expect((await read(asha)).data).toEqual([]);
    await request(k.server()).get('/api/v1/me/rights-cases').expect(401);
  });

  it('shows the answer once sent, after those still waiting, and drops a decided or other case', async () => {
    await overrides({ mvx_rights_notice: true });
    const answered = await publishedProject('Porch in cane');
    const waiting = await publishedProject('Attic in pine');
    const decided = await publishedProject('Study in ash');
    const other = await publishedProject('Den in cork');
    for (const p of [waiting, answered, decided])
      await send(notice(`https://tatva.example/pro/projects/${p.id}`)).expect(202);
    // The member's own withdrawal is not a complaint.
    await h.db
      .sql`INSERT INTO removal_requests (target_kind, target_id, kind, reference, received_at, due_at)
                   VALUES ('portfolio_project', ${other.id}, 'owner_withdrawal', 'x', now(), now() + interval '1 day')`;
    const idOf = async (id: string) => (await casesFor(id))[0]!.id;
    const a = await idOf(answered.id);
    const d = await idOf(decided.id);
    await request(k.server())
      .post(counter(a))
      .set(bearer(pro.token))
      .send({ text: 'I took it.', statement: true })
      .expect(200);
    await h.db
      .sql`UPDATE removal_requests SET status = 'resolved', resolution = 'rejected_with_reason', resolution_note = 'TEST', resolved_at = now(), acknowledged_at = now()
                    WHERE id = ${d}`;
    const { data } = await read(pro);
    const ids = data.map((x) => x.id);
    expect(ids).not.toContain(d);
    expect(ids).not.toContain(await idOf(other.id));
    expect(ids.indexOf(await idOf(waiting.id))).toBeGreaterThanOrEqual(0);
    expect(ids.indexOf(a)).toBeGreaterThan(ids.indexOf(await idOf(waiting.id)));
    expect(data.find((x) => x.id === a)!.answered_at).not.toBeNull();
    // Every case still open to an answer takes one.
    const open = data.find((x) => x.answered_at === null)!;
    await request(k.server())
      .post(counter(open.id))
      .set(bearer(pro.token))
      .send({ text: 'Mine too.', statement: true })
      .expect(200);
  });

  it('answers 404 while the switch is off', async () => {
    await overrides({ mvx_rights_notice: false });
    await request(k.server()).get('/api/v1/me/rights-cases').set(bearer(pro.token)).expect(404);
  });
});

describe('a valid notice holds the content through its case (PT-10 FR-6)', () => {
  let ops: string;
  const admin = (method: 'get' | 'post', path: string, body?: object) => {
    const at = `/api/v1/admin/removal-requests${path}`;
    const r = method === 'get' ? request(k.server()).get(at) : request(k.server()).post(at);
    void r
      .set('Cookie', ops)
      .set('Origin', ADMIN_ORIGIN)
      .set('X-Action-Reason', encodeURIComponent('The notice names the work and is signed'));
    return body ? r.send(body) : r;
  };
  const hold = (id: string) => admin('post', `/${id}/hold`, {});
  const resolve = (id: string, resolution: string) =>
    admin('post', `/${id}/resolve`, { resolution, note: 'Checked the papers' });
  const status = async (id: string) =>
    (
      await h.db.sql<{ status: string }[]>`
        SELECT status::text AS status FROM portfolio_projects WHERE id = ${id}`
    )[0]!.status;
  const fileStatus = async (id: string) =>
    (
      await h.db.sql<{ status: string }[]>`
        SELECT moderation_status::text AS status FROM files WHERE id = ${id}`
    )[0]!.status;
  const notices = (caseId: string) => h.db.sql<
    { user_id: string; event_code: string; title: string; body: string; deep_link: string }[]
  >`SELECT user_id, event_code, title, body, deep_link FROM notifications
     WHERE dedupe_key LIKE ${`rights-hold:${caseId}:%`} ORDER BY created_at, id`;
  const openCase = async (target: string) => {
    await h.valkey.flushdb();
    await send(notice(target, { name: 'Canary Claimant' })).expect(202);
    return (await casesFor(target))[0]!.id;
  };

  beforeAll(async () => {
    ops = await staffSession(h, 'rights-ops@tatva.test', 'ops');
  });

  it('answers 404 and holds nothing while the switch is off', async () => {
    await overrides({ mvx_rights_notice: true });
    const project = await publishedProject('Loft in lime');
    const id = await openCase(project.id);
    await overrides({ mvx_rights_notice: false });
    await hold(id).expect(404);
    await admin('get', '/holds').expect(404);
    expect(await status(project.id)).toBe('published');
  });

  it('hides a project once staff find the notice valid, tells its publisher once, and gives it back', async () => {
    await overrides({ mvx_rights_notice: true });
    const project = await publishedProject('Court in jali');
    const id = await openCase(project.id);
    expect(await status(project.id)).toBe('published');
    const first = RemovalHold.parse((await hold(id).expect(statusWithBody(200))).body);
    expect(first.removal_id).toBe(id);
    expect(await status(project.id)).toBe('held_for_review');
    const [row] = await h.db.sql<{ status: string; deleted: boolean }[]>`
      SELECT rr.status::text AS status, pp.deleted_at IS NOT NULL AS deleted
        FROM removal_requests rr JOIN portfolio_projects pp ON pp.id = rr.target_id
       WHERE rr.id = ${id}`;
    expect(row).toEqual({ status: 'acknowledged', deleted: false });
    // Its publisher reads that it is hidden; an app from before the field reads the old shape.
    const mine = async (features?: string) => {
      const req = request(k.server()).get('/api/v1/me/rights-cases').set(bearer(pro.token));
      if (features) void req.set('x-tatva-client-features', features);
      const { data } = MemberRightsCaseList.parse((await req.expect(200)).body);
      return data.find((c) => c.id === id)!;
    };
    expect((await mine('rights_held')).held).toBe(true);
    expect(await mine()).not.toHaveProperty('held');
    // Again: the same hold, and no second notice.
    expect((await hold(id).expect(200)).body).toEqual(first);
    const held = RemovalHoldList.parse((await admin('get', '/holds').expect(200)).body).data;
    expect(held).toContainEqual(first);
    const told = await notices(id);
    expect(told).toHaveLength(1);
    expect(told[0]).toMatchObject({
      user_id: pro.userId,
      event_code: 'NTF-33',
      deep_link: '/account/decisions',
    });
    expect(told[0]!.body).toContain('Court in jali');
    expect(JSON.stringify(told)).not.toMatch(/canary/i);

    // The publisher cannot put it back themselves; they can answer, and it stays held.
    await k.kit.patch(pro.token, project.id, { status: 'published' }).expect(409);
    await request(k.server())
      .post(counter(id))
      .set(bearer(pro.token))
      .send({ text: 'I built it.', statement: true })
      .expect(200);
    expect(await status(project.id)).toBe('held_for_review');

    await resolve(id, 'rejected_with_reason').expect(statusWithBody(200));
    expect(await status(project.id)).toBe('published');
    // Not NTF-33 again: its push says that something was hidden.
    const [, ended] = await notices(id);
    expect(ended).toMatchObject({ event_code: 'NTF-66', deep_link: '/account/decisions' });
    expect(ended!.body).toContain('no longer hidden');
    expect(RemovalHoldList.parse((await admin('get', '/holds')).body).data).not.toContainEqual(
      first,
    );
  });

  it('holds one photo, keeps it held from Image review, and gives it back', async () => {
    await overrides({ mvx_rights_notice: true });
    await h.valkey.flushdb();
    const project = await k.kit.published(pro.token, 2, 'Pantry in slate');
    const [photo] = await h.db.sql<{ file_id: string }[]>`
      SELECT file_id FROM portfolio_images WHERE project_id = ${project.id} ORDER BY sort_order LIMIT 1`;
    const id = await openCase(photo!.file_id);
    await hold(id).expect(statusWithBody(200));
    expect(await fileStatus(photo!.file_id)).toBe('flagged');
    // Only the photo: the rest of the project stays public.
    expect(await status(project.id)).toBe('published');
    await request(k.server())
      .post(`/api/v1/admin/files/${photo!.file_id}/moderation`)
      .set('Cookie', ops)
      .set('Origin', ADMIN_ORIGIN)
      .set('X-Action-Reason', encodeURIComponent('Looks fine'))
      .send({ decision: 'approve' })
      .expect(409);
    expect(await fileStatus(photo!.file_id)).toBe('flagged');
    await resolve(id, 'withdrawn').expect(statusWithBody(200));
    expect(await fileStatus(photo!.file_id)).toBe('approved');
  });

  const restore = (target_type: string, target_id: string) =>
    request(k.server())
      .post('/api/v1/admin/moderation/restore')
      .set('Cookie', ops)
      .set('Origin', ADMIN_ORIGIN)
      .set('X-Action-Reason', encodeURIComponent('The report was wrong'))
      .send({ target_type, target_id, reason_code: 'no_violation', note: 'Checked' });

  it('a photo a report had held comes back with the case when staff restored it meanwhile', async () => {
    await overrides({ mvx_rights_notice: true });
    for (const restored of [false, true]) {
      await h.valkey.flushdb();
      const project = await k.kit.published(pro.token, 2, 'Loft in sal');
      const [photo] = await h.db.sql<{ id: string; file_id: string }[]>`
        SELECT id, file_id FROM portfolio_images WHERE project_id = ${project.id} ORDER BY sort_order LIMIT 1`;
      await h.db.sql`UPDATE files SET moderation_status = 'flagged' WHERE id = ${photo!.file_id}`;
      const id = await openCase(photo!.file_id);
      await hold(id).expect(statusWithBody(200));
      if (restored) await restore('portfolio_image', photo!.id).expect(statusWithBody(200));
      // The rights case holds it either way.
      expect(await fileStatus(photo!.file_id)).toBe('flagged');
      await resolve(id, 'rejected_with_reason').expect(statusWithBody(200));
      expect(await fileStatus(photo!.file_id)).toBe(restored ? 'approved' : 'flagged');
    }
  });

  it('never says a private file is hidden: a hold would not change it', async () => {
    await overrides({ mvx_rights_notice: true });
    const [file] = await h.db.sql<{ id: string }[]>`
      INSERT INTO files (owner_user_id, purpose, visibility, storage_key, mime, size_bytes, moderation_status)
      VALUES (${pro.userId}, 'message', 'private', ${`test/${randomUUID()}`}, 'image/jpeg', 2048, 'not_applicable')
      RETURNING id`;
    const id = await openCase(file!.id);
    await hold(id).expect(409);
    expect(await notices(id)).toHaveLength(0);
    expect(RemovalHoldList.parse((await admin('get', '/holds')).body).data).toEqual(
      expect.not.arrayContaining([expect.objectContaining({ removal_id: id })]),
    );
  });

  it('refuses to publish a hidden project while it is held', async () => {
    await overrides({ mvx_rights_notice: true });
    const project = await publishedProject('Stair in kota');
    await k.kit.patch(pro.token, project.id, { status: 'hidden' }).expect(200);
    const id = await openCase(project.id);
    await hold(id).expect(statusWithBody(200));
    expect(await status(project.id)).toBe('hidden');
    const res = await k.kit.patch(pro.token, project.id, { status: 'published' }).expect(409);
    expect(ErrorEnvelope.parse(res.body).error.code).toBe('PROJECT_HELD');
    await resolve(id, 'rejected_with_reason').expect(statusWithBody(200));
    // Its owner had hidden it, so it stays hidden until they publish it.
    expect(await status(project.id)).toBe('hidden');
    await k.kit.patch(pro.token, project.id, { status: 'published' }).expect(200);
  });

  it('keeps the content down when the case ends in a removal, with the state from before the hold', async () => {
    await overrides({ mvx_rights_notice: true, mvx_moderation_appeals: true });
    const project = await publishedProject('Niche in lac');
    const id = await openCase(project.id);
    await hold(id).expect(statusWithBody(200));
    await resolve(id, 'removed').expect(statusWithBody(200));
    const [row] = await h.db.sql<{ hidden: boolean; was: string }[]>`
      SELECT pp.moderation_hidden_at IS NOT NULL AS hidden,
             rr.restore_snapshot->'projects'->${project.id}->>'status' AS was
        FROM removal_requests rr JOIN portfolio_projects pp ON pp.id = rr.target_id
       WHERE rr.id = ${id}`;
    // An overturned appeal publishes it again, as it was before the notice.
    expect(row).toEqual({ hidden: true, was: 'published' });
  });

  it('holds a board: its shares and its published page, and gives both back', async () => {
    await overrides({ mvx_rights_notice: true });
    const [board] = await h.db.sql<{ id: string }[]>`
      INSERT INTO boards (owner_user_id, name) VALUES (${asha.userId}, 'Verandah ideas') RETURNING id`;
    const talk = await k.enquire(asha.token, pro.proId);
    await h.db.sql`INSERT INTO board_shares (board_id, kind, conversation_id, created_by)
                   VALUES (${board!.id}, 'conversation', ${talk.conversation.id}, ${asha.userId})`;
    const [page] = await h.db.sql<{ id: string }[]>`
      INSERT INTO publications (item_kind, item_id, owner_user_id, title, display_name,
                                statement_version, content_sha256)
      VALUES ('board', ${board!.id}, ${asha.userId}, 'Verandah ideas', 'Asha V.', '1', ${'a'.repeat(64)})
      RETURNING id`;
    const now = async () =>
      (
        await h.db.sql<{ live: number; page: string }[]>`
          SELECT (SELECT count(*)::int FROM board_shares
                   WHERE board_id = ${board!.id} AND revoked_at IS NULL) AS live,
                 (SELECT status FROM publications WHERE id = ${page!.id}) AS page`
      )[0];
    const id = await openCase(board!.id);
    await hold(id).expect(statusWithBody(200));
    expect(await now()).toEqual({ live: 0, page: 'held' });
    // Restoring the page from its own queue does not get round the case.
    const back = await restore('publication', page!.id).expect(statusWithBody(200));
    expect(back.body.status).toBe('held_for_review');
    expect(await now()).toEqual({ live: 0, page: 'held' });
    await resolve(id, 'rejected_with_reason').expect(statusWithBody(200));
    expect(await now()).toEqual({ live: 1, page: 'published' });
  });

  it('a page a report had held before its board comes back only if staff restored it meanwhile', async () => {
    await overrides({ mvx_rights_notice: true });
    for (const restored of [false, true]) {
      const [board] = await h.db.sql<{ id: string }[]>`
        INSERT INTO boards (owner_user_id, name) VALUES (${asha.userId}, 'Jaali ideas') RETURNING id`;
      const [page] = await h.db.sql<{ id: string }[]>`
        INSERT INTO publications (item_kind, item_id, owner_user_id, title, display_name, status,
                                  statement_version, content_sha256)
        VALUES ('board', ${board!.id}, ${asha.userId}, 'Jaali ideas', 'Asha V.', 'held', '1', ${'b'.repeat(64)})
        RETURNING id`;
      await h.db
        .sql`INSERT INTO publication_events (publication_id, kind) VALUES (${page!.id}, 'held')`;
      const id = await openCase(board!.id);
      await hold(id).expect(statusWithBody(200));
      if (restored) await restore('publication', page!.id).expect(statusWithBody(200));
      await resolve(id, 'rejected_with_reason').expect(statusWithBody(200));
      const [row] = await h.db.sql<{ status: string }[]>`
        SELECT status::text AS status FROM publications WHERE id = ${page!.id}`;
      expect(row!.status).toBe(restored ? 'published' : 'held');
    }
  });

  it('refuses a request that is not a rights notice, or is already resolved', async () => {
    await overrides({ mvx_rights_notice: true });
    const project = await publishedProject('Screen in cane');
    const [order] = await h.db.sql<{ id: string }[]>`
      INSERT INTO removal_requests (target_kind, target_id, kind, reference, received_at, due_at)
      VALUES ('portfolio_project', ${project.id}, 'government_order', 'x', now(), now() + interval '1 day')
      RETURNING id`;
    await hold(order!.id).expect(409);
    await send(notice(project.id)).expect(202);
    const id = (await casesFor(project.id)).find((c) => c.kind === 'rights_holder')!.id;
    await resolve(id, 'withdrawn').expect(statusWithBody(200));
    await hold(id).expect(409);
    expect(await status(project.id)).toBe('published');
  });
});

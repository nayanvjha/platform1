import { randomUUID } from 'node:crypto';
import {
  CanvasAccessList,
  CanvasDocumentFull,
  CanvasInvite,
  CanvasPeople,
  CanvasThread,
  ErrorEnvelope,
  HomeProjectDetail,
} from '@tatva/contracts';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createHarness, type Harness } from './harness';
import { bearer, memberFactory } from './member';
import { portfolioKit } from './portfolio';

/**
 * MB-07 (`mvx_moodboard_notes`): asking a shortlisted professional to one moodboard. They read and
 * comment on that one and reach nothing else of the project; the invitation ends at once when it is
 * taken back, runs out, or either blocks the other. TEST FIXTURES only.
 */
let h: Harness;
const server = () => h.app.getHttpServer();
type Who = { token: string; userId: string };
let owner: Who;
let editor: Who;
let pro: Who & { proId: string };
let other: Who & { proId: string };
let projectId: string;
let doc: string;
let second: string;
const pic = { shown: '', hidden: '' };
const codeOf = (body: unknown) => ErrorEnvelope.parse(body).error.code;
const setFlag = (key: string, enabled: boolean) =>
  h.db
    .sql`INSERT INTO settings (key, value, description) VALUES (${key}, ${JSON.stringify({ enabled })}::jsonb, 'test')
             ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
const as = (t: string) => ({
  get: (p: string) => request(server()).get(`/api/v1${p}`).set(bearer(t)),
  put: (p: string, b: object = {}) => request(server()).put(`/api/v1${p}`).set(bearer(t)).send(b),
  post: (p: string, b: object = {}) =>
    request(server())
      .post(`/api/v1${p}`)
      .set(bearer(t))
      .set('Idempotency-Key', randomUUID())
      .send(b),
  del: (p: string) => request(server()).delete(`/api/v1${p}`).set(bearer(t)),
});
const ask = (t: string, body: object = {}, id = doc) =>
  as(t).post(`/canvas/documents/${id}/invites`, { professional_id: pro.proId, ...body });
const people = async (t: string) =>
  CanvasAccessList.parse((await as(t).get(`/canvas/documents/${doc}/access`).expect(200)).body);

async function element(type: string, props: object, file: string | null, hidden: boolean) {
  await h.db.sql`
    INSERT INTO canvas_elements (id, document_id, type, z, x, y, w, h, rotation, props, locked,
      field_versions, created_by, hidden, file_id)
    VALUES (${randomUUID()}, ${doc}, ${type}, 1, 0, 0, 100, 100, 0, ${JSON.stringify(props)}::jsonb,
      false, '{}'::jsonb, ${owner.userId}, ${hidden}, ${file})`;
}
async function photo() {
  const f = randomUUID();
  await h.db.sql`
    INSERT INTO files (id, owner_user_id, purpose, visibility, storage_key, mime, size_bytes, width, height, sha256, scan_status, moderation_status, exif_stripped, upload_completed_at, variants)
    VALUES (${f}, ${owner.userId}, 'board_photo', 'private', ${`files/${f}/x.jpg`}, 'image/jpeg', 10, 1200, 900, ${'b'.repeat(64)}, 'clean', 'pending', true, now(),
            ${JSON.stringify({ display: `files/${f}/display.jpg`, thumb: `files/${f}/thumb.jpg` })}::jsonb)`;
  return f;
}

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 11 });
  const make = memberFactory(h, '97541');
  const kit = portfolioKit(h, '97542');
  owner = await make('Asha Rao', 'homeowner');
  editor = await make('Kabir Das', 'homeowner');
  for (const f of [
    'plan_studio',
    'project_spine',
    'canvas_web',
    'canvas_phone',
    'canvas_comments',
    'canvas_sharing',
    'canvas_versions',
    'mvx_moodboard_notes',
    'mvx_moodboard_imports',
    'mvx_shortlist',
  ])
    await setFlag(`features.${f}`, true);
  for (const name of ['TEST Asked Pro', 'TEST Other Pro']) {
    const p = await kit.professional(name);
    await h.db
      .sql`UPDATE professionals SET verification_status = 'verified', verified_at = now() WHERE id = ${p.proId}`;
    if (name.includes('Asked')) pro = p;
    else other = p;
  }
  projectId = HomeProjectDetail.parse(
    (await as(owner.token).post('/home-projects', { name: 'Our flat' }).expect(201)).body,
  ).id;
  await h.db.sql`INSERT INTO project_members (project_id, user_id, role, status, invited_by)
    VALUES (${projectId}, ${editor.userId}, 'editor', 'active', ${owner.userId})`;
  const board = async (title: string) =>
    (
      await as(owner.token)
        .post('/canvas/documents', { title, home_project_id: projectId })
        .expect(201)
    ).body.id as string;
  doc = await board('Living room');
  second = await board('Private bedroom');
  pic.shown = await photo();
  pic.hidden = await photo();
  await element('image', { source: { kind: 'project_asset', id: randomUUID() } }, pic.shown, false);
  await element('image', {}, pic.hidden, true);
  await as(owner.token).put(`/home-projects/${projectId}/shortlist/${pro.proId}`).expect(200);
});
beforeEach(async () => {
  await h.valkey.flushdb();
});
afterAll(async () => {
  await h?.close();
});

describe('people of the home on its moodboards', () => {
  it('someone asked by number is not named to the owner until they join', async () => {
    const late = await memberFactory(h, '97549')('Lata Iyer', 'homeowner');
    const asked = await as(owner.token)
      .post(`/home-projects/${projectId}/members`, { phone: '9754900000', role: 'viewer' })
      .expect(201);
    const id = (asked.body as { id: string }).id;
    const row = async () => (await people(owner.token)).members.find((m) => m.member_id === id);
    expect(await row()).toEqual({
      member_id: id,
      first_name: 'Number ending 0000',
      role: 'viewer',
      you: false,
      pending: true,
    });
    expect(JSON.stringify(await people(owner.token))).not.toContain(late.userId);
    // The rest of the home does not see that anyone was asked.
    expect((await people(editor.token)).members.some((m) => m.member_id === id)).toBe(false);
    await as(late.token).post(`/me/project-invites/${id}/accept`).expect(200);
    expect(await row()).toMatchObject({ first_name: 'Lata', pending: false });
    await as(owner.token).del(`/home-projects/${projectId}/members/${id}`).expect(204);
  });
});

describe('asking a professional to one moodboard', () => {
  it('only the owner can ask, and only someone on the shortlist', async () => {
    await ask(editor.token).expect(404);
    await ask(pro.token).expect(404);
    await ask(owner.token, { professional_id: other.proId }).expect(404);
    await as(pro.token).get(`/canvas/documents/${doc}`).expect(404);
    const before = await people(owner.token);
    expect(before.shortlist).toEqual([{ professional_id: pro.proId, name: 'TEST Asked Pro' }]);
    expect(before.members.map((m) => [m.first_name, m.role, m.you])).toEqual([
      ['Asha', 'owner', true],
      ['Kabir', 'editor', false],
    ]);
  });

  it('opens that moodboard to read and comment, as a commenter unless told otherwise, with one notice', async () => {
    const made = CanvasInvite.parse((await ask(owner.token).expect(201)).body);
    expect(made).toMatchObject({ role: 'commenter', name: 'TEST Asked Pro' });
    const again = CanvasInvite.parse((await ask(owner.token).expect(201)).body);
    expect(again.id).toBe(made.id);
    const notices = await h.db.sql`
      SELECT 1 FROM notifications WHERE user_id = ${pro.userId} AND event_code = 'NTF-42'`;
    expect(notices).toHaveLength(1);

    const page = CanvasDocumentFull.parse(
      (await as(pro.token).get(`/canvas/documents/${doc}`).expect(200)).body,
    );
    expect(page.document.role).toBe('commenter');
    // Not the project it is in, not what is hidden, not where a picture came from.
    expect(page.document.project_id).toBeNull();
    expect(page.elements).toHaveLength(1);
    expect(page.elements[0]!.props).toEqual({});
    await as(pro.token)
      .get(`/canvas/documents/${doc}/files/${pic.shown}?variant=thumb`)
      .expect(302);
    await as(pro.token)
      .get(`/canvas/documents/${doc}/files/${pic.hidden}?variant=thumb`)
      .expect(404);

    const t = CanvasThread.parse(
      (
        await as(pro.token)
          .post(`/canvas/documents/${doc}/threads`, {
            anchor: { kind: 'point', x: 5, y: 5 },
            body: 'This wall takes a shelf',
          })
          .expect(201)
      ).body,
    );
    await as(owner.token).post(`/canvas/threads/${t.id}/comments`, { body: 'Good' }).expect(201);
    await as(pro.token).get(`/canvas/documents/${doc}/notes-summary`).expect(200);
  });

  it('reaches nothing else', async () => {
    await as(pro.token).get(`/canvas/documents/${second}`).expect(404);
    await as(pro.token).get(`/home-projects/${projectId}`).expect(404);
    for (const p of [
      'access',
      'shares',
      'versions',
      'import-candidates?tab=project_assets',
      'briefs',
      'products',
      'room-images',
    ])
      expect([p, (await as(pro.token).get(`/canvas/documents/${doc}/${p}`)).status]).toEqual([
        p,
        404,
      ]);
    await as(pro.token)
      .post(`/canvas/documents/${doc}/ops`, { base_version: 1, ops: [] })
      .expect((r) => expect([400, 404, 422]).toContain(r.status));
    await ask(pro.token).expect(404);
  });

  it('a member who is not the owner sees the people, not the invitations or links', async () => {
    const seen = await people(editor.token);
    expect(seen.can_manage).toBe(false);
    expect(seen.members).toHaveLength(2);
    expect([seen.professionals, seen.links, seen.shortlist]).toEqual([[], [], []]);
    expect((await people(owner.token)).professionals).toHaveLength(1);
  });

  it('the professional knows the owner only: not who else is there, was mentioned, or what is hidden', async () => {
    const seen = await as(pro.token).get(`/canvas/documents/${doc}/people`).expect(200);
    expect(CanvasPeople.parse(seen.body).data.map((p) => p.user_id)).toEqual([owner.userId]);
    expect(
      (await as(owner.token).get(`/canvas/documents/${doc}/people`).expect(200)).body.data.length,
    ).toBeGreaterThan(1);
    const at = { kind: 'point', x: 10, y: 10 };
    const open = await as(owner.token)
      .post(`/canvas/documents/${doc}/threads`, {
        anchor: at,
        body: 'See this',
        mentions: [editor.userId],
      })
      .expect(201);
    const [hid] = await h.db.sql<{ id: string }[]>`
      SELECT id FROM canvas_elements WHERE document_id = ${doc} AND hidden LIMIT 1`;
    await as(owner.token)
      .post(`/canvas/documents/${doc}/threads`, {
        anchor: { kind: 'element', element_id: hid!.id },
        body: 'About the hidden one',
      })
      .expect(201);
    const list = await as(pro.token).get(`/canvas/documents/${doc}/threads`).expect(200);
    expect(JSON.stringify(list.body)).toContain('See this');
    expect(JSON.stringify(list.body)).not.toContain('About the hidden one');
    const answered = await as(pro.token)
      .post(`/canvas/threads/${open.body.id}/comments`, { body: 'Noted' })
      .expect(201);
    for (const b of [list.body, answered.body])
      expect(JSON.stringify(b)).not.toContain(editor.userId);
    await as(pro.token)
      .post(`/canvas/threads/${open.body.id}/comments`, { body: 'Hi', mentions: [editor.userId] })
      .expect(400);
  });

  it('a professional who is no longer public loses it at once', async () => {
    await h.db
      .sql`UPDATE users SET status = 'suspended', suspended_at = now(), suspension_reason_code = 'other' WHERE id = ${pro.userId}`;
    const during = (await as(pro.token).get(`/canvas/documents/${doc}`)).status;
    await h.db
      .sql`UPDATE users SET status = 'active', suspended_at = NULL, suspension_reason_code = NULL WHERE id = ${pro.userId}`;
    expect([401, 403, 404]).toContain(during);
    await h.db.sql`UPDATE professionals SET deleted_at = now() WHERE user_id = ${pro.userId}`;
    await as(pro.token).get(`/canvas/documents/${doc}`).expect(404);
    await h.db.sql`UPDATE professionals SET deleted_at = NULL WHERE user_id = ${pro.userId}`;
    await as(pro.token).get(`/canvas/documents/${doc}`).expect(200);
  });

  it('blocking either way closes it at once, and stops a new one', async () => {
    await h.db
      .sql`INSERT INTO blocks (blocker_user_id, blocked_user_id) VALUES (${pro.userId}, ${owner.userId})`;
    await as(pro.token).get(`/canvas/documents/${doc}`).expect(404);
    await ask(owner.token).expect(404);
    await h.db.sql`DELETE FROM blocks WHERE blocker_user_id = ${pro.userId}`;
    await as(pro.token).get(`/canvas/documents/${doc}`).expect(200);
  });

  it('a viewer reads and cannot comment; run out or taken back is 404 on the next request', async () => {
    const made = CanvasInvite.parse((await ask(owner.token, { role: 'viewer' }).expect(201)).body);
    await as(pro.token).get(`/canvas/documents/${doc}/threads`).expect(200);
    await as(pro.token)
      .post(`/canvas/documents/${doc}/threads`, {
        anchor: { kind: 'point', x: 1, y: 1 },
        body: 'x',
      })
      .expect(403);
    await h.db.sql`UPDATE canvas_shares SET created_at = now() - interval '2 days',
                          expires_at = now() - interval '1 day' WHERE id = ${made.id}`;
    await as(pro.token).get(`/canvas/documents/${doc}`).expect(404);
    const fresh = CanvasInvite.parse((await ask(owner.token).expect(201)).body);
    expect(fresh.id).not.toBe(made.id);
    await as(pro.token).get(`/canvas/documents/${doc}`).expect(200);
    await as(editor.token).del(`/canvas/shares/${fresh.id}`).expect(404);
    await as(owner.token).del(`/canvas/shares/${fresh.id}`).expect(204);
    await as(pro.token).get(`/canvas/documents/${doc}`).expect(404);
    await as(pro.token).get(`/canvas/documents/${doc}/threads`).expect(404);
  });

  it('removing a person refuses their next reads of the board and comments within 5 s (MB-07 AC-5)', async () => {
    const guest = await memberFactory(h, '97543')('Tara Sen', 'homeowner');
    const [member] = await h.db.sql<{ id: string }[]>`
      INSERT INTO project_members (project_id, user_id, role, status, invited_by)
      VALUES (${projectId}, ${guest.userId}, 'editor', 'active', ${owner.userId}) RETURNING id`;
    const reads = [`/canvas/documents/${doc}`, `/canvas/documents/${doc}/threads`];
    for (const path of reads) await as(guest.token).get(path).expect(200);
    const asked = Date.now();
    await as(owner.token).del(`/home-projects/${projectId}/members/${member!.id}`).expect(204);
    for (const path of reads) await as(guest.token).get(path).expect(404);
    expect(Date.now() - asked).toBeLessThan(5_000);
  });

  it('switched off, the invitation opens nothing and cannot be made', async () => {
    await ask(owner.token).expect(201);
    await setFlag('features.mvx_moodboard_notes', false);
    try {
      expect(codeOf((await ask(owner.token).expect(404)).body)).toBe('FEATURE_OFF');
      await as(pro.token).get(`/canvas/documents/${doc}`).expect(404);
    } finally {
      await setFlag('features.mvx_moodboard_notes', true);
    }
  });

  it('eleven invitations in a day is one too many', async () => {
    for (let i = 0; i < 10; i += 1) await ask(owner.token).expect(201);
    await ask(owner.token).expect(429);
  });

  it('a person can write 30 comments in an hour, not 31', async () => {
    const body = { anchor: { kind: 'point', x: 5, y: 5 }, body: 'One' };
    const [had] = await h.db.sql<{ n: number }[]>`
      SELECT count(*)::int AS n FROM canvas_comments WHERE author_user_id = ${owner.userId}`;
    for (let i = had!.n; i < 30; i += 1)
      await as(owner.token).post(`/canvas/documents/${doc}/threads`, body).expect(201);
    await as(owner.token).post(`/canvas/documents/${doc}/threads`, body).expect(429);
  });
});

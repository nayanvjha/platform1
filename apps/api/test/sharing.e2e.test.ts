import { randomUUID } from 'node:crypto';
import {
  ErrorEnvelope,
  HomeProjectDetail,
  HomeProjectPeople,
  HomeProjectSteps,
  Message,
  ReceivedRedesign,
  RedesignFromPerson,
  RedesignPeople,
  RedesignShareCreated,
  RedesignSharing,
  SharedRedesign,
} from '@tatva/contracts';
import { runSpineIntegrityReport } from '@tatva/db';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { conversationKit } from './conversations';
import { FIXTURE_STYLE, PRIVATE_WORDS, settingsFor } from './concept-fixture';
import { createHarness, type Harness } from './harness';
import { bearer } from './member';
import { phonesIn } from './phones-in';
import { setWebSignin, webGet, webSignIn, webWrite, WEB_ORIGIN } from './web-member';

/**
 * EC-018 (TATVA-DOCS/36 Prompt 018) first stage: one room redesign version shared as an expiring,
 * revocable, unguessable link or sent to a professional; the owner's named approval; the people and
 * the checklist of a home project. Images are file rows written as J-12 and the AI output job leave
 * them, so no upload to file storage is needed.
 */
let h: Harness;
let k: ReturnType<typeof conversationKit>;
let ho: { token: string; userId: string };
let other: { token: string; userId: string };
let pro: { token: string; userId: string; proId: string };
let outsider: { token: string; userId: string; proId: string };
let conversationId: string;

const server = () => h.app.getHttpServer();
const codeOf = (body: unknown) => ErrorEnvelope.parse(body).error.code;
const setting = (key: string, value: unknown) =>
  h.db
    .sql`INSERT INTO settings (key, value, description) VALUES (${key}, ${JSON.stringify(value)}::jsonb, 'test')
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
const api = (method: 'get' | 'post' | 'patch' | 'delete', path: string, token?: string) => {
  const r = request(server())[method](`/api/v1${path}`);
  return token ? r.set(bearer(token)).set('Idempotency-Key', randomUUID()) : r;
};

/**
 * A clean, EXIF-stripped image file with a display copy, as the media jobs leave it. ARD 13: an AI
 * image is shared only once moderation approved it, so `ai_output` rows are written approved.
 */
async function file(owner: string, purpose: 'ai_input' | 'ai_output'): Promise<string> {
  const key = `files/${randomUUID()}`;
  const [row] = await h.db.sql<{ id: string }[]>`
    INSERT INTO files (owner_user_id, purpose, visibility, storage_key, mime, size_bytes, scan_status,
                       exif_stripped, moderation_status, variants, source_kind)
    VALUES (${owner}, ${purpose}, 'private', ${key}, 'image/jpeg', 10, 'clean', true,
            ${purpose === 'ai_output' ? 'approved' : 'pending'}::moderation_status,
            ${JSON.stringify({ display: `${key}/display.jpg`, thumb: `${key}/thumb.jpg` })}::jsonb,
            ${purpose === 'ai_output' ? 'ai_output' : 'user_upload'})
    RETURNING id`;
  return row!.id;
}

/** A design project with the person's photo (no number) and one AI redesign (seen as version 1). */
async function project(owner: string, title = 'Main bedroom') {
  const [p] = await h.db.sql<{ id: string }[]>`
    INSERT INTO design_projects (owner_user_id, title, room_type)
    VALUES (${owner}, ${title}, 'bedroom') RETURNING id`;
  const photo = await file(owner, 'ai_input');
  const made = await file(owner, 'ai_output');
  const [v1] = await h.db.sql<{ id: string }[]>`
    INSERT INTO redesign_versions (project_id, user_id, number, kind, file_id, original_file_id, made_with_ai,
                                   note)
    VALUES (${p!.id}, ${owner}, 1, 'original', ${photo}, ${photo}, false, 'Call 9876543210 for keys')
    RETURNING id`;
  const [v2] = await h.db.sql<{ id: string }[]>`
    INSERT INTO redesign_versions (project_id, user_id, number, kind, file_id, original_file_id, made_with_ai)
    VALUES (${p!.id}, ${owner}, 2, 'ai_redesign', ${made}, ${photo}, true) RETURNING id`;
  await h.db
    .sql`UPDATE design_projects SET current_redesign_version_id = ${v2!.id} WHERE id = ${p!.id}`;
  return { id: p!.id, v1: v1!.id, v2: v2!.id, made };
}

const makeLink = async (token: string, versionId: string, expiry?: '7_days' | '30_days') =>
  RedesignShareCreated.parse(
    (
      await api('post', `/rooms/versions/${versionId}/shares`, token)
        .send(expiry ? { expiry } : {})
        .expect(201)
    ).body,
  );

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 12 });
  k = conversationKit(h, '9818');
  ho = await k.homeowner('Meera Iyer', 'homeowner');
  other = await k.homeowner('Arjun Nair', 'homeowner');
  pro = await k.verifiedPro('Studio Pro');
  outsider = await k.verifiedPro('Other Pro');
  await h.valkey.flushdb();
  conversationId = (await k.enquire(ho.token, pro.proId)).conversation.id;
});

afterAll(async () => {
  await h?.close();
});

beforeEach(async () => {
  const rl = await h.valkey.keys('rl:*');
  if (rl.length) await h.valkey.del(...rl);
  await setting('features.ai', { enabled: true });
  await setting('features.flags', { overrides: {} });
  await setting('ai.capabilities', {
    room_analysis: true,
    design_brief: false,
    room_redesign: true,
    moodboard: false,
  });
});

describe('share links for one redesign version (spec 6.11, D-EC-1802)', () => {
  it('W1.01 (AC-02): a level in a request body is refused and nothing is stored', async () => {
    const p = await project(ho.userId);
    const [before] = await h.db.sql<
      { n: number }[]
    >`SELECT count(*)::int AS n FROM redesign_shares`;
    await api('post', `/rooms/versions/${p.v2}/shares`, ho.token)
      .send({ expiry: '7_days', output_level: 3 })
      .expect(400);
    const [after] = await h.db.sql<{ n: number }[]>`SELECT count(*)::int AS n FROM redesign_shares`;
    expect(after!.n).toBe(before!.n);
  });

  it('AI-12 FR-4: names the style to a page that reads it, and nothing else about the settings', async () => {
    const p = await project(ho.userId);
    await settingsFor(h.db.sql, p.v2, ho.userId);
    const link = await makeLink(ho.token, p.v2);
    const open = async (feature?: string) => {
      const r = api('get', `/rooms/shared/${link.token}`);
      const res = await (feature ? r.set('x-tatva-client-features', feature) : r).expect(200);
      expect(JSON.stringify(res.body)).not.toContain(PRIVATE_WORDS);
      return SharedRedesign.parse(res.body);
    };
    await setting('features.mvx_ai_save_share', { enabled: true });
    try {
      expect('style' in (await open())).toBe(false);
      const seen = await open('concept_style');
      expect(seen.style).toBe(FIXTURE_STYLE.display_name);
      expect(JSON.stringify(seen)).not.toMatch(/warm_neutrals|Warm neutrals|evening|paint/i);
      await setting('features.mvx_ai_save_share', { enabled: false });
      expect('style' in (await open('concept_style'))).toBe(false);
    } finally {
      await setting('features.mvx_ai_save_share', { enabled: false });
    }
  });

  it('makes an unguessable link that shows that version only, without private details', async () => {
    const p = await project(ho.userId);
    const link = await makeLink(ho.token, p.v2);
    expect(link.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(link.path).toBe(`/shared/room/${link.token}`);
    const days = (Date.parse(link.expires_at) - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(29.9);
    expect(days).toBeLessThanOrEqual(30);
    // Only the hash is kept.
    const [row] = await h.db.sql<{ token_hash: string }[]>`
      SELECT token_hash FROM redesign_shares WHERE id = ${link.id}`;
    expect(row!.token_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(row!.token_hash).not.toContain(link.token);

    const open = await api('get', `/rooms/shared/${link.token}`).expect(200);
    const shared = SharedRedesign.parse(open.body);
    expect(shared).toMatchObject({
      project_title: 'Main bedroom',
      version_number: 1,
      kind: 'ai_redesign',
      made_with_ai: true,
      approved: false,
      // W1.01 (AC-01): derived on the server, level 1 for a Tatva AI picture.
      output_level: 1,
      output_level_reason: 'Made with Tatva AI',
    });
    expect(shared.image_url).toContain('display.jpg');
    expect(shared.before_url).toContain('display.jpg');
    const text = JSON.stringify(open.body);
    for (const secret of ['Meera', '9876543210', 'Call', ho.userId, p.v1, p.id])
      expect(text).not.toContain(secret);
  });

  it('shows five receivers no settings, no reference and no other version (AI-12 AC-6)', async () => {
    const opens: string[] = [];
    const hidden: string[] = ['settings', 'reference', 'prompt', 'note', 'sun-bleached teak'];
    for (let i = 0; i < 5; i += 1) {
      const p = await project(ho.userId, `Room ${i}`);
      // A later version and a private note on the shared one must not travel with it.
      const later = await file(ho.userId, 'ai_output');
      const [v3] = await h.db.sql<{ id: string }[]>`
        INSERT INTO redesign_versions (project_id, user_id, number, kind, file_id, original_file_id,
                                       made_with_ai, note)
        VALUES (${p.id}, ${ho.userId}, 3, 'ai_redesign', ${later}, ${later}, true, 'later try')
        RETURNING id`;
      await h.db.sql`UPDATE redesign_versions SET note = 'sun-bleached teak' WHERE id = ${p.v2}`;
      hidden.push(p.v1, v3!.id, later, p.id, ho.userId);
      const link = await makeLink(ho.token, p.v2, i % 2 ? '7_days' : '30_days');
      const res = await api('get', `/rooms/shared/${link.token}`).expect(200);
      SharedRedesign.parse(res.body);
      opens.push(JSON.stringify(res.body));
    }
    expect(opens).toHaveLength(5);
    for (const text of opens)
      for (const h of [...hidden, 'later try'])
        expect(text.toLowerCase(), h).not.toContain(h.toLowerCase());
  });

  it('a 7-day link ends after 7 days and says only that it ended; a wrong link is a 404', async () => {
    const p = await project(ho.userId);
    const link = await makeLink(ho.token, p.v2, '7_days');
    const days = (Date.parse(link.expires_at) - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(6.9);
    expect(days).toBeLessThanOrEqual(7);
    await h.db.sql`
      UPDATE redesign_shares SET expires_at = now() - interval '1 minute',
                                 created_at = now() - interval '8 days'
       WHERE id = ${link.id}`;
    // AI-12 AC-3: 410 in 10 of 10 tries, with nothing about the design or its owner.
    for (let i = 0; i < 10; i++) {
      const ended = await api('get', `/rooms/shared/${link.token}`).expect(410);
      expect(ended.body.error.code).toBe('LINK_EXPIRED');
      expect(JSON.stringify(ended.body)).not.toMatch(/Main bedroom|Meera/);
    }
    const missing = await api('get', `/rooms/shared/${'A'.repeat(43)}`).expect(404);
    const malformed = await api('get', '/rooms/shared/not-a-token').expect(404);
    expect(missing.body.error.code).toBe('NOT_FOUND');
    expect(malformed.body.error.message).toBe(missing.body.error.message);
    // An ended link is not counted as shared.
    const sharing = RedesignSharing.parse(
      (await api('get', `/rooms/projects/${p.id}/sharing`, ho.token).expect(200)).body,
    );
    expect(sharing.links).toEqual([]);
  });

  it('stopping a link works at once and is idempotent; others cannot stop it', async () => {
    const p = await project(ho.userId);
    const link = await makeLink(ho.token, p.v2);
    await api('get', `/rooms/shared/${link.token}`).expect(200);
    await api('delete', `/rooms/versions/${p.v2}/shares/${link.id}`, other.token).expect(404);
    await api('delete', `/rooms/versions/${p.v2}/shares/${link.id}`, ho.token).expect(204);
    await api('delete', `/rooms/versions/${p.v2}/shares/${link.id}`, ho.token).expect(204);
    await api('get', `/rooms/shared/${link.token}`).expect(410);
    const [audit] = await h.db.sql<{ n: number }[]>`
      SELECT count(*)::int AS n FROM audit_log
       WHERE action = 'redesign_share.revoke' AND entity_id = ${p.id}`;
    expect(audit!.n).toBe(1);
    // The audit rows never hold the token.
    const rows = await h.db.sql<{ after: unknown }[]>`
      SELECT after FROM audit_log WHERE entity_id = ${p.id}`;
    expect(JSON.stringify(rows)).not.toContain(link.token);
  });

  it('AI-12: stop sharing this design ends every link of the version at once, once, for the owner only', async () => {
    const p = await project(ho.userId);
    const a = await makeLink(ho.token, p.v2);
    const b = await makeLink(ho.token, p.v2);
    const second = await project(ho.userId, 'Guest room');
    const kept = await makeLink(ho.token, second.v2);
    await api('post', `/rooms/versions/${p.v2}/shares/revoke-all`, other.token).expect(404);
    const res = await api('post', `/rooms/versions/${p.v2}/shares/revoke-all`, ho.token).expect(
      200,
    );
    expect(res.body).toEqual({ revoked: 2 });
    await api('get', `/rooms/shared/${a.token}`).expect(410);
    await api('get', `/rooms/shared/${b.token}`).expect(410);
    // A link to another design is not touched.
    await api('get', `/rooms/shared/${kept.token}`).expect(200);
    // Idempotent: nothing left to stop, and no second audit row.
    const again = await api('post', `/rooms/versions/${p.v2}/shares/revoke-all`, ho.token).expect(
      200,
    );
    expect(again.body).toEqual({ revoked: 0 });
    const [audit] = await h.db.sql<{ n: number }[]>`
      SELECT count(*)::int AS n FROM audit_log
       WHERE action = 'redesign_share.revoke_all' AND entity_id = ${p.id}`;
    expect(audit!.n).toBe(1);
  });

  it('AI-12: a link of 1, 7 or 14 days, only while Save and share is on', async () => {
    const p = await project(ho.userId);
    const make = (expires_in_days: number) =>
      api('post', `/rooms/versions/${p.v2}/shares`, ho.token).send({ expires_in_days });
    // Off: refused, and no link is made.
    expect((await make(14).expect(404)).body.error.code).toBe('FEATURE_OFF');
    await setting('features.mvx_ai_save_share', { enabled: true });
    await setting('features.ai_workspace', { enabled: true });
    for (const days of [1, 7, 14]) {
      const link = RedesignShareCreated.parse((await make(days).expect(201)).body);
      const life = (Date.parse(link.expires_at) - Date.now()) / 86_400_000;
      expect(life).toBeGreaterThan(days - 0.1);
      expect(life).toBeLessThanOrEqual(days);
    }
    await make(30).expect(400);
    await setting('features.mvx_ai_save_share', { enabled: false });
    const [n] = await h.db.sql<{ n: number }[]>`
      SELECT count(*)::int AS n FROM redesign_shares WHERE version_id = ${p.v2}`;
    expect(n!.n).toBe(3);
  });

  it('a deleted project, a gone image or a switched-off area closes every link', async () => {
    const p = await project(ho.userId);
    const link = await makeLink(ho.token, p.v2);
    await h.db.sql`UPDATE files SET moderation_status = 'removed' WHERE id = ${p.made}`;
    await api('get', `/rooms/shared/${link.token}`).expect(404);
    await h.db.sql`UPDATE files SET moderation_status = 'approved' WHERE id = ${p.made}`;
    await setting('features.flags', { overrides: { sharing: false } });
    await api('get', `/rooms/shared/${link.token}`).expect(404);
    await api('post', `/rooms/versions/${p.v2}/shares`, ho.token).send({}).expect(404);
    await setting('features.flags', { overrides: {} });
    await api('get', `/rooms/shared/${link.token}`).expect(200);
    await h.db.sql`UPDATE design_projects SET deleted_at = now() WHERE id = ${p.id}`;
    await api('get', `/rooms/shared/${link.token}`).expect(404);
  });

  it('only the owner makes links, and a project has at most 10 live links', async () => {
    const p = await project(ho.userId);
    await api('post', `/rooms/versions/${p.v2}/shares`, other.token).send({}).expect(404);
    await api('post', `/rooms/versions/${p.v2}/shares`, pro.token).send({}).expect(403);
    await api('post', `/rooms/versions/${p.v2}/shares`, ho.token)
      .send({ expiry: 'never' })
      .expect(400);
    for (let i = 0; i < 10; i++) await makeLink(ho.token, i % 2 ? p.v1 : p.v2);
    const over = await api('post', `/rooms/versions/${p.v2}/shares`, ho.token).send({}).expect(429);
    expect(codeOf(over.body)).toBe('REDESIGN_SHARE_LIMIT_REACHED');
  });
});

describe('approval by name (spec 12.11 rule 3, D-EC-1806)', () => {
  it('needs an explicit confirm, records who and when, and can be withdrawn', async () => {
    const p = await project(ho.userId);
    await api('post', `/rooms/versions/${p.v2}/approve`, ho.token).send({}).expect(400);
    await api('post', `/rooms/versions/${p.v2}/approve`, other.token)
      .send({ confirm: true })
      .expect(404);
    const approved = RedesignSharing.parse(
      (
        await api('post', `/rooms/versions/${p.v2}/approve`, ho.token)
          .send({ confirm: true })
          .expect(200)
      ).body,
    );
    expect(approved.approval).toMatchObject({
      version_id: p.v2,
      version_number: 1,
      approved_by_first_name: 'Meera',
      approved_by_me: true,
    });
    const [db] = await h.db.sql<{ by: string | null }[]>`
      SELECT approved_by_user_id AS by FROM design_projects WHERE id = ${p.id}`;
    expect(db!.by).toBe(ho.userId);
    const link = await makeLink(ho.token, p.v2);
    expect(
      SharedRedesign.parse((await api('get', `/rooms/shared/${link.token}`).expect(200)).body)
        .approved,
    ).toBe(true);
    const withdrawn = RedesignSharing.parse(
      (await api('post', `/rooms/projects/${p.id}/approval/withdraw`, ho.token).expect(200)).body,
    );
    expect(withdrawn.approval).toBeNull();
    const actions = await h.db.sql<{ action: string; actor_type: string }[]>`
      SELECT action, actor_type FROM audit_log
       WHERE entity_id = ${p.id} AND action LIKE 'redesign_version.%' ORDER BY created_at`;
    expect(actions).toEqual([
      { action: 'redesign_version.approve', actor_type: 'user' },
      { action: 'redesign_version.approval_withdraw', actor_type: 'user' },
    ]);
    // W0.04: withdrawing again with nothing approved changes nothing.
    await api('post', `/rooms/projects/${p.id}/approval/withdraw`, ho.token).expect(200);
    const chain = await h.db.sql<{ decision: string; version: number }[]>`
      SELECT decision, subject_version AS version FROM approvals
       WHERE subject_kind = 'redesign' AND subject_id = ${p.id} ORDER BY decided_at`;
    expect(chain.map((r) => [r.decision, r.version])).toEqual([
      ['approved', 2],
      ['withdrawn', 2],
    ]);
  });

  it('W0.04 (AC-04): approving a newer version supersedes the old approval; both rows remain', async () => {
    const p = await project(ho.userId);
    const approve = (v: string) =>
      api('post', `/rooms/versions/${v}/approve`, ho.token).send({ confirm: true }).expect(200);
    await approve(p.v1);
    // The same version again: no new row.
    await approve(p.v1);
    await approve(p.v2);
    const rows = await h.db.sql<
      { id: string; decision: string; version: number; supersedes_id: string | null; ref: string }[]
    >`
      SELECT id, decision, subject_version AS version, supersedes_id, subject_ref_id AS ref FROM approvals
       WHERE subject_kind = 'redesign' AND subject_id = ${p.id} ORDER BY decided_at`;
    expect(rows.map((r) => [r.decision, r.version, r.ref])).toEqual([
      ['approved', 1, p.v1],
      ['superseded', 1, p.v1],
      ['approved', 2, p.v2],
    ]);
    expect(rows[1]!.supersedes_id).toBe(rows[0]!.id);
    expect(rows[2]!.supersedes_id).toBe(rows[1]!.id);
    // AC-09: this room design has no home project, so the rows carry none and the integrity
    // report lists them; the flow answered exactly as before.
    const [hp] = await h.db.sql<{ n: number }[]>`
      SELECT count(*)::int AS n FROM approvals
       WHERE subject_kind = 'redesign' AND subject_id = ${p.id} AND home_project_id IS NULL`;
    expect(hp!.n).toBe(3);
    const report = await runSpineIntegrityReport(h.db.sql);
    expect(report.approvals_without_project).toBeGreaterThanOrEqual(3);
  });

  it('the record keeps the stored number; the project history shows the number seen elsewhere', async () => {
    const p = await project(ho.userId);
    const [home] = await h.db.sql<{ id: string }[]>`
      INSERT INTO home_projects (owner_user_id, name) VALUES (${ho.userId}, 'Iyer flat') RETURNING id`;
    await h.db.sql`UPDATE design_projects SET home_project_id = ${home!.id} WHERE id = ${p.id}`;
    await api('post', `/rooms/versions/${p.v2}/approve`, ho.token)
      .send({ confirm: true })
      .expect(200);
    const [row] = await h.db.sql<{ version: number }[]>`
      SELECT subject_version AS version FROM approvals WHERE subject_id = ${p.id}`;
    expect(row!.version).toBe(2);
    await setting('features.project_spine', { enabled: true });
    try {
      const list = await api('get', `/home-projects/${home!.id}/approvals`, ho.token).expect(200);
      expect(list.body.data).toMatchObject([
        { subject_kind: 'redesign', subject_id: p.id, subject_version: 1 },
      ]);
    } finally {
      await setting('features.project_spine', { enabled: false });
    }
  });
});

describe('send a version to a professional (spec 12.10 rule 4, D-EC-1804)', () => {
  it('posts the plain line, idempotently, and the professional sees that version only', async () => {
    const p = await project(ho.userId);
    const key = randomUUID();
    const send = () =>
      request(server())
        .post(`/api/v1/rooms/versions/${p.v2}/send`)
        .set(bearer(ho.token))
        .set('Idempotency-Key', key)
        .send({ conversation_id: conversationId, note: 'What do you think?' });
    const first = await send().expect(201);
    const msg = Message.parse(first.body);
    expect(msg.kind).toBe('text');
    expect(msg.body).toMatch(
      /^Meera sent a room design: Main bedroom, version 1\. Open it on the web: /,
    );
    const share = /\/rooms\/received\/([0-9a-f-]{36})\/([0-9a-f-]{36})$/.exec(msg.body!);
    expect(share![1]).toBe(conversationId);
    const replay = await send().expect(201);
    expect(replay.headers['idempotent-replayed']).toBe('true');
    expect(Message.parse(replay.body).id).toBe(msg.id);
    const [stored] = await h.db.sql<{ kind: string; card: Record<string, unknown> }[]>`
      SELECT kind::text AS kind, card FROM messages WHERE id = ${msg.id}`;
    expect(stored!.kind).toBe('redesign');
    expect(stored!.card).toMatchObject({ type: 'redesign', version_id: p.v2, version_number: 1 });

    // The professional reads it in the conversation, as a plain line, and through the share.
    const list = await request(server())
      .get(`/api/v1/conversations/${conversationId}/messages`)
      .set(bearer(pro.token))
      .expect(200);
    const seen = (list.body.data as Message[]).find((m) => m.id === msg.id)!;
    expect(seen).toMatchObject({ kind: 'text', sender: 'counterpart' });
    const received = ReceivedRedesign.parse(
      (await api('get', `/rooms/received/${conversationId}/${share![2]}`, pro.token).expect(200))
        .body,
    );
    expect(received).toMatchObject({
      version_number: 1,
      made_with_ai: true,
      homeowner_first_name: 'Meera',
    });
    const people = await h.db.sql<{ phone: string }[]>`
      SELECT phone FROM users WHERE id IN ${h.db.sql([ho.userId, other.userId, pro.userId, outsider.userId])}`;
    expect(people).toHaveLength(4);
    expect(phonesIn(received, ['9876543210', ...people.map((u) => u.phone)])).toEqual([]);
    // Another professional, or someone outside the conversation, gets the same 404.
    await api('get', `/rooms/received/${conversationId}/${share![2]}`, outsider.token).expect(404);
    await api('get', `/rooms/received/${conversationId}/${share![2]}`, other.token).expect(404);

    // The owner sees who it went to, and stopping it closes the professional's view at once.
    const sharing = RedesignSharing.parse(
      (await api('get', `/rooms/projects/${p.id}/sharing`, ho.token).expect(200)).body,
    );
    expect(sharing.conversations).toEqual([
      expect.objectContaining({
        id: share![2],
        version_number: 1,
        conversation_id: conversationId,
        professional_name: 'Studio Pro',
      }),
    ]);
    await api('delete', `/rooms/versions/${p.v2}/shares/${share![2]}`, ho.token).expect(204);
    await api('get', `/rooms/received/${conversationId}/${share![2]}`, pro.token).expect(404);
  });

  it('refuses a conversation that is not theirs, a non-owner, and a note with a number', async () => {
    const p = await project(ho.userId);
    const other1 = await api('post', `/rooms/versions/${p.v2}/send`, other.token)
      .send({ conversation_id: conversationId })
      .expect(404);
    expect(codeOf(other1.body)).toBe('NOT_FOUND');
    const mine = await project(other.userId, 'Kitchen');
    const notParticipant = await api('post', `/rooms/versions/${mine.v2}/send`, other.token)
      .send({ conversation_id: conversationId })
      .expect(422);
    expect(codeOf(notParticipant.body)).toBe('REDESIGN_SEND_TARGET_INVALID');
    const blocked = await api('post', `/rooms/versions/${p.v2}/send`, ho.token)
      .send({ conversation_id: conversationId, note: 'Call me on 9876543210' })
      .expect(422);
    expect(codeOf(blocked.body)).toBe('BLOCKED_TEXT');
  });
});

describe('AI-12 FR-5: a sent design as a card in the conversation', () => {
  it('is the card for a client that draws it, the plain line for the rest, and says when it stopped', async () => {
    const p = await project(ho.userId);
    const draws = (r: request.Test) => r.set('x-tatva-message-kinds', 'redesign');
    const sent = Message.parse(
      (
        await draws(api('post', `/rooms/versions/${p.v2}/send`, ho.token))
          .send({ conversation_id: conversationId })
          .expect(201)
      ).body,
    );
    expect(sent.kind).toBe('redesign');
    const read = async (asCard: boolean) => {
      const r = api('get', `/conversations/${conversationId}/messages`, pro.token);
      const res = await (asCard ? draws(r) : r).expect(200);
      return (res.body.data as Message[]).find((m) => m.id === sent.id)!;
    };
    const card = Message.parse(await read(true));
    expect(card).toMatchObject({ kind: 'redesign', sender: 'counterpart', body: null });
    expect(card.redesign).toMatchObject({
      title: 'Main bedroom',
      version_number: 1,
      made_with_ai: true,
      shared: true,
    });
    expect(card.redesign!.made_at).toMatch(/Z$/);
    // An installed app reads what it always has, with no new key.
    const old = await read(false);
    expect(old).toMatchObject({ kind: 'text' });
    expect(old.body).toContain('Meera sent a room design: Main bedroom, version 1.');
    expect(old).not.toHaveProperty('redesign');

    const inbox = async (asCard: boolean) => {
      const r = api('get', '/conversations', pro.token);
      const res = await (asCard ? draws(r) : r).expect(200);
      return (res.body.data as { id: string; last_message: Record<string, unknown> }[]).find(
        (c) => c.id === conversationId,
      )!.last_message;
    };
    expect(await inbox(true)).toMatchObject({
      kind: 'redesign',
      snippet: 'Sent a Tatva AI concept: Main bedroom',
    });
    expect(await inbox(false)).toMatchObject({ kind: 'text' });
    expect((await inbox(false)).snippet).toContain('Meera sent a room design');

    await api(
      'delete',
      `/rooms/versions/${p.v2}/shares/${card.redesign!.share_id}`,
      ho.token,
    ).expect(204);
    expect((await read(true)).redesign).toMatchObject({ shared: false, made_at: null });
  });
});

describe('AI-12 FR-5: send a version to a person on the home project', () => {
  const people = async (versionId: string, token = ho.token) =>
    RedesignPeople.parse(
      (await api('get', `/rooms/versions/${versionId}/people`, token).expect(200)).body,
    );
  const sendTo = (versionId: string, body: object, token = ho.token) =>
    api('post', `/rooms/versions/${versionId}/people`, token).send(body);
  const notices = (userId: string) => h.db.sql<
    { title: string; body: string; deep_link: string; entity_id: string }[]
  >`SELECT title, body, deep_link, entity_id FROM notifications
     WHERE user_id = ${userId} AND event_code = 'NTF-63' ORDER BY id`;
  let home: string;

  beforeEach(async () => {
    await setting('features.mvx_ai_save_share', { enabled: true });
    await h.db.sql`DELETE FROM notifications WHERE event_code = 'NTF-63'`;
    const [row] = await h.db.sql<{ id: string }[]>`
      INSERT INTO home_projects (owner_user_id, name) VALUES (${ho.userId}, 'Our flat') RETURNING id`;
    home = row!.id;
    await h.db.sql`
      INSERT INTO project_members (project_id, user_id, role, status, invited_by)
      VALUES (${home}, ${other.userId}, 'viewer', 'active', ${ho.userId}),
             (${home}, ${pro.userId}, 'professional', 'active', ${ho.userId})`;
  });
  afterEach(async () => {
    await setting('features.mvx_ai_save_share', { enabled: false });
  });
  const onHome = async () => {
    const p = await project(ho.userId);
    await h.db.sql`UPDATE design_projects SET home_project_id = ${home} WHERE id = ${p.id}`;
    return p;
  };

  it('lists the people, sends with a note, tells them once, and they read that version', async () => {
    const p = await onHome();
    const before = await people(p.v2);
    expect(before.project).toEqual({ id: home, name: 'Our flat' });
    expect(before.data.map((x) => [x.user_id, x.first_name, x.role, x.share]).sort()).toEqual(
      [
        [other.userId, 'Arjun', 'viewer', null],
        [pro.userId, expect.any(String), 'professional', null],
      ].sort(),
    );

    const after = RedesignPeople.parse(
      (await sendTo(p.v2, { user_id: other.userId, note: 'Do you like the lamp?' }).expect(200))
        .body,
    );
    const share = after.data.find((x) => x.user_id === other.userId)!.share!;
    const [notice] = await notices(other.userId);
    expect(notice).toEqual({
      title: 'Meera sent you a Tatva AI concept',
      body: 'Open it to see the picture.',
      deep_link: `/rooms/sent-to-me/${share.id}`,
      entity_id: share.id,
    });
    const got = RedesignFromPerson.parse(
      (await api('get', `/rooms/sent-to-me/${share.id}`, other.token).expect(200)).body,
    );
    expect(got).toMatchObject({
      from_first_name: 'Meera',
      note: 'Do you like the lamp?',
      made_with_ai: true,
      version_number: 1,
    });
    // The owner's own note on the photo, with its number, is never in it.
    expect(JSON.stringify(got)).not.toContain('9876543210');

    // Again: the same send with the new words, and no second notice.
    const again = RedesignPeople.parse(
      (await sendTo(p.v2, { user_id: other.userId }).expect(200)).body,
    );
    expect(again.data.find((x) => x.user_id === other.userId)!.share!.id).toBe(share.id);
    expect(await notices(other.userId)).toHaveLength(1);
    const events = await h.db.sql<{ action: string; actor_id: string }[]>`
      SELECT action, actor_id FROM audit_log
       WHERE entity_id = ${p.id} AND action = 'redesign_share.member_send'`;
    expect(events.map((e) => e.actor_id)).toEqual([ho.userId, ho.userId]);

    // Installed apps read the sharing view strictly: nothing about this in it.
    const view = (await api('get', `/rooms/projects/${p.id}/sharing`, ho.token).expect(200)).body;
    expect(RedesignSharing.parse(view)).toMatchObject({ links: [], conversations: [] });
  });

  it('opens for that person only, and ends when stopped, when they leave or when blocked', async () => {
    const p = await onHome();
    const sent = async (userId: string) =>
      RedesignPeople.parse((await sendTo(p.v2, { user_id: userId }).expect(200)).body).data.find(
        (x) => x.user_id === userId,
      )!.share!.id;
    const toOther = await sent(other.userId);
    const toPro = await sent(pro.userId);
    const open = (shareId: string, token: string) =>
      api('get', `/rooms/sent-to-me/${shareId}`, token);
    await open(toPro, pro.token).expect(200);
    await open(toOther, pro.token).expect(404);
    await open(toOther, outsider.token).expect(404);

    await h.db.sql`
      UPDATE project_members SET status = 'removed' WHERE project_id = ${home} AND user_id = ${pro.userId}`;
    await open(toPro, pro.token).expect(404);

    await h.db.sql`
      INSERT INTO blocks (blocker_user_id, blocked_user_id) VALUES (${other.userId}, ${ho.userId})`;
    await open(toOther, other.token).expect(404);
    expect((await people(p.v2)).data).toEqual([]);
    await h.db.sql`DELETE FROM blocks WHERE blocker_user_id = ${other.userId}`;

    await open(toOther, other.token).expect(200);
    const stopped = await api('post', `/rooms/versions/${p.v2}/shares/revoke-all`, ho.token).expect(
      200,
    );
    expect(stopped.body).toEqual({ revoked: 2 });
    await open(toOther, other.token).expect(404);
  });

  it('refuses a stranger, a number in the note, a design on no project, and is 404 while off', async () => {
    const p = await onHome();
    const stranger = await sendTo(p.v2, { user_id: outsider.userId }).expect(422);
    expect(codeOf(stranger.body)).toBe('REDESIGN_SEND_TARGET_INVALID');
    const self = await sendTo(p.v2, { user_id: ho.userId }).expect(422);
    expect(codeOf(self.body)).toBe('REDESIGN_SEND_TARGET_INVALID');
    const number = await sendTo(p.v2, {
      user_id: other.userId,
      note: 'Call me on 9876543210',
    }).expect(422);
    expect(codeOf(number.body)).toBe('BLOCKED_TEXT');
    await sendTo(p.v2, { user_id: other.userId }, other.token).expect(404);

    const loose = await project(ho.userId, 'Study');
    expect(await people(loose.v2)).toEqual({ project: null, data: [] });
    expect(codeOf((await sendTo(loose.v2, { user_id: other.userId }).expect(422)).body)).toBe(
      'REDESIGN_SEND_TARGET_INVALID',
    );

    await setting('features.mvx_ai_save_share', { enabled: false });
    await api('get', `/rooms/versions/${p.v2}/people`, ho.token).expect(404);
    await sendTo(p.v2, { user_id: other.userId }).expect(404);
    expect(await notices(other.userId)).toEqual([]);
  });
});

describe('web session on the sharing routes (003a gap, D-EC-1801)', () => {
  beforeAll(async () => {
    await setWebSignin(h, true);
  });

  it('the owner manages links with the cookie; a write without CSRF is refused', async () => {
    const m = await webSignIn(h, '9818900001');
    await h.db
      .sql`INSERT INTO user_roles (user_id, role) VALUES (${m.userId}, 'homeowner') ON CONFLICT DO NOTHING`;
    await h.db.sql`UPDATE users SET active_role = 'homeowner' WHERE id = ${m.userId}`;
    const p = await project(m.userId, 'Study');
    const made = await webWrite(h, m, 'post', `/api/v1/rooms/versions/${p.v2}/shares`)
      .send({})
      .expect(201);
    expect(RedesignShareCreated.parse(made.body).version_id).toBe(p.v2);
    await webGet(h, m, `/api/v1/rooms/projects/${p.id}/sharing`).expect(200);
    await request(server())
      .post(`/api/v1/rooms/versions/${p.v2}/shares`)
      .set('Cookie', m.cookie)
      .set('Origin', WEB_ORIGIN)
      .send({})
      .expect(403);
  });

  it('the professional opens a received design on the web with the cookie', async () => {
    const p = await project(ho.userId, 'Guest room');
    const msg = Message.parse(
      (
        await api('post', `/rooms/versions/${p.v2}/send`, ho.token)
          .send({ conversation_id: conversationId })
          .expect(201)
      ).body,
    );
    const path = /\/rooms\/received\/[0-9a-f-]{36}\/[0-9a-f-]{36}$/.exec(msg.body!)![0];
    const [u] = await h.db.sql<
      { phone: string }[]
    >`SELECT phone FROM users WHERE id = ${pro.userId}`;
    const m = await webSignIn(h, u!.phone.replace(/^\+91/, ''));
    expect(m.userId).toBe(pro.userId);
    await request(server()).get(`/api/v1${path}`).expect(401);
    const r = await webGet(h, m, `/api/v1${path}`).expect(200);
    expect(ReceivedRedesign.parse(r.body).project_title).toBe('Guest room');
  });
});

describe('home project people and checklist (spec 12.11 rule 1, EC-J-06)', () => {
  beforeAll(async () => {
    await h.db
      .sql`UPDATE settings SET value = '{"enabled":true}'::jsonb WHERE key = 'features.plan_studio'`;
  });

  async function homeProject() {
    return HomeProjectDetail.parse(
      (await api('post', '/home-projects', ho.token).send({ name: 'Our house' }).expect(201)).body,
    );
  }

  it('shows the owner and each invited person with their role, never a full number', async () => {
    const hp = await homeProject();
    const [plan] = await h.db.sql<{ id: string }[]>`
      INSERT INTO home_plans (owner_user_id, project_id, title, current_version)
      VALUES (${ho.userId}, ${hp.id}, 'Ground floor', 0) RETURNING id`;
    await h.db.sql`
      INSERT INTO plan_members (plan_id, user_id, role, status, invited_by)
      VALUES (${plan!.id}, ${other.userId}, 'commenter', 'active', ${ho.userId})`;
    await h.db.sql`
      INSERT INTO plan_members (plan_id, invited_phone_hash, invited_phone_last4, role, status, invited_by)
      VALUES (${plan!.id}, ${'f'.repeat(64)}, '4321', 'viewer', 'invited', ${ho.userId})`;
    const people = HomeProjectPeople.parse(
      (await api('get', `/home-projects/${hp.id}/people`, ho.token).expect(200)).body,
    );
    expect(people.people).toEqual([
      expect.objectContaining({ role: 'owner', first_name: 'Meera', is_me: true }),
      expect.objectContaining({
        role: 'commenter',
        status: 'active',
        first_name: 'Arjun',
        phone_last4: null,
        plans: [{ plan_id: plan!.id, title: 'Ground floor' }],
      }),
      expect.objectContaining({ role: 'viewer', status: 'invited', phone_last4: '4321' }),
    ]);
    expect(JSON.stringify(people.people.map((x) => x.phone_last4))).not.toMatch(/\d{5,}/);
    const [hash] = await h.db.sql<
      { phone: string }[]
    >`SELECT phone FROM users WHERE id = ${other.userId}`;
    expect(JSON.stringify(people)).not.toContain(hash!.phone.slice(-10));
    await api('get', `/home-projects/${hp.id}/people`, other.token).expect(404);
  });

  it('keeps a checklist with only the dates the owner typed; ticking records who', async () => {
    const hp = await homeProject();
    const added = HomeProjectSteps.parse(
      (
        await api('post', `/home-projects/${hp.id}/steps`, ho.token)
          .send({ title: 'Soil test', who: 'Site engineer' })
          .expect(201)
      ).body,
    );
    expect(added.items).toEqual([
      expect.objectContaining({
        title: 'Soil test',
        who: 'Site engineer',
        due_on: null,
        done: false,
      }),
    ]);
    const second = HomeProjectSteps.parse(
      (
        await api('post', `/home-projects/${hp.id}/steps`, ho.token)
          .send({ title: 'Approve the plan with the architect', due_on: '2027-01-15' })
          .expect(201)
      ).body,
    );
    expect(second.items.map((s) => s.due_on)).toEqual([null, '2027-01-15']);
    const stepId = second.items[0]!.id;
    const ticked = HomeProjectSteps.parse(
      (
        await api('patch', `/home-projects/${hp.id}/steps/${stepId}`, ho.token)
          .send({ done: true })
          .expect(200)
      ).body,
    );
    expect(ticked.items[0]).toMatchObject({ done: true, done_by_first_name: 'Meera' });
    await api('post', `/home-projects/${hp.id}/steps`, ho.token)
      .send({ title: 'Call', who: '98765 43210' })
      .expect(400);
    await api('patch', `/home-projects/${hp.id}/steps/${stepId}`, other.token)
      .send({ done: false })
      .expect(404);
    await api('delete', `/home-projects/${hp.id}/steps/${stepId}`, ho.token).expect(204);
    await api('post', `/home-projects/${hp.id}/archive`, ho.token).expect(200);
    const archived = await api('post', `/home-projects/${hp.id}/steps`, ho.token)
      .send({ title: 'More' })
      .expect(409);
    expect(codeOf(archived.body)).toBe('PROJECT_ARCHIVED');
  });
});

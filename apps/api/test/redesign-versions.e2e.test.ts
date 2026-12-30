import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { INTAKE_FIXTURES } from '@tatva/ai';
import {
  ErrorEnvelope,
  RedesignVersion,
  RedesignVersionList,
  RoomPhotoSet,
  RoomRedesign,
} from '@tatva/contracts';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createHarness, type Harness } from './harness';
import { bearer, memberFactory } from './member';
import { sha, uploads } from './uploads';

/**
 * EC-011 versions of a room redesign (home design ecosystem Prompt 011). The person's photo is the
 * first version, every kept variation is another, restore moves the current pointer with a check
 * that nothing changed meanwhile, duplicate starts a new project, and notes are the person's own.
 * Versions are never overwritten (D-EC-1101). J-30's results are written as the worker leaves them.
 */

let h: Harness;
let ho: { token: string; userId: string };
let other: { token: string; userId: string };
let pro: { token: string; userId: string };
let up: ReturnType<typeof uploads>;
let routes: Record<string, Record<string, unknown>>;
let providers: Record<string, Record<string, unknown>>;

const server = () => h.app.getHttpServer();
const FIXTURES = join(__dirname, 'ai/fixtures');
const okBytes = readFileSync(join(FIXTURES, INTAKE_FIXTURES.find((f) => f.name === 'ok')!.file));
const code = (body: unknown) => ErrorEnvelope.parse(body).error;
const setting = (key: string, value: unknown) =>
  h.db
    .sql`INSERT INTO settings (key, value, description) VALUES (${key}, ${JSON.stringify(value)}::jsonb, 'test')
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
const api = (method: 'get' | 'post' | 'patch' | 'delete', path: string, token: string) => {
  const agent = request(server());
  return agent[method](`/api/v1${path}`).set(bearer(token)).set('Idempotency-Key', randomUUID());
};

/** Uploaded, completed and scanned clean, as J-12 leaves an `ai_input` photo. */
async function photo(token: string): Promise<string> {
  // A distinct byte at the end keeps every photo's sha256 apart (the gateway dedupes on it).
  const bytes = Buffer.concat([okBytes, Buffer.from(randomUUID())]);
  const created = await request(server())
    .post('/api/v1/files')
    .set(bearer(token))
    .send({ purpose: 'ai_input', mime: 'image/png', size_bytes: bytes.length, sha256: sha(bytes) })
    .expect(201);
  const sent = await up.upload(created.body.upload as Parameters<typeof up.upload>[0], bytes, {
    'Content-Type': 'image/png',
  });
  expect(sent.status).toBe(204);
  await request(server())
    .post(`/api/v1/files/${created.body.file_id}/complete`)
    .set(bearer(token))
    .expect(202);
  await up.processed(created.body.file_id, 'pending');
  await h.db.sql`UPDATE files SET width = 2000, height = 1500 WHERE id = ${created.body.file_id}`;
  return created.body.file_id as string;
}

/** A saved room of `n` photos; the first is the main view. */
async function room(token: string, n = 2): Promise<{ setId: string; fileIds: string[] }> {
  const fileIds: string[] = [];
  for (let i = 0; i < n; i++) fileIds.push(await photo(token));
  const set = RoomPhotoSet.parse(
    (await api('post', '/rooms/photo-sets', token).send({ file_ids: fileIds }).expect(201)).body,
  );
  return { setId: set.id, fileIds };
}

/** The worker's result: `n` stored variations and the run done (as J-30 leaves it). */
async function finish(token: string, runId: string, n: number): Promise<string[]> {
  const ids: string[] = [];
  for (let i = 0; i < n; i++) {
    const fileId = await photo(token);
    await h.db.sql`
      INSERT INTO ai_run_outputs (run_id, variant_index, file_id) VALUES (${runId}, ${i}, ${fileId})`;
    ids.push(fileId);
  }
  await h.db
    .sql`UPDATE ai_runs SET status = 'done', images_out = ${n}, finished_at = now() WHERE id = ${runId}`;
  return ids;
}

const start = (token: string, body: Record<string, unknown>) =>
  api('post', '/rooms/redesigns', token).send(body);

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 11 });
  up = uploads(h);
  const member = memberFactory(h, '9883');
  ho = await member('Meera Iyer', 'homeowner');
  other = await member('Arjun Nair', 'homeowner');
  pro = await member('Sana Kapoor', 'professional');
  const [n] = await h.db.sql<
    { id: string }[]
  >`SELECT id FROM legal_notices WHERE kind = 'ai_processing'`;
  await setting('features.ai', { enabled: true });
  for (const p of [ho, other]) {
    await api('post', '/me/consents', p.token)
      .send({ action: 'given', consents: [{ notice_id: n!.id, purposes: ['ai_processing'] }] })
      .expect(201);
  }
  const [r] = await h.db.sql<{ value: Record<string, Record<string, unknown>> }[]>`
    SELECT value FROM settings WHERE key = 'ai.routes'`;
  routes = r!.value;
  const [p] = await h.db.sql<{ value: Record<string, Record<string, unknown>> }[]>`
    SELECT value FROM settings WHERE key = 'ai.providers'`;
  providers = p!.value;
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
  await setting('ai.routes', routes);
  await setting('ai.providers', providers);
  await h.db
    .sql`UPDATE ai_runs SET status = 'cancelled' WHERE status IN ('queued', 'running', 'partial')`;
});

const versions = async (token: string, projectId: string) =>
  RedesignVersionList.parse(
    (await api('get', `/rooms/projects/${projectId}/versions`, token).expect(200)).body,
  );

/** A finished redesign of a fresh room, with `n` variations. */
async function made(token: string, n = 2) {
  const { setId, fileIds } = await room(token, 1);
  const r = RoomRedesign.parse(
    (await start(token, { set_id: setId, variations: n }).expect(202)).body,
  );
  const outputs = await finish(token, r.run.id, n);
  return { photo: fileIds[0]!, runId: r.run.id, projectId: r.project_id, outputs };
}

const keep = (token: string, runId: string, fileId: string) =>
  api('post', `/rooms/redesigns/${runId}/save`, token).send({ file_id: fileId }).expect(200);

describe('redesign versions (EC-011)', () => {
  it('the photo is version 1 and current; each kept design is a new current version, nothing replaced', async () => {
    const d = await made(ho.token);
    let t = await versions(ho.token, d.projectId);
    expect(t.items.map((v) => [v.number, v.kind, v.file_id, v.made_with_ai])).toEqual([
      [1, 'original', d.photo, false],
    ]);
    expect(t.current_version_id).toBe(t.items[0]!.id);

    await keep(ho.token, d.runId, d.outputs[0]!);
    await keep(ho.token, d.runId, d.outputs[1]!);
    await keep(ho.token, d.runId, d.outputs[0]!); // the same image again: no new version
    t = await versions(ho.token, d.projectId);
    expect(t.items.map((v) => [v.number, v.kind, v.file_id])).toEqual([
      [1, 'original', d.photo],
      [2, 'ai_redesign', d.outputs[0]],
      [3, 'ai_redesign', d.outputs[1]],
    ]);
    expect(t.items.every((v) => v.original_file_id === d.photo)).toBe(true);
    expect(t.items[1]!.made_with_ai).toBe(true);
    // Keeping an image already in the timeline makes it current again.
    expect(t.current_version_id).toBe(t.items[1]!.id);
    expect(t.items.filter((v) => v.is_current)).toHaveLength(1);
  });

  it('a kept revision points back to the version it came from and keeps the first photo as "before"', async () => {
    const d = await made(ho.token);
    await keep(ho.token, d.runId, d.outputs[0]!);
    const child = RoomRedesign.parse(
      (
        await api('post', `/rooms/redesigns/${d.runId}/revise`, ho.token)
          .send({ from_file_id: d.outputs[0], description: 'a tall plant', area: 'top_left' })
          .expect(202)
      ).body,
    );
    const [out] = await finish(ho.token, child.run.id, 1);
    await keep(ho.token, child.run.id, out!);
    const t = await versions(ho.token, d.projectId);
    const v2 = t.items.find((v) => v.file_id === d.outputs[0])!;
    const v3 = t.items.find((v) => v.file_id === out)!;
    expect(v3.source_version_id).toBe(v2.id);
    expect(v3.original_file_id).toBe(d.photo);
    expect(v3.number).toBe(3);
  });

  it('a revision from a design that was never kept still knows the first photo', async () => {
    const d = await made(ho.token);
    const child = RoomRedesign.parse(
      (
        await api('post', `/rooms/redesigns/${d.runId}/revise`, ho.token)
          .send({ from_file_id: d.outputs[1], description: 'warmer' })
          .expect(202)
      ).body,
    );
    const [out] = await finish(ho.token, child.run.id, 1);
    await keep(ho.token, child.run.id, out!);
    const v = (await versions(ho.token, d.projectId)).items.find((x) => x.file_id === out)!;
    expect(v.original_file_id).toBe(d.photo);
    expect(v.source_version_id).toBeNull();
  });

  it('restore moves the current version and keeps every version; a stale view gets 409 and changes nothing', async () => {
    const d = await made(ho.token);
    await keep(ho.token, d.runId, d.outputs[0]!);
    let t = await versions(ho.token, d.projectId);
    const [v1, v2] = t.items;
    t = RedesignVersionList.parse(
      (
        await api('post', `/rooms/versions/${v1!.id}/restore`, ho.token)
          .send({ expected_current_version_id: v2!.id })
          .expect(200)
      ).body,
    );
    expect(t.current_version_id).toBe(v1!.id);
    expect(t.items).toHaveLength(2);
    // Another device still thinks version 2 is current.
    const stale = await api('post', `/rooms/versions/${v2!.id}/restore`, ho.token)
      .send({ expected_current_version_id: v2!.id })
      .expect(409);
    expect(code(stale.body).code).toBe('DESIGN_VERSION_CONFLICT');
    expect((await versions(ho.token, d.projectId)).current_version_id).toBe(v1!.id);
  });

  it('AI-12 FR-10: a version deleted while a restore waits is not made current again', async () => {
    const d = await made(ho.token);
    await keep(ho.token, d.runId, d.outputs[0]!);
    const [v1, v2] = (await versions(ho.token, d.projectId)).items;
    let restoring!: Promise<{ status: number }>;
    await h.db.sql.begin(async (tx) => {
      await tx`SELECT 1 FROM design_projects WHERE id = ${d.projectId} FOR UPDATE`;
      restoring = api('post', `/rooms/versions/${v1!.id}/restore`, ho.token)
        .send({ expected_current_version_id: v2!.id })
        .then((r) => r);
      await expect
        .poll(
          async () =>
            (
              await h.db.sql`SELECT 1 FROM pg_stat_activity
                              WHERE datname = current_database() AND wait_event_type = 'Lock'
                                AND query LIKE '%current_redesign_version_id AS current%'`
            ).length,
        )
        .toBe(1);
      await tx`UPDATE redesign_versions SET deleted_at = now() WHERE id = ${v1!.id}`;
    });
    expect((await restoring).status).toBe(404);
    expect((await versions(ho.token, d.projectId)).current_version_id).toBe(v2!.id);
  });

  it('AI-05 AC-5: undo makes the earlier version the head and deletes 0 versions, redo restores it, 10 of 10', async () => {
    const d = await made(ho.token);
    await keep(ho.token, d.runId, d.outputs[0]!);
    await keep(ho.token, d.runId, d.outputs[1]!);
    const before = (await versions(ho.token, d.projectId)).items;
    const [, earlier, head] = before;
    const rows = async () =>
      h.db.sql<{ id: string; file_id: string }[]>`
        SELECT id, file_id FROM redesign_versions WHERE project_id = ${d.projectId} ORDER BY number`;
    const stored = await rows();
    const move = async (to: string, from: string) =>
      RedesignVersionList.parse(
        (
          await api('post', `/rooms/versions/${to}/restore`, ho.token)
            .send({ expected_current_version_id: from })
            .expect(200)
        ).body,
      );
    for (let trial = 1; trial <= 10; trial++) {
      // Twenty presses in a second: the request limiter is not what this measures.
      const limited = await h.valkey.keys('rl:*');
      if (limited.length) await h.valkey.del(...limited);
      const undone = await move(earlier!.id, head!.id);
      expect(undone.current_version_id, `undo ${trial}`).toBe(earlier!.id);
      expect(await rows(), `undo ${trial}`).toEqual(stored);
      const redone = await move(head!.id, earlier!.id);
      expect(redone.current_version_id, `redo ${trial}`).toBe(head!.id);
      expect(redone.items.map((v) => v.id)).toEqual(before.map((v) => v.id));
    }
  });

  it('a note is set, trimmed and cleared; markup and long notes are refused', async () => {
    const d = await made(ho.token);
    const [v1] = (await versions(ho.token, d.projectId)).items;
    const set = RedesignVersion.parse(
      (
        await api('patch', `/rooms/versions/${v1!.id}`, ho.token)
          .send({ note: '  Mum likes this one  ' })
          .expect(200)
      ).body,
    );
    expect(set.note).toBe('Mum likes this one');
    const cleared = RedesignVersion.parse(
      (await api('patch', `/rooms/versions/${v1!.id}`, ho.token).send({ note: '' }).expect(200))
        .body,
    );
    expect(cleared.note).toBeNull();
    await api('patch', `/rooms/versions/${v1!.id}`, ho.token)
      .send({ note: '<b>x</b>' })
      .expect(400);
    await api('patch', `/rooms/versions/${v1!.id}`, ho.token)
      .send({ note: 'x'.repeat(501) })
      .expect(400);
  });

  it('duplicate starts a new project from a version; the old project is untouched', async () => {
    const d = await made(ho.token);
    await keep(ho.token, d.runId, d.outputs[1]!);
    const before = await versions(ho.token, d.projectId);
    const v2 = before.items[1]!;
    await api('patch', `/rooms/versions/${v2.id}`, ho.token).send({ note: 'try blue' }).expect(200);
    const copy = RedesignVersionList.parse(
      (await api('post', `/rooms/versions/${v2.id}/duplicate`, ho.token).send({}).expect(201)).body,
    );
    expect(copy.project_id).not.toBe(d.projectId);
    expect(copy.project_title).toBe('Copy of Room redesign');
    expect(copy.items.map((v) => [v.number, v.kind, v.file_id, v.made_with_ai, v.note])).toEqual([
      [1, 'copy', d.outputs[1], true, 'try blue'],
    ]);
    expect(copy.items[0]!.original_file_id).toBe(d.photo);
    expect(copy.items[0]!.source_version_id).toBe(v2.id);
    expect(copy.current_version_id).toBe(copy.items[0]!.id);
    const after = await versions(ho.token, d.projectId);
    expect(after.items.map((v) => v.id)).toEqual(before.items.map((v) => v.id));
    const named = RedesignVersionList.parse(
      (
        await api('post', `/rooms/versions/${v2.id}/duplicate`, ho.token)
          .send({ title: 'Blue bedroom' })
          .expect(201)
      ).body,
    );
    expect(named.project_title).toBe('Blue bedroom');
  });

  it('another member cannot see, restore, note or duplicate; a professional is refused; off is 404', async () => {
    const d = await made(ho.token);
    const [v1] = (await versions(ho.token, d.projectId)).items;
    await api('get', `/rooms/projects/${d.projectId}/versions`, other.token).expect(404);
    await api('post', `/rooms/versions/${v1!.id}/restore`, other.token)
      .send({ expected_current_version_id: null })
      .expect(404);
    await api('patch', `/rooms/versions/${v1!.id}`, other.token).send({ note: 'x' }).expect(404);
    await api('post', `/rooms/versions/${v1!.id}/duplicate`, other.token).send({}).expect(404);
    await api('get', `/rooms/projects/${d.projectId}/versions`, pro.token).expect(403);
    await setting('features.flags', { overrides: { ai_redesign: false } });
    await api('get', `/rooms/projects/${d.projectId}/versions`, ho.token).expect(404);
  });

  it('AI-08 AC-3: a kept version is unchanged after 10 of 10 branch, restore and refine trials', async () => {
    await setting('ai.limits', { room_redesign: { count: 100, period_days: 7, warn_at: 99 } });
    const d = await made(ho.token);
    await keep(ho.token, d.runId, d.outputs[0]!);
    const opened = await versions(ho.token, d.projectId);
    const [first, kept] = opened.items;
    const row = async () =>
      (
        await h.db.sql`SELECT v.*, f.storage_key, f.sha256, f.deleted_at AS file_deleted_at
                         FROM redesign_versions v JOIN files f ON f.id = v.file_id
                        WHERE v.id = ${kept!.id}`
      )[0];
    const before = await row();
    expect(before).toBeDefined();
    for (let trial = 1; trial <= 10; trial++) {
      await h.valkey.flushdb();
      // Branch: a new project from the kept version.
      await api('post', `/rooms/versions/${kept!.id}/duplicate`, ho.token).send({}).expect(201);
      // Refine: a revision of the kept picture, kept as a further version.
      const child = RoomRedesign.parse(
        (
          await api('post', `/rooms/redesigns/${d.runId}/revise`, ho.token)
            .send({ from_file_id: d.outputs[0], description: `warmer, trial ${trial}` })
            .expect(202)
        ).body,
      );
      const [out] = await finish(ho.token, child.run.id, 1);
      await keep(ho.token, child.run.id, out!);
      // Restore: back to the first photo, then to the kept design.
      for (const to of [first!.id, kept!.id]) {
        const now = await versions(ho.token, d.projectId);
        await api('post', `/rooms/versions/${to}/restore`, ho.token)
          .send({ expected_current_version_id: now.current_version_id })
          .expect(200);
      }
      expect(await row(), `trial ${trial}`).toEqual(before);
      expect((await versions(ho.token, d.projectId)).items).toHaveLength(2 + trial);
    }
  }, 120_000);

  it('versions work without a provider key: nothing here calls the AI', async () => {
    const d = await made(ho.token);
    await keep(ho.token, d.runId, d.outputs[0]!);
    // No provider enabled on the redesign route: starting a redesign would now say not_set_up.
    await setting('ai.routes', {
      ...routes,
      room_redesign: { ...routes.room_redesign, primary: 'gemini' },
    });
    await setting('ai.providers', { ...providers, gemini: { ...providers.fake, enabled: true } });
    const t = await versions(ho.token, d.projectId);
    await api('post', `/rooms/versions/${t.items[0]!.id}/restore`, ho.token)
      .send({ expected_current_version_id: t.current_version_id })
      .expect(200);
  });
});

describe('deleting one version (AI-12 FR-10, FR-11)', () => {
  const on = () => setting('features.flags', { overrides: { mvx_ai_save_share: true } });
  const audit = (projectId: string) => h.db.sql<
    { action: string; actor_id: string; after: Record<string, unknown> }[]
  >`
    SELECT action, actor_id, after FROM audit_log
     WHERE entity_type = 'design_project' AND entity_id = ${projectId} ORDER BY id`;
  const remove = (token: string, id: string) => api('delete', `/rooms/versions/${id}`, token);

  it('keeping a picture writes one audit row, however often Keep is pressed', async () => {
    const d = await made(ho.token);
    await keep(ho.token, d.runId, d.outputs[0]!);
    await keep(ho.token, d.runId, d.outputs[0]!);
    const kept = (await audit(d.projectId)).filter((a) => a.action === 'redesign_version.keep');
    const [, v2] = (await versions(ho.token, d.projectId)).items;
    expect(kept).toHaveLength(1);
    expect(kept[0]).toMatchObject({
      actor_id: ho.userId,
      after: { version_id: v2!.id, run_id: d.runId, kind: 'ai_redesign' },
    });
  });

  it('takes the picture off the design, its results, its links and the project record, and says who', async () => {
    await on();
    const d = await made(ho.token);
    await keep(ho.token, d.runId, d.outputs[0]!);
    await keep(ho.token, d.runId, d.outputs[1]!);
    const [photoV, first, second] = (await versions(ho.token, d.projectId)).items;
    await h.db.sql`UPDATE files SET moderation_status = 'approved', exif_stripped = true
                    WHERE id = ANY(${[...d.outputs, d.photo]}::uuid[])`;
    // As the worker and the results page leave a kept picture: with the time it was kept.
    await h.db
      .sql`UPDATE ai_run_outputs SET kept = true, kept_at = now() WHERE run_id = ${d.runId}`;
    const link = (
      await api('post', `/rooms/versions/${second!.id}/shares`, ho.token)
        .send({ expires_in_days: 7 })
        .expect(201)
    ).body as { token: string };
    const opened = () => request(server()).get(`/api/v1/rooms/shared/${link.token}`);
    await opened().expect(200);
    const [home] = await h.db.sql<{ id: string }[]>`
      INSERT INTO home_projects (owner_user_id, name, cover_file_id)
      VALUES (${ho.userId}, 'TEST Flat', ${d.outputs[1]!}) RETURNING id`;
    await h.db.sql`
      INSERT INTO project_assets (project_id, kind, redesign_version_id, source_kind, made_with_ai, added_by)
      VALUES (${home!.id}, 'redesign_version', ${second!.id}, 'studio', true, ${ho.userId})`;

    const left = RedesignVersionList.parse((await remove(ho.token, second!.id).expect(200)).body);
    expect(left.items.map((v) => v.id)).toEqual([photoV!.id, first!.id]);
    // It was the one in use, so the newest one left is.
    expect(left.current_version_id).toBe(first!.id);
    await opened().expect(410);
    const run = RoomRedesign.parse(
      (await api('get', `/rooms/redesigns/${d.runId}`, ho.token).expect(200)).body,
    );
    expect(run.run.outputs.map((o) => o.file_id)).toEqual([d.outputs[0]]);
    const [record] = await h.db.sql<{ gone: boolean; cover: string | null }[]>`
      SELECT a.deleted_at IS NOT NULL AS gone, p.cover_file_id AS cover
        FROM project_assets a JOIN home_projects p ON p.id = a.project_id
       WHERE a.redesign_version_id = ${second!.id}`;
    expect(record).toEqual({ gone: true, cover: null });
    // It cannot be used again in any way, and a second press is quiet.
    await api('patch', `/rooms/versions/${second!.id}`, ho.token).send({ note: 'x' }).expect(404);
    await api('post', `/rooms/versions/${second!.id}/exports`, ho.token)
      .send({ kind: 'image' })
      .expect(404);
    await remove(ho.token, second!.id).expect(200);
    const rows = (await audit(d.projectId)).filter((a) => a.action === 'redesign_version.delete');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      actor_id: ho.userId,
      after: { version_id: second!.id, revoked: 1, records: 1 },
    });
    // The picture's file is free for the retention sweep; the photo is not.
    const owned = async (f: string) =>
      (await h.db.sql<{ v: boolean }[]>`SELECT ai_file_is_owned_by_project(${f}) AS v`)[0]!.v;
    expect(await owned(d.outputs[1]!)).toBe(false);
    expect(await owned(d.outputs[0]!)).toBe(true);
    expect(await owned(d.photo)).toBe(true);
  });

  it('a branch of the picture keeps it, and the next version gets a number of its own', async () => {
    await on();
    const d = await made(ho.token);
    await keep(ho.token, d.runId, d.outputs[0]!);
    const v2 = (await versions(ho.token, d.projectId)).items[1]!;
    const { version_id: copy } = (
      await api('post', `/rooms/versions/${v2.id}/branch`, ho.token).expect(201)
    ).body as { version_id: string };
    await remove(ho.token, v2.id).expect(200);
    const run = RoomRedesign.parse(
      (await api('get', `/rooms/redesigns/${d.runId}`, ho.token).expect(200)).body,
    );
    expect(run.run.outputs.map((o) => o.file_id)).toContain(d.outputs[0]);
    expect(run.run.outputs.find((o) => o.file_id === d.outputs[0])!.kept).toBe(true);
    await keep(ho.token, d.runId, d.outputs[1]!);
    const t = await versions(ho.token, d.projectId);
    expect(t.items.map((v) => v.number)).toEqual([1, 3, 4]);
    expect(t.items.map((v) => v.id)).toContain(copy);
  });

  it('refuses the photo, an approved picture and a published one, with the reason', async () => {
    await on();
    const d = await made(ho.token);
    await keep(ho.token, d.runId, d.outputs[0]!);
    const [photoV, v2] = (await versions(ho.token, d.projectId)).items;
    const refused = async (id: string, reason: string) => {
      const e = code((await remove(ho.token, id).expect(409)).body);
      expect([e.code, (e.details as { reason: string }).reason]).toEqual(['INVALID_STATE', reason]);
    };
    await refused(photoV!.id, 'original');
    await h.db.sql`UPDATE design_projects SET approved_redesign_version_id = ${v2!.id},
                          approved_by_user_id = ${ho.userId}, approved_at = now()
                    WHERE id = ${d.projectId}`;
    await refused(v2!.id, 'approved');
    await h.db.sql`UPDATE design_projects SET approved_redesign_version_id = NULL,
                          approved_by_user_id = NULL, approved_at = NULL WHERE id = ${d.projectId}`;
    await h.db.sql`
      INSERT INTO publications (owner_user_id, item_kind, item_id, title, display_name,
                                statement_version, content_sha256, status)
      VALUES (${ho.userId}, 'ai_concept', ${v2!.id}, 'TEST page', 'TEST', 'member-concept-1',
              ${'a'.repeat(64)}, 'published')`;
    await refused(v2!.id, 'published');
    expect((await versions(ho.token, d.projectId)).items).toHaveLength(2);
  });

  it('is the owner only, and only while Save and share is on', async () => {
    const d = await made(ho.token);
    await keep(ho.token, d.runId, d.outputs[0]!);
    const v2 = (await versions(ho.token, d.projectId)).items[1]!;
    await setting('features.flags', { overrides: { mvx_ai_save_share: false } });
    await remove(ho.token, v2.id).expect(404);
    await on();
    await remove(other.token, v2.id).expect(404);
    await remove(pro.token, v2.id).expect(403);
    await remove(ho.token, randomUUID()).expect(404);
    expect((await versions(ho.token, d.projectId)).items).toHaveLength(2);
  });
});

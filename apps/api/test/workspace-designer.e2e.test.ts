import { DESIGNS_PER_DAY, RoomPhotoSet, WorkspaceSampleList } from '@tatva/contracts';
import { createHash, randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { conversationKit } from './conversations';
import { createHarness, type Harness } from './harness';

/**
 * AI-01 on the server: the sample rooms signed out, and `source` on a new design (an idea the caller
 * can see, a moodboard of their own, a sample), only while the guided flow is on, at most
 * `DESIGNS_PER_DAY` new designs in 24 hours.
 */
let h: Harness;
let k: ReturnType<typeof conversationKit>;
let me: { token: string; userId: string };
let other: { token: string; userId: string };
let ideaId: string;

const flags = (guided: boolean) =>
  h.db.sql`
    INSERT INTO settings (key, value, description)
    VALUES ('features.flags', ${JSON.stringify({
      overrides: {
        ai: true,
        room_upload: true,
        ai_workspace: true,
        mvx_ai_designer_entry: guided,
      },
    })}::jsonb, 'test')
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
const post = (who: { token: string }, path: string, body: object) =>
  request(h.app.getHttpServer())
    .post(`/api/v1${path}`)
    .set('Authorization', `Bearer ${who.token}`)
    .set('Idempotency-Key', randomUUID())
    .send(body);

async function photoSet(who: { token: string; userId: string }): Promise<string> {
  const id = randomUUID();
  const key = `files/${id}/display.jpg`;
  await h.db.sql`
    INSERT INTO files (id, owner_user_id, purpose, visibility, storage_key, mime, size_bytes, width, height, sha256,
                       variants, scan_status, moderation_status, exif_stripped, upload_completed_at, source_kind)
    VALUES (${id}, ${who.userId}, 'ai_input', 'private', ${key}, 'image/jpeg', 2048, 2000, 1500,
            ${createHash('sha256').update(id).digest('hex')},
            ${JSON.stringify({ original: key, display: key, thumb: key })}::jsonb, 'clean', 'pending', true, now(),
            'user_upload')`;
  return RoomPhotoSet.parse(
    (await post(who, '/rooms/photo-sets', { file_ids: [id] }).expect(201)).body,
  ).id;
}
const start = async (source?: object) =>
  post(me, '/workspace/projects', {
    source_photo_set_id: await photoSet(me),
    ...(source ? { source } : {}),
  });
const row = async (id: string) =>
  (
    await h.db.sql<
      { source_idea_id: string | null; attribution: unknown; workspace_source: unknown }[]
    >`
      SELECT source_idea_id, attribution, workspace_source FROM design_projects WHERE id = ${id}`
  )[0]!;

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 14 });
  k = conversationKit(h, '9517');
  me = await k.homeowner('Asha Rao', 'homeowner');
  other = await k.homeowner('Ravi Kumar', 'homeowner');
  await h.db.sql`UPDATE settings SET value = '{"enabled":true}'::jsonb WHERE key = 'features.ai'`;
  const [n] = await h.db.sql<{ id: string }[]>`
    SELECT id FROM legal_notices WHERE kind = 'ai_processing'`;
  for (const m of [me, other])
    await post(m, '/me/consents', {
      action: 'given',
      consents: [{ notice_id: n!.id, purposes: ['ai_processing'] }],
    }).expect(201);
  await h.db
    .sql`UPDATE settings SET value = '{"enabled":true}'::jsonb WHERE key = 'features.canvas'`;
  const pro = await k.verifiedPro('Seed Pro');
  const project = await k.kit.published(pro.token, 1, 'Seed room');
  ideaId = project.images[0]!.id;
});
afterAll(async () => {
  await h?.close();
});
beforeEach(async () => {
  await h.valkey.flushdb();
  await flags(true);
});

describe('AI-01 GET /workspace/samples', () => {
  it('answers the four rooms signed out, and 404 while the workspace is off', async () => {
    const get = () => request(h.app.getHttpServer()).get('/api/v1/workspace/samples');
    expect(WorkspaceSampleList.parse((await get().expect(200)).body).items).toHaveLength(4);
    await h.db.sql`UPDATE settings SET value = '{"overrides":{"ai_workspace":false}}'::jsonb
                    WHERE key = 'features.flags'`;
    await get().expect(404);
  });
});

describe('AI-01 `source` on POST /workspace/projects', () => {
  it('is refused while the guided flow is off, and a design without it still starts', async () => {
    await flags(false);
    const no = await start({ kind: 'sample', id: 'living-arch-serene' });
    expect(no.status).toBe(400);
    expect(JSON.stringify(no.body)).toContain('not_available');
    expect((await start()).status).toBe(201);
  });

  it('records an idea with its maker, and 404s an idea that is not there', async () => {
    const made = await start({ kind: 'idea', id: ideaId });
    expect(made.status).toBe(201);
    expect(await row(made.body.id)).toMatchObject({
      source_idea_id: ideaId,
      attribution: { professional_name: expect.any(String), professional_slug: expect.any(String) },
      workspace_source: { kind: 'idea', id: ideaId },
    });
    expect(made.body).not.toHaveProperty('source');
    expect((await start({ kind: 'idea', id: randomUUID() })).status).toBe(404);
  });

  it("takes the caller's own moodboard and never someone else's", async () => {
    const board = async (who: { userId: string }) =>
      (
        await h.db.sql<{ id: string }[]>`
          INSERT INTO canvas_documents (owner_user_id, title) VALUES (${who.userId}, 'Board') RETURNING id`
      )[0]!.id;
    const mine = await board(me);
    const made = await start({ kind: 'moodboard', id: mine });
    expect(made.status).toBe(201);
    expect((await row(made.body.id)).workspace_source).toEqual({ kind: 'moodboard', id: mine });
    expect((await start({ kind: 'moodboard', id: await board(other) })).status).toBe(404);
  });

  it('stops at the daily number of new designs, with when to come back', async () => {
    await h.db.sql`DELETE FROM design_projects WHERE owner_user_id = ${me.userId}`;
    await h.db.sql`
      INSERT INTO design_projects (owner_user_id, title, room_type, kind, workspace_settings, created_at)
      SELECT ${me.userId}, 'TEST FIXTURE', 'living', 'workspace', '{}'::jsonb, now() - interval '23 hours'
        FROM generate_series(1, ${DESIGNS_PER_DAY - 1})`;
    expect((await start()).status).toBe(201);
    const no = await start();
    expect(no.status).toBe(429);
    expect(Number(no.headers['retry-after'])).toBeLessThanOrEqual(3600);
  });
});

import { randomUUID } from 'node:crypto';
import {
  VISUAL_SEARCH_MIN_INDEXED,
  VisualSearchResult,
  VisualSearchStatus,
} from '@tatva/contracts';
import { LIBRARY_HOLDER_USER_ID, type DbHandle } from '@tatva/db';
import type { Storage } from '@tatva/storage';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { FakeImageEmbedder, FakeVisualIndex } from '../src/modules/visual-search/fake-adapters';
import { DB, STORAGE } from '../src/infra/infra.module';
import { PgVisualIndex } from '../src/modules/visual-search/pg-visual-index';
import { VisualSearchEngine } from '../src/modules/visual-search/visual-search.service';
import { conversationKit, errorOf } from './conversations';
import { createHarness, type Harness } from './harness';
import { bearer } from './member';

/**
 * PT-07 "Find this look", the part that needs no model, index or counsel decision: the switch,
 * sign-in only, photo checks, the per-minute and per-day limits, 503 index_not_ready while no model
 * or index is wired (every deployed environment today), the photo never kept, staff accounts first
 * (FR-9), and only library designs licensed for Tatva AI, never a portfolio photo, a withdrawn,
 * blocked, hidden or reported one (AC-3), with their vectors removed with them (AC-6). The index
 * SQL runs against a stand-in `vector` type, because the test database has no pgvector: distance
 * order itself is not tested here. TEST FIXTURES only.
 */
let h: Harness;
let k: ReturnType<typeof conversationKit>;
let engine: VisualSearchEngine;
type Member = { token: string; userId: string };
let member: Member;
type Made = { design: string; asset: string; licence: string; file: string };
let eligible: Made[];
let refused: Record<'no_ai' | 'withdrawn' | 'lapsed' | 'blocked' | 'hidden' | 'reported', Made>;
let portfolio: string[];

/** A published library design as publish leaves it; `ai` is the licence flag under test. */
async function libraryDesign(title: string, ai = true, room = 'living'): Promise<Made> {
  const [source] = await h.db.sql<{ id: string }[]>`
    INSERT INTO content_sources (channel, name) VALUES ('tatva_editorial', 'Tatva editorial')
    RETURNING id`;
  const [licence] = await h.db.sql<{ id: string }[]>`
    INSERT INTO content_licences (source_id, licence_type, rights_holder, allowed_commercial,
                                  allowed_edit, allowed_ai_features, attribution_required,
                                  attribution_text, starts_at, review_due_at)
    VALUES (${source!.id}, 'tatva-assignment', 'Tatva Environment', true, true, ${ai}, true,
            'Photo for Tatva (test image)', now() - interval '30 days', now() + interval '180 days')
    RETURNING id`;
  const file = randomUUID();
  const variants = { display: `files/${file}/display.jpg`, thumb: `files/${file}/thumb.jpg` };
  await h.db.sql`
    INSERT INTO files (id, owner_user_id, purpose, storage_key, mime, size_bytes, width, height,
                       scan_status, moderation_status, exif_stripped, upload_completed_at,
                       source_kind, rights, variants, variants_meta)
    VALUES (${file}, ${LIBRARY_HOLDER_USER_ID}, 'library_asset', ${`files/${file}/original.jpg`},
            'image/jpeg', 64, 2400, 1600, 'clean', 'approved', true, now(), 'tatva_owned',
            ${JSON.stringify({ licence_id: 'tatva-assignment', licence_record_id: licence!.id })}::jsonb,
            ${JSON.stringify(variants)}::jsonb, '{}'::jsonb)`;
  const [category] = await h.db.sql<{ id: string }[]>`
    SELECT id FROM studio_categories WHERE slug = 'living-rooms'`;
  const [design] = await h.db.sql<{ id: string }[]>`
    INSERT INTO studio_designs (source_kind, file_id, category_id, title, attribution, status,
                                published_at)
    VALUES ('licensed', ${file}, ${category!.id}, ${title},
            ${JSON.stringify({ creator: 'Tatva Environment', licence_id: licence!.id, source_ref: null, consent_ref: null, label: 'tatva_editorial' })}::jsonb,
            'published', now())
    RETURNING id`;
  const [asset] = await h.db.sql<{ id: string }[]>`
    INSERT INTO library_assets (status, source_id, licence_id, file_id, title, room_type,
                                category_id, content_kind, checklist, studio_design_id, published_at)
    VALUES ('published', ${source!.id}, ${licence!.id}, ${file}, ${title}, ${room}::room_type,
            ${category!.id}, 'editorial', '{}'::jsonb, ${design!.id}, now())
    RETURNING id`;
  return { design: design!.id, asset: asset!.id, licence: licence!.id, file };
}

const lapse = (licence: string) => h.db.sql`
  UPDATE content_licences SET expires_at = now() - interval '1 minute' WHERE id = ${licence}`;
const withdraw = (asset: string) => h.db.sql`
  UPDATE library_assets SET status = 'removed', removed_at = now() WHERE id = ${asset}`;
const ids = (made: readonly Made[]) => made.map((m) => m.design);
const found = async (b: object = body()) =>
  VisualSearchResult.parse((await search(member, b).expect(200)).body).data.map((h) => h.design.id);

const PATH = '/api/v1/ideas/visual-search';
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(60, 7)]);
const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(60, 3),
]);
const body = (over: object = {}) => ({
  mime: 'image/jpeg',
  image_base64: JPEG.toString('base64'),
  ...over,
});
const search = (who: Member | null, b: object = body()) => {
  const r = request(k.server()).post(PATH);
  return (who ? r.set(bearer(who.token)) : r).send(b);
};
const setOn = (on: boolean) => h.db.sql`
  INSERT INTO settings (key, value) VALUES ('features.flags', ${JSON.stringify({
    overrides: { mvx_visual_search: on },
  })}::jsonb)
  ON CONFLICT (key) DO UPDATE SET value = excluded.value`;
const perMinute = (n: number) => h.db.sql`
  UPDATE settings SET value = value || ${JSON.stringify({ visual_searches_per_minute: n })}::jsonb
   WHERE key = 'limits.rate'`;
const counts = async () => {
  const [row] = (await h.db.sql`
    SELECT (SELECT count(*)::int FROM files) AS files,
           (SELECT count(*)::int FROM analytics_events) AS events`) as unknown as {
    files: number;
    events: number;
  }[];
  return row!;
};

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 12 });
  k = conversationKit(h, '9531');
  engine = h.app.get(VisualSearchEngine);
  const pro = await k.verifiedPro('Meera Shah');
  portfolio = (await k.kit.published(pro.token, 3, 'Calm living room')).images.map((i) => i.id);
  member = await k.homeowner('Asha Kapoor', 'homeowner');
  await h.db
    .sql`UPDATE settings SET value = '{"enabled":true}'::jsonb WHERE key = 'features.studio'`;
  await h.db.sql`UPDATE settings SET value = ${JSON.stringify([member.userId])}::jsonb
                  WHERE key = 'analytics.internal_user_ids'`;
  eligible = [];
  for (const title of ['Teak corner', 'Lime wall', 'Cane chairs'])
    eligible.push(await libraryDesign(title));
  refused = {
    no_ai: await libraryDesign('No AI licence', false),
    withdrawn: await libraryDesign('Withdrawn'),
    lapsed: await libraryDesign('Lapsed licence'),
    blocked: await libraryDesign('Blocked file'),
    hidden: await libraryDesign('Hidden by member'),
    reported: await libraryDesign('Reported by member'),
  };
  await withdraw(refused.withdrawn.asset);
  await lapse(refused.lapsed.licence);
  await h.db.sql`UPDATE files SET moderation_status = 'removed' WHERE id = ${refused.blocked.file}`;
  await h.db.sql`INSERT INTO studio_hidden (user_id, item_kind, item_id)
                 VALUES (${member.userId}, 'design', ${refused.hidden.design})`;
  await h.db.sql`INSERT INTO reports (reporter_user_id, target_type, target_id, reason)
                 VALUES (${member.userId}, 'library_design', ${refused.reported.design}, 'other')`;
});
beforeEach(async () => {
  engine.embedder = null;
  engine.index = null;
  await setOn(true);
  await perMinute(1000);
  await h.valkey.flushdb();
});
afterAll(async () => {
  await h?.close();
});

describe('Find this look (PT-07)', () => {
  it('answers 404 while the switch is off, and needs a signed-in member', async () => {
    await setOn(false);
    expect(errorOf((await search(member).expect(404)).body).code).toBe('NOT_FOUND');
    await setOn(true);
    await search(null).expect(401);
  });

  it('answers 503 index_not_ready while no model or index is wired, and keeps nothing', async () => {
    const before = await counts();
    const res = await search(member).expect(503);
    const err = errorOf(res.body);
    expect(err.code).toBe('SERVICE_UNAVAILABLE');
    expect(err.details).toMatchObject({ reason: 'index_not_ready' });
    engine.embedder = new FakeImageEmbedder();
    engine.index = new FakeVisualIndex(null);
    expect(errorOf((await search(member).expect(503)).body).details).toMatchObject({
      reason: 'index_not_ready',
    });
    expect(await counts()).toEqual(before);
  });

  it('refuses a photo that is not what it says, a bad crop, and one over 1 MiB', async () => {
    engine.embedder = new FakeImageEmbedder();
    engine.index = new FakeVisualIndex(ids(eligible));
    await search(member, body({ mime: 'image/png' })).expect(400);
    await search(member, body({ image_base64: Buffer.alloc(64, 1).toString('base64') })).expect(
      400,
    );
    await search(member, body({ crop: { x: 0.6, y: 0, w: 0.6, h: 0.5 } })).expect(400);
    await search(member, body({ mime: 'image/png', image_base64: PNG.toString('base64') })).expect(
      200,
    );
    const big = Buffer.concat([JPEG, Buffer.alloc(1_048_600, 1)]);
    const res = await search(member, body({ image_base64: big.toString('base64') }));
    expect(res.status).toBe(413);
  });

  it('returns only licensed, published library designs the member has not hidden, by rank', async () => {
    const embedder = new FakeImageEmbedder();
    engine.embedder = embedder;
    engine.index = new FakeVisualIndex([
      randomUUID(),
      eligible[2]!.design,
      ...ids(Object.values(refused)),
      // A professional's portfolio photo is never a result (D-SMC-11).
      ...portfolio,
      eligible[0]!.design,
      eligible[2]!.design,
      eligible[1]!.design,
    ]);
    const before = await counts();
    const res = VisualSearchResult.parse(
      (await search(member, body({ crop: { x: 0.1, y: 0.2, w: 0.5, h: 0.5 } })).expect(200)).body,
    );
    expect(res.data.map((r) => [r.design.id, r.rank])).toEqual([
      [eligible[2]!.design, 1],
      [eligible[0]!.design, 2],
      [eligible[1]!.design, 3],
    ]);
    // Drawn by the Studio's own tile: the source name and kind come with it.
    expect(res.data[0]!.design).toMatchObject({
      title: 'Cane chairs',
      label: 'tatva_editorial',
      source_name: 'Tatva editorial',
      room: 'living',
    });
    expect(res.model_version).toBe(embedder.modelVersion);
    expect(embedder.calls).toBe(1);
    expect(await counts()).toEqual(before);
  });

  it('carries the confirmed material and colour of each result for the chips (FR-5)', async () => {
    const [tag] = await h.db.sql<{ id: string; slug: string; name: string }[]>`
      SELECT id, slug::text AS slug, name FROM tags
       WHERE kind = 'material' AND status = 'active' ORDER BY sort_order LIMIT 1`;
    await h.db.sql`INSERT INTO file_tags (file_id, tag_id, source)
                   VALUES (${eligible[0]!.file}, ${tag!.id}, 'confirmed')`;
    engine.embedder = new FakeImageEmbedder();
    engine.index = new FakeVisualIndex(ids(eligible));
    const res = VisualSearchResult.parse((await search(member).expect(200)).body);
    expect(res.data.map((r) => r.materials)).toEqual([
      [{ slug: tag!.slug, name: tag!.name }],
      [],
      [],
    ]);
  });

  it('says the room is still growing below 200 indexed pictures, before reading the photo (FR-8)', async () => {
    const embedder = new FakeImageEmbedder();
    engine.embedder = embedder;
    engine.index = new FakeVisualIndex(ids(eligible), VISUAL_SEARCH_MIN_INDEXED - 1);
    expect(errorOf((await search(member).expect(503)).body).details).toMatchObject({
      reason: 'index_not_ready',
    });
    expect(embedder.calls).toBe(0);
    engine.index = new FakeVisualIndex(ids(eligible), VISUAL_SEARCH_MIN_INDEXED);
    await search(member, body({ room: 'living' })).expect(200);
    // Another room's picture is not an answer for this one.
    expect(await found(body({ room: 'kitchen' }))).toEqual([]);
  });

  it('is for our own accounts until the switch row says members (FR-9)', async () => {
    engine.embedder = new FakeImageEmbedder();
    engine.index = new FakeVisualIndex(ids(eligible));
    const other = await k.homeowner('Ravi Menon', 'homeowner');
    const status = (who: Member) => request(k.server()).get(PATH).set(bearer(who.token));
    expect(VisualSearchStatus.parse((await status(member).expect(200)).body)).toEqual({
      available: true,
    });
    await status(other).expect(404);
    await search(other).expect(404);
    const open = (members: boolean) => h.db.sql`
      UPDATE settings SET value = ${JSON.stringify({ enabled: false, members })}::jsonb
       WHERE key = 'features.mvx_visual_search'`;
    await open(true);
    await status(other).expect(200);
    await search(other).expect(200);
    await open(false);
    await setOn(false);
    await status(member).expect(404);
  });

  it('needs the Studio on, since every result is a Studio design', async () => {
    const studio = (on: boolean) => h.db.sql`
      UPDATE settings SET value = ${JSON.stringify({ enabled: on })}::jsonb
       WHERE key = 'features.studio'`;
    await studio(false);
    await search(member).expect(404);
    await studio(true);
  });

  it('a search without Save leaves every storage key as it was (PT-07 AC-4)', async () => {
    const storage = h.app.get<Storage>(STORAGE);
    const stored = async () => {
      const later = new Date(Date.now() + 3_600_000);
      const [own, media] = await Promise.all(
        (['private', 'media'] as const).map((bucket) =>
          storage.listOlder('', later, Number.MAX_SAFE_INTEGER, bucket),
        ),
      );
      return { private: own!.sort(), media: media!.sort() };
    };
    const before = await stored();
    // The published photos are there, so an empty listing cannot pass for "nothing added".
    expect(before.private.length).toBeGreaterThan(0);
    await search(member).expect(503);
    engine.embedder = new FakeImageEmbedder();
    engine.index = new FakeVisualIndex(ids(eligible));
    await search(member).expect(200);
    expect(await stored()).toEqual(before);
  });

  it.each([1, 2, 3, 4, 5])('stops the 7th search in a minute (FR-7, run %i of 5)', async () => {
    await perMinute(6);
    for (let i = 0; i < 6; i += 1) await search(member).expect(503);
    const res = await search(member).expect(429);
    expect(errorOf(res.body).code).toBe('RATE_LIMITED');
  });
});

describe('the index over visual_search_eligible (stand-in vector type, no pgvector here)', () => {
  const MODEL = 'fake-hash-8';
  const vectors = async () =>
    (
      await h.db.sql<{ file_id: string }[]>`SELECT file_id FROM file_embeddings ORDER BY file_id`
    ).map((r) => r.file_id);
  const embedded = (...made: Made[]) =>
    Promise.all(
      made.map(
        (m) => h.db.sql`
          INSERT INTO file_embeddings (file_id, model, embedding)
          VALUES (${m.file}, ${MODEL}, '[0]') ON CONFLICT DO NOTHING`,
      ),
    );

  beforeAll(async () => {
    await h.db.sql`CREATE DOMAIN vector AS text`;
    await h.db.sql`CREATE FUNCTION fake_distance(text, text) RETURNS float8
                     LANGUAGE sql AS 'SELECT random()'`;
    await h.db.sql`CREATE OPERATOR <=> (LEFTARG = text, RIGHTARG = text, FUNCTION = fake_distance)`;
    await h.db.sql`CREATE TABLE file_embeddings (
      file_id uuid NOT NULL REFERENCES files(id) ON DELETE CASCADE, model text NOT NULL,
      embedding vector NOT NULL, PRIMARY KEY (file_id, model))`;
    await h.db.sql`GRANT SELECT ON file_embeddings TO PUBLIC`;
  });

  it('returns 0 ineligible designs in 1,000 queries over vectors that include them (AC-3)', async () => {
    // Every file has a vector, as if each was indexed before it stopped being usable.
    await embedded(...eligible, ...Object.values(refused));
    const real = new PgVisualIndex(h.app.get<DbHandle>(DB));
    expect(await real.count(MODEL, [])).toBe(5); // the three, plus hidden and reported (per viewer)
    expect(await real.count(MODEL, ['kitchen'])).toBe(0);
    expect(await real.count('another-model', [])).toBe(0);
    const allowed = ids(eligible).sort();
    let wrong = 0;
    for (let i = 0; i < 1000; i += 1) {
      const near = await real.nearest([i % 7, 1], MODEL, 48, member.userId, []);
      const got = near!.map((n) => n.design_id).sort();
      if (got.join() !== allowed.join()) wrong += 1;
    }
    expect(wrong).toBe(0);
    // And through the route, with the real index SQL behind the FR-8 count.
    engine.embedder = new FakeImageEmbedder();
    engine.index = { count: () => Promise.resolve(200), nearest: real.nearest.bind(real) };
    expect((await found()).sort()).toEqual(allowed);
  });

  it.each([
    ['the asset is withdrawn', (m: Made) => withdraw(m.asset)],
    ['its licence is ended', (m: Made) => lapse(m.licence)],
    [
      'the file is removed',
      (m: Made) => h.db.sql`UPDATE files SET deleted_at = now() WHERE id = ${m.file}`,
    ],
    [
      'the design is unpublished',
      (m: Made) => h.db.sql`UPDATE studio_designs SET status = 'hidden' WHERE id = ${m.design}`,
    ],
  ])('removes the vector in the same write when %s (AC-6)', async (_name, remove) => {
    const gone = await libraryDesign('Going away');
    const stays = await libraryDesign('Staying');
    await embedded(gone, stays);
    await remove(gone);
    const left = await vectors();
    expect(left).not.toContain(gone.file);
    expect(left).toContain(stays.file);
  });
});

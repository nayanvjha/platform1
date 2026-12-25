import { randomUUID } from 'node:crypto';
import { VisualSearchResult } from '@tatva/contracts';
import type { Storage } from '@tatva/storage';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { FakeImageEmbedder, FakeVisualIndex } from '../src/modules/visual-search/fake-adapters';
import { STORAGE } from '../src/infra/infra.module';
import { VisualSearchEngine } from '../src/modules/visual-search/visual-search.service';
import { conversationKit, errorOf } from './conversations';
import { createHarness, type Harness } from './harness';
import { bearer } from './member';

/**
 * PT-07 "Find this look", the part that needs no model, index or counsel decision: the switch,
 * sign-in only, photo checks, the per-minute and per-day limits, 503 index_not_ready while no model
 * or index is wired (every deployed environment today), the photo never kept, and with test fakes
 * only eligible, unblocked, unhidden ideas in rank order. TEST FIXTURES only.
 */
let h: Harness;
let k: ReturnType<typeof conversationKit>;
let engine: VisualSearchEngine;
type Member = { token: string; userId: string };
let member: Member;
let eligible: string[];
let blockedPro: { images: string[]; userId: string };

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
  eligible = (await k.kit.published(pro.token, 3, 'Calm living room')).images.map((i) => i.id);
  const far = await k.verifiedPro('Blocked Studio');
  blockedPro = {
    userId: far.userId,
    images: (await k.kit.published(far.token, 1, 'Dark den')).images.map((i) => i.id),
  };
  member = await k.homeowner('Asha Kapoor', 'homeowner');
  await h.db
    .sql`INSERT INTO blocks (blocker_user_id, blocked_user_id) VALUES (${member.userId}, ${blockedPro.userId})`;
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
    engine.index = new FakeVisualIndex(eligible);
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

  it('returns only eligible, unblocked ideas the member has not hidden, by rank', async () => {
    const embedder = new FakeImageEmbedder();
    engine.embedder = embedder;
    engine.index = new FakeVisualIndex([
      randomUUID(),
      eligible[2]!,
      ...blockedPro.images,
      eligible[0]!,
      eligible[2]!,
      eligible[1]!,
    ]);
    await h.db.sql`INSERT INTO studio_hidden (user_id, item_kind, item_id)
                   VALUES (${member.userId}, 'idea', ${eligible[1]!})`;
    const before = await counts();
    const res = VisualSearchResult.parse(
      (await search(member, body({ crop: { x: 0.1, y: 0.2, w: 0.5, h: 0.5 } })).expect(200)).body,
    );
    expect(res.data).toEqual([
      { portfolio_image_id: eligible[2], rank: 1 },
      { portfolio_image_id: eligible[0], rank: 2 },
    ]);
    expect(res.model_version).toBe(embedder.modelVersion);
    expect(embedder.calls).toBe(1);
    expect(await counts()).toEqual(before);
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
    engine.index = new FakeVisualIndex(eligible);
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

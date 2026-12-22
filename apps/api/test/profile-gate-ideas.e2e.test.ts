import { ownerPublicSql } from '@tatva/db';
import { IdeaList } from '@tatva/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { conversationKit } from './conversations';
import { createHarness, type Harness } from './harness';

/**
 * HZ-02 FR-3 everywhere (19 Dec 2026, found on the RMX3782): while `mvx_pro_gate` is on, a
 * verified professional who misses the published minimum is not public on any surface. Before
 * this, the directory and the profile page hid them but their photos stayed in Ideas, and the
 * maker link led to "This professional is no longer available". TEST FIXTURES only.
 */
let h: Harness;
let proId: string;
let imageId: string;
const server = () => h.app.getHttpServer();
const gate = async (enabled: boolean) => {
  await h.db.sql`INSERT INTO settings (key, value, description)
                 VALUES ('features.mvx_pro_gate', ${JSON.stringify({ enabled })}::jsonb, 'test')
                 ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
  await h.valkey.flushdb(); // the feed and the API settings cache
};
const feedIds = async () =>
  IdeaList.parse((await request(server()).get('/api/v1/ideas?limit=50').expect(200)).body).data.map(
    (i) => i.id,
  );
const ownerPublic = async () => {
  const [r] = await h.db.sql<{ ok: boolean }[]>`
    SELECT ${h.db.sql.unsafe(ownerPublicSql('pr', 'u'))} AS ok
      FROM professionals pr JOIN users u ON u.id = pr.user_id WHERE pr.id = ${proId}`;
  return r!.ok;
};

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 10 });
  const k = conversationKit(h, '9733');
  await h.db
    .sql`UPDATE settings SET value = '{"enabled":true}'::jsonb WHERE key = 'features.canvas'`;
  await h.db
    .sql`UPDATE settings SET value = value || '{"thin_supply_min_per_room":0}' WHERE key = 'ideas.feed'`;
  const pro = await k.verifiedPro('TEST Gate Ideas Pro');
  proId = pro.proId;
  // Verified, one published project with 2 photos, no headline or bio: below the minimum.
  const project = await k.kit.published(pro.token, 2, 'Gate kitchen');
  imageId = project.images[0]!.id;
});

afterAll(async () => {
  if (h) await gate(false);
  await h?.close();
});

describe('HZ-02 gate across Ideas', () => {
  it('with the switch off, the incomplete professional and their photos stay public (old behaviour)', async () => {
    await gate(false);
    expect(await ownerPublic()).toBe(true);
    expect(await feedIds()).toContain(imageId);
    await request(server()).get(`/api/v1/ideas/${imageId}`).expect(200);
  });

  it('with the switch on, their photos leave the feed and the idea page (404), like the profile', async () => {
    await gate(true);
    expect(await ownerPublic()).toBe(false);
    expect(await feedIds()).not.toContain(imageId);
    await request(server()).get(`/api/v1/ideas/${imageId}`).expect(404);
  });

  it('switching it off again brings them back (rollback)', async () => {
    await gate(false);
    expect(await feedIds()).toContain(imageId);
  });
});

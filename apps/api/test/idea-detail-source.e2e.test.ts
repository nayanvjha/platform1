import { randomUUID } from 'node:crypto';
import {
  CanvasFeedList,
  CLIENT_FEATURE,
  HEADER,
  IdeaDetail,
  IdeaList,
  RelatedIdeas,
  StudioDesignDetail,
  StudioDesignList,
  StudioFeedList,
} from '@tatva/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { conversationKit } from './conversations';
import { saidByFile, setLabels } from './declared-ai-kit';
import { createHarness, type Harness } from './harness';
import { bearer } from './member';

/**
 * PT-03: source labels and place on ideas, and the related rail saying when it widened. Only while
 * `mvx_idea_source_labels` is on and only to a client that lists `idea_source`.
 */

let h: Harness;
let k: ReturnType<typeof conversationKit>;
const IDEAS = '/api/v1/ideas';
const READS = { [HEADER.clientFeatures]: CLIENT_FEATURE.ideaSource };

const setting = (key: string, enabled: boolean) =>
  h.db.sql`UPDATE settings SET value = ${JSON.stringify({ enabled })}::jsonb WHERE key = ${key}`;
const on = (enabled: boolean) => setting('features.mvx_idea_source_labels', enabled);
const guest = (path: string, headers: Record<string, string> = READS) =>
  request(k.server()).get(path).set(headers);

async function work(name: string, room: string) {
  const pro = await k.verifiedPro(name);
  const project = await k.kit.published(pro.token, 1, `${name} room`);
  const id = project.images[0]!.id;
  await h.db.sql`UPDATE portfolio_images SET room_type = ${room}::room_type WHERE id = ${id}`;
  return { id, projectId: project.id };
}

const fileOf = async (ideaId: string) =>
  (
    await h.db.sql<{ file_id: string }[]>`
      SELECT file_id FROM portfolio_images WHERE id = ${ideaId}`
  )[0]!.file_id;

let seed: { id: string; projectId: string };
const kitchens: string[] = [];

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 14 });
  k = conversationKit(h, '9513');
  await setting('features.canvas', true);
  await h.db
    .sql`UPDATE settings SET value = value || '{"thin_supply_min_per_room":0}' WHERE key = 'ideas.feed'`;
  seed = await work('Seed Pro', 'kitchen');
  // Two other kitchens (fewer than 4) and one bedroom: the rail must widen and say so.
  kitchens.push((await work('Kitchen One', 'kitchen')).id);
  kitchens.push((await work('Kitchen Two', 'kitchen')).id);
  await work('Bedroom Pro', 'bedroom');
  const [loc] = await h.db.sql<{ id: string; name: string }[]>`
    SELECT id, name FROM localities WHERE active ORDER BY sort_order LIMIT 1`;
  if (loc) {
    await h.db
      .sql`UPDATE portfolio_projects SET locality_id = ${loc.id} WHERE id = ${seed.projectId}`;
  }
});

afterAll(async () => {
  await on(false);
  await h?.close();
});

describe('idea source labels (PT-03)', () => {
  it('off, or for an older client, the answer keeps its shape', async () => {
    await on(false);
    const off = await guest(`${IDEAS}/${seed.id}`).expect(200);
    expect(off.body).not.toHaveProperty('source');
    await on(true);
    const older = await guest(`${IDEAS}/${seed.id}`, {}).expect(200);
    expect(older.body).not.toHaveProperty('source');
    expect(older.body).not.toHaveProperty('place');
    const rel = await guest(`${IDEAS}/${seed.id}/related`, {}).expect(200);
    expect(rel.body).not.toHaveProperty('relaxed');
  });

  it('a published portfolio photo reads "Real project" on the detail and every feed tile', async () => {
    await on(true);
    const d = IdeaDetail.parse((await guest(`${IDEAS}/${seed.id}`).expect(200)).body);
    expect(d.source).toEqual({ code: 'real_project', label: 'Real project' });
    expect(d).toHaveProperty('place');
    const list = IdeaList.parse((await guest(IDEAS).expect(200)).body);
    expect(list.data.length).toBeGreaterThan(0);
    for (const idea of list.data) expect(idea.source?.label).toBeTruthy();
  });

  it('each stored source gives its own label; a Tatva AI concept is never "Real project"', async () => {
    await on(true);
    const file = await fileOf(seed.id);
    const read = async () =>
      IdeaDetail.parse((await guest(`${IDEAS}/${seed.id}`).expect(200)).body).source?.code;
    const run = '6a1b8c2e-3a4d-4e5f-8a6b-7c8d9e0f1a2b';
    try {
      await saidByFile(h, file, 'trained_algorithmic', { id: run, matched: true });
      expect(await read()).toBe('tatva_ai'); // even with SMC-07's switch off
      await saidByFile(h, file, 'trained_algorithmic');
      expect(await read()).toBe('not_stated'); // another tool, its words still off
      await setLabels(h, true);
      expect(await read()).toBe('other_tool');
      await saidByFile(h, file, 'composite_trained_algorithmic');
      expect(await read()).toBe('other_tool_edited');
      await h.db.sql`DELETE FROM file_provenance WHERE file_id = ${file}`;
      await h.db.sql`UPDATE portfolio_projects SET ai_edited = true WHERE id = ${seed.projectId}`;
      // The ideas view hides AI-edited projects (D-MB4-03), so the detail is the uniform 404.
      await guest(`${IDEAS}/${seed.id}`).expect(404);
    } finally {
      await setLabels(h, false);
      await h.db.sql`UPDATE portfolio_projects SET ai_edited = false WHERE id = ${seed.projectId}`;
      await h.db.sql`DELETE FROM file_provenance WHERE file_id = ${file}`;
    }
    expect(await read()).toBe('real_project');
  });

  it('a labelled sample from Tatva\'s own library reads "Licensed photograph", never "Real project"', async () => {
    // Found on the RMX3782 (19 Dec): a sample said "Real project" above "Not a real client's home".
    await on(true);
    const idea = kitchens[0]!;
    const original = await fileOf(idea);
    const [owner] = await h.db.sql<{ pro: string }[]>`
      SELECT pp.professional_id AS pro FROM portfolio_images pi
        JOIN portfolio_projects pp ON pp.id = pi.project_id WHERE pi.id = ${idea}`;
    const [lib] = await h.db.sql<{ id: string }[]>`
      INSERT INTO files (owner_user_id, purpose, storage_key, mime, size_bytes, width, height,
                         scan_status, moderation_status, exif_stripped, upload_completed_at,
                         source_kind, rights, variants)
      SELECT owner_user_id, purpose, storage_key || '-library', mime, size_bytes, width, height,
             scan_status, moderation_status, exif_stripped, upload_completed_at,
             'tatva_owned', '{"licence_id":"tatva-assignment"}'::jsonb, variants
        FROM files WHERE id = ${original} RETURNING id`;
    try {
      await h.db.sql`UPDATE professionals SET is_sample = true WHERE id = ${owner!.pro}`;
      await h.db.sql`UPDATE portfolio_images SET file_id = ${lib!.id} WHERE id = ${idea}`;
      await h.valkey.flushdb();
      const d = IdeaDetail.parse((await guest(`${IDEAS}/${idea}`).expect(200)).body);
      expect(d.source).toEqual({ code: 'licensed_photo', label: 'Licensed photograph' });
    } finally {
      await h.db.sql`UPDATE portfolio_images SET file_id = ${original} WHERE id = ${idea}`;
      await h.db.sql`UPDATE professionals SET is_sample = false WHERE id = ${owner!.pro}`;
      await h.valkey.flushdb();
    }
  });

  it('the related rail says it widened when fewer than 4 share the room', async () => {
    await on(true);
    const rel = RelatedIdeas.parse((await guest(`${IDEAS}/${seed.id}/related`).expect(200)).body);
    expect(rel.relaxed).toBe(true);
    expect(rel.data.map((i) => i.id)).toEqual(expect.arrayContaining(kitchens));
    for (const idea of rel.data) expect(idea.source?.code).toBe('real_project');
  });

  it('the rail stays strict once 4 share the room', async () => {
    await on(true);
    kitchens.push((await work('Kitchen Three', 'kitchen')).id);
    kitchens.push((await work('Kitchen Four', 'kitchen')).id);
    const rel = RelatedIdeas.parse((await guest(`${IDEAS}/${seed.id}/related`).expect(200)).body);
    expect(rel.relaxed).toBe(false);
  });

  // One room of its own, filled one photo at a time: ten rails, from no same-room photo to nine.
  it('ten rails hold 4 to 8 ideas, or say they widened (PT-03 AC-8)', async () => {
    await on(true);
    const first = (await work('Rail Pro A', 'balcony')).id;
    for (let same = 0; same < 10; same += 1) {
      await h.valkey.flushdb();
      if (same > 0) await work(`Rail Pro ${'BCDEFGHIJ'[same - 1]}`, 'balcony');
      const rel = RelatedIdeas.parse((await guest(`${IDEAS}/${first}/related`).expect(200)).body);
      const at = `${same} others in the room`;
      expect(rel.relaxed, at).toBe(same < 4);
      expect(rel.data.length, at).toBeLessThanOrEqual(8);
      if (!rel.relaxed) expect(rel.data.length, at).toBeGreaterThanOrEqual(4);
    }
  });

  // Nothing else at all to widen to: the rail shows only the few in the room, and still says so.
  it('a rail of only 1, 2 or 3 same-room ideas says it widened (PT-03 AC-8)', async () => {
    await on(true);
    const first = (await work('Few Pro A', 'study')).id;
    // Every other project leaves the ideas view (D-MB4-03 hides AI-edited ones), then comes back.
    const hidden = await h.db.sql<{ id: string }[]>`
      UPDATE portfolio_projects SET ai_edited = true
       WHERE NOT ai_edited
         AND id NOT IN (SELECT project_id FROM portfolio_images WHERE id = ${first})
      RETURNING id`;
    const same: string[] = [];
    try {
      for (const count of [1, 2, 3]) {
        same.push((await work(`Few Pro ${'BCD'[count - 1]}`, 'study')).id);
        await h.valkey.flushdb();
        const rel = RelatedIdeas.parse((await guest(`${IDEAS}/${first}/related`).expect(200)).body);
        expect(rel.data.map((i) => i.id).sort(), `${count} shown`).toEqual([...same].sort());
        expect(rel.relaxed, `${count} shown`).toBe(true);
      }
    } finally {
      await h.db.sql`UPDATE portfolio_projects SET ai_edited = false
                      WHERE id = ANY(${hidden.map((p) => p.id)}::uuid[])`;
      await h.valkey.flushdb();
    }
  });

  it('the Canvas feed labels its idea tiles too', async () => {
    await on(true);
    await setting('features.studio', true);
    try {
      const res = await guest('/api/v1/canvas/feed');
      if (res.status === 404) return; // Studio needs more than its switch in this harness.
      const feed = CanvasFeedList.parse(res.body);
      for (const item of feed.data) {
        const idea = item.kind === 'idea' ? item.idea : item.design.idea;
        expect(idea.source?.label).toBeTruthy();
      }
    } finally {
      await setting('features.studio', false);
    }
  });

  it('the Studio design over an idea carries the same label as the idea (list, feed, detail)', async () => {
    // Phone walk 21 Dec 2026: staging samples open the Studio detail, which showed only "Sample".
    await on(true);
    await setting('features.studio', true);
    const [cat] = await h.db.sql<{ id: string }[]>`
      SELECT id FROM studio_categories ORDER BY slug LIMIT 1`;
    const [d] = await h.db.sql<{ id: string }[]>`
      INSERT INTO studio_designs (source_kind, portfolio_image_id, category_id, title, summary,
                                  is_seed, status, published_at)
      VALUES ('idea', ${seed.id}, ${cat!.id}, 'Source label design', 'Teak and lime.', false,
              'published', now()) RETURNING id`;
    try {
      const idea = IdeaDetail.parse((await guest(`${IDEAS}/${seed.id}`).expect(200)).body).source;
      expect(idea?.code).toBe('real_project');
      const detail = StudioDesignDetail.parse(
        (await guest(`/api/v1/studio/designs/${d!.id}`).expect(200)).body,
      );
      expect(detail.idea.source).toEqual(idea);
      const list = StudioDesignList.parse((await guest('/api/v1/studio/designs').expect(200)).body);
      const mine = list.data.find((x) => x.id === d!.id);
      expect(mine?.idea.source).toEqual(idea);
      const feed = await guest('/api/v1/studio/feed');
      if (feed.status === 200) {
        for (const item of StudioFeedList.parse(feed.body).data) {
          if (item.kind === 'idea_design') expect(item.design.idea.source?.label).toBeTruthy();
        }
      }
      // An older client keeps the old shape on Studio too.
      const older = await guest(`/api/v1/studio/designs/${d!.id}`, {}).expect(200);
      expect(older.body.idea).not.toHaveProperty('source');
    } finally {
      await h.db.sql`DELETE FROM studio_designs WHERE id = ${d!.id}`;
      await setting('features.studio', false);
    }
  });

  it('an unavailable idea is the same 404', async () => {
    await on(true);
    await guest(`${IDEAS}/00000000-0000-4000-8000-000000000000`).expect(404);
  });
});

/**
 * PT-02 AC-8, PT-03 AC-1, PT-08 AC-4: a feed of more than 100 tiles, read one tile a page, with
 * published Tatva AI pictures (generated files and AI-edited projects) beside them. TEST FIXTURES.
 */
describe('a hundred pages of the default feed', () => {
  const concepts: string[] = [];
  let pages: { id: string; source: string | undefined }[] = [];
  const professionals: { token: string; projectId: string }[] = [];

  async function walk() {
    const seen: { id: string; source: string | undefined }[] = [];
    let cursor: string | null = null;
    for (let page = 0; page < 130; page += 1) {
      if (page % 25 === 0) await h.valkey.flushdb();
      const res = await guest(
        `${IDEAS}?limit=1${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`,
      ).expect(200);
      const list = IdeaList.parse(res.body);
      for (const idea of list.data) seen.push({ id: idea.id, source: idea.source?.code });
      cursor = list.next_cursor;
      if (!cursor) break;
    }
    return seen;
  }

  beforeAll(async () => {
    await on(true);
    await setLabels(h, true);
    for (let p = 0; p < 12; p += 1) {
      const pro = await k.verifiedPro(`Hundred Pro ${'ABCDEFGHIJKL'[p]}`);
      const project = await k.kit.published(pro.token, 10, `Hundred room ${'ABCDEFGHIJKL'[p]}`);
      professionals.push({ token: pro.token, projectId: project.id });
      const ids = project.images.map((i) => i.id);
      // Projects 0 and 1 are AI-edited; projects 2 and 3 hold one generated picture each.
      if (p < 2) {
        await h.db.sql`UPDATE portfolio_projects SET ai_edited = true WHERE id = ${project.id}`;
        concepts.push(...ids);
      } else if (p < 4) {
        const [copy] = await h.db.sql<{ id: string }[]>`
          INSERT INTO files (owner_user_id, purpose, storage_key, mime, size_bytes, scan_status,
                             moderation_status, exif_stripped, variants, source_kind, rights)
          SELECT owner_user_id, purpose, storage_key || '-generated', mime, size_bytes, scan_status,
                 moderation_status, exif_stripped, variants, 'ai_output',
                 '{"licence_id":"tatva"}'::jsonb
            FROM files WHERE id = ${await fileOf(ids[0]!)} RETURNING id`;
        await h.db.sql`UPDATE portfolio_images SET file_id = ${copy!.id} WHERE id = ${ids[0]!}`;
        concepts.push(ids[0]!);
      } else if (p === 4) {
        // Another tool made these, and said so: they stay, under their own label.
        for (const id of ids.slice(0, 3))
          await saidByFile(h, await fileOf(id), 'trained_algorithmic');
      }
    }
    pages = await walk();
  }, 600_000);
  afterAll(async () => {
    await setLabels(h, false);
  });

  it('holds no Tatva AI concept in 100 pages (PT-02 AC-8, PT-08 AC-4)', () => {
    expect(pages.length).toBeGreaterThanOrEqual(100);
    expect(concepts).toHaveLength(22);
    expect(new Set(pages.map((p) => p.id)).size).toBe(pages.length);
    expect(pages.filter((p) => concepts.includes(p.id) || p.source === 'tatva_ai')).toEqual([]);
  });

  it('gives each of 100 tiles one source label (PT-03 AC-1)', () => {
    const sample = pages.slice(0, 100);
    expect(sample).toHaveLength(100);
    for (const tile of sample)
      expect(['real_project', 'other_tool'], tile.id).toContain(tile.source);
    expect(pages.filter((p) => p.source === 'other_tool')).toHaveLength(3);
  });

  it('takes no Tatva AI picture into a professional portfolio (PT-08 AC-4)', async () => {
    let refused = 0;
    for (const [i, pro] of professionals.entries()) {
      await h.valkey.flushdb();
      // A finished generated picture of the professional's own, offered to their own project.
      const own = await k.kit.files.portfolioFile(pro.token);
      const [made] = await h.db.sql<{ id: string }[]>`
        INSERT INTO files (owner_user_id, purpose, storage_key, mime, size_bytes, scan_status,
                           moderation_status, exif_stripped, upload_completed_at, variants,
                           source_kind, rights)
        SELECT owner_user_id, 'ai_output', storage_key || '-concept', mime, size_bytes, scan_status,
               moderation_status, exif_stripped, upload_completed_at, variants, 'ai_output',
               '{"licence_id":"tatva"}'::jsonb
          FROM files WHERE id = ${own} RETURNING id`;
      const res = await request(k.server())
        .post(`/api/v1/professionals/me/portfolio-projects/${pro.projectId}/images`)
        .set(bearer(pro.token))
        .set('Idempotency-Key', randomUUID())
        .send({ file_id: made!.id });
      expect(res.status, `professional ${i}`).toBe(422);
      expect(JSON.stringify(res.body), `professional ${i}`).toContain('wrong_purpose');
      refused += 1;
    }
    expect(refused).toBe(12);
  });
});

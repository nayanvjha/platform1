import { randomUUID } from 'node:crypto';
import type { ImageEmbedder } from '@tatva/ai/clip';
import { LIBRARY_HOLDER_USER_ID } from '@tatva/db';
import { connectAs, createTempDatabase } from '@tatva/db/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { embedFile, runVisualEmbedBackfill, type EmbedDeps } from '../src/media/embed-job';

/**
 * PT-07: the manual library embedding job with a fake encoder, against a stand-in `vector` type
 * (the test database has no pgvector). TEST FIXTURES only.
 */
let temp: Awaited<ReturnType<typeof createTempDatabase>>;
/** The job runs as the worker's own database role, so its grants are tested too. */
let worker: ReturnType<typeof connectAs>;
let reads: string[];
let inFlight = 0;
let mostAtOnce = 0;

const embedder = (modelVersion = 'fake-v1', onEmbed?: () => Promise<unknown>): ImageEmbedder => ({
  modelVersion,
  dimensions: 2,
  embed: async () => {
    inFlight += 1;
    mostAtOnce = Math.max(mostAtOnce, inFlight);
    await onEmbed?.();
    await new Promise((r) => setTimeout(r, 1));
    inFlight -= 1;
    return [1, 0];
  },
});
const deps = (e: ImageEmbedder | null): EmbedDeps => ({
  sql: worker,
  storage: {
    read: (key: string) => {
      reads.push(key);
      return Promise.resolve(Buffer.from('a picture'));
    },
  },
  log: { info: () => undefined, warn: () => undefined },
  embedder: e,
});
const setOn = (on: boolean) => temp.sql`
  UPDATE settings SET value = ${JSON.stringify({ enabled: on })}::jsonb
   WHERE key = 'features.mvx_visual_search'`;
const vectors = async () =>
  (
    await temp.sql<{ file_id: string; model: string }[]>`
      SELECT file_id, model FROM file_embeddings ORDER BY file_id, model`
  ).map((r) => `${r.file_id}:${r.model}`);

async function picture(ai: boolean): Promise<{ file: string; licence: string }> {
  const [source] = await temp.sql<{ id: string }[]>`
    INSERT INTO content_sources (channel, name) VALUES ('tatva_editorial', 'Tatva editorial')
    RETURNING id`;
  const [licence] = await temp.sql<{ id: string }[]>`
    INSERT INTO content_licences (source_id, licence_type, rights_holder, allowed_commercial,
                                  allowed_edit, allowed_ai_features, attribution_required,
                                  attribution_text, starts_at, review_due_at)
    VALUES (${source!.id}, 'tatva-assignment', 'Tatva Environment', true, true, ${ai}, true,
            'Photo for Tatva (test)', now() - interval '30 days', now() + interval '90 days')
    RETURNING id`;
  const file = randomUUID();
  await temp.sql`
    INSERT INTO files (id, owner_user_id, purpose, storage_key, mime, size_bytes, width, height,
                       scan_status, moderation_status, exif_stripped, upload_completed_at,
                       source_kind, rights, variants, variants_meta)
    VALUES (${file}, ${LIBRARY_HOLDER_USER_ID}, 'library_asset', ${`files/${file}/original.jpg`},
            'image/jpeg', 64, 800, 600, 'clean', 'approved', true, now(), 'tatva_owned',
            ${JSON.stringify({ licence_id: 'tatva-assignment', licence_record_id: licence!.id })}::jsonb,
            ${JSON.stringify({ display: `files/${file}/display.jpg` })}::jsonb, '{}'::jsonb)`;
  const [category] = await temp.sql<{ id: string }[]>`
    SELECT id FROM studio_categories WHERE slug = 'living-rooms'`;
  const [design] = await temp.sql<{ id: string }[]>`
    INSERT INTO studio_designs (source_kind, file_id, category_id, title, attribution, status,
                                published_at)
    VALUES ('licensed', ${file}, ${category!.id}, 'A calm room',
            ${JSON.stringify({ creator: 'Tatva Environment', licence_id: licence!.id, source_ref: null, consent_ref: null, label: 'tatva_editorial' })}::jsonb,
            'published', now())
    RETURNING id`;
  await temp.sql`
    INSERT INTO library_assets (status, source_id, licence_id, file_id, title, room_type,
                                category_id, content_kind, checklist, studio_design_id, published_at)
    VALUES ('published', ${source!.id}, ${licence!.id}, ${file}, 'A calm room', 'living',
            ${category!.id}, 'editorial', '{}'::jsonb, ${design!.id}, now())`;
  return { file, licence: licence!.id };
}

let good: string[];
let refused: string;

beforeAll(async () => {
  temp = await createTempDatabase();
  worker = connectAs(temp.url, 'tatva_worker');
  good = [(await picture(true)).file, (await picture(true)).file].sort();
  refused = (await picture(false)).file;
});
beforeEach(() => {
  reads = [];
  mostAtOnce = 0;
});
afterAll(async () => {
  await worker?.end();
  await temp?.drop();
});

describe('library embedding job (PT-07)', () => {
  it('does nothing on a database with no vector table', async () => {
    await setOn(true);
    expect(await runVisualEmbedBackfill(deps(embedder()))).toMatchObject({
      embedded: 0,
      stopped: 'no_index',
    });
    expect(reads).toEqual([]);
  });

  describe('with the index', () => {
    beforeAll(async () => {
      await temp.sql`CREATE DOMAIN vector AS text`;
      await temp.sql`CREATE TABLE file_embeddings (
        file_id uuid NOT NULL REFERENCES files(id) ON DELETE CASCADE, model text NOT NULL,
        embedding vector NOT NULL, PRIMARY KEY (file_id, model))`;
      // The grants 0281 gives the real table.
      await temp.sql`GRANT SELECT, INSERT, DELETE ON file_embeddings TO tatva_worker`;
    });

    it('reads and writes nothing while the switch is off or no model is configured', async () => {
      await setOn(false);
      expect(await runVisualEmbedBackfill(deps(embedder()))).toMatchObject({
        embedded: 0,
        stopped: 'switch_off',
      });
      await setOn(true);
      expect(await runVisualEmbedBackfill(deps(null))).toMatchObject({
        embedded: 0,
        stopped: 'no_model',
      });
      expect(reads).toEqual([]);
      expect(await vectors()).toEqual([]);
    });

    it('embeds only licensed pictures, one at a time, and a second run does nothing', async () => {
      await setOn(true);
      expect(await runVisualEmbedBackfill(deps(embedder()))).toMatchObject({
        embedded: 2,
        failed: 0,
      });
      expect(await vectors()).toEqual(good.map((f) => `${f}:fake-v1`));
      expect(reads.sort()).toEqual(good.map((f) => `files/${f}/display.jpg`));
      expect(mostAtOnce).toBe(1);
      reads = [];
      expect(await runVisualEmbedBackfill(deps(embedder()))).toMatchObject({ embedded: 0 });
      expect(await embedFile({ ...deps(null), embedder: embedder() }, good[0]!)).toBe('already');
      expect(await embedFile({ ...deps(null), embedder: embedder() }, refused)).toBe('ineligible');
      expect(reads).toEqual([]);
    });

    it('embeds again for a new model version and drops the old vectors', async () => {
      expect(await runVisualEmbedBackfill(deps(embedder('fake-v2')))).toMatchObject({
        embedded: 2,
      });
      expect(await vectors()).toEqual(good.map((f) => `${f}:fake-v2`));
    });

    it('stops at the limit and carries on past a picture it cannot read', async () => {
      await temp.sql`DELETE FROM file_embeddings`;
      expect(await runVisualEmbedBackfill(deps(embedder()), { limit: 1 })).toMatchObject({
        embedded: 1,
      });
      await temp.sql`DELETE FROM file_embeddings`;
      let calls = 0;
      const flaky = embedder('fake-v1', () =>
        ++calls === 1 ? Promise.reject(new Error('bad picture')) : Promise.resolve(),
      );
      expect(await runVisualEmbedBackfill(deps(flaky))).toMatchObject({ embedded: 1, failed: 1 });
      inFlight = 0;
    });

    it('stops embedding as soon as the switch goes off', async () => {
      await temp.sql`DELETE FROM file_embeddings`;
      const out = await runVisualEmbedBackfill(deps(embedder('fake-v1', () => setOn(false))));
      expect(out).toMatchObject({ embedded: 1, stopped: 'switch_off' });
      await setOn(true);
    });

    it('gives no vector to a picture withdrawn while it was being encoded, and prunes a lapsed one', async () => {
      await temp.sql`DELETE FROM file_embeddings`;
      const going = await picture(true);
      const lapse = () => temp.sql`
        UPDATE content_licences SET expires_at = now() - interval '1 minute'
         WHERE id = ${going.licence}`;
      const e = { ...deps(null), embedder: embedder('fake-v1', lapse) };
      expect(await embedFile(e, going.file)).toBe('ineligible');
      expect(await vectors()).toEqual([]);
      // A vector left behind by a lapse no trigger saw.
      await temp.sql`INSERT INTO file_embeddings VALUES (${refused}, 'fake-v1', '[0]')`;
      expect(await runVisualEmbedBackfill(deps(null))).toMatchObject({ pruned: 1 });
      expect(await vectors()).toEqual([]);
    });
  });
});

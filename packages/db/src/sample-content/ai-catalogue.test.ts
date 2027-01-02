import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Storage } from '@tatva/storage';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTempDatabase } from '../testing/temp-database';
import { AiCatalogueRefused, AI_SOURCE_NAME, runAiCatalogue } from './ai-catalogue';

/**
 * The AI catalogue import (D-AIC-01): images are stored, published with the AI label and shown in
 * their collection; a batch may name its own source; a second run changes nothing; on production
 * it takes only the approved manifest; and it refuses every other environment.
 */
type Temp = Awaited<ReturnType<typeof createTempDatabase>>;
let temp: Temp;
let dir: string;
const stored = new Map<string, Buffer>();
const storage = {
  write: (key: string, bytes: Buffer) => {
    stored.set(key, bytes);
    return Promise.resolve();
  },
} as unknown as Storage;
const TEST = { env: { APP_ENV: 'test' }, allowTestDatabase: true };

const item = (key: string, generator?: string) => ({
  key,
  file: 'room.jpg',
  title: `Kitchen ${key}`,
  summary: 'A made-up kitchen.',
  room_type: 'kitchen',
  category: 'modular-kitchens',
  ...(generator ? { generator } : {}),
  collection: { slug: `set-${key}`, title: `Set ${key}`, dek: 'AI-made rooms.', node_slug: null },
});
const manifest = (value: unknown) =>
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify(value));

beforeAll(async () => {
  temp = await createTempDatabase({ seed: true });
  await temp.sql`INSERT INTO staff (email, name, role) VALUES ('owner@example.test', 'Owner', 'super_admin')`;
  dir = mkdtempSync(join(tmpdir(), 'ai-catalogue-'));
  await sharp({ create: { width: 1248, height: 832, channels: 3, background: '#b9a184' } })
    .jpeg()
    .toFile(join(dir, 'room.jpg'));
});
afterAll(async () => {
  if (dir) rmSync(dir, { recursive: true, force: true });
  await temp?.drop?.();
});

describe('AI catalogue import', () => {
  it('stores and shows a batch under the source its manifest names, once', async () => {
    const source = {
      name: 'Drawn rooms',
      agreement: 'From Tatva drawings',
      notes: 'Made-up rooms.',
    };
    manifest({ source, items: [item('a', 'gemini-nano-banana-3')] });
    const first = await runAiCatalogue(temp.sql, storage, dir, TEST);
    expect(first).toMatchObject({ published: 1, skipped: 0, collections: 1 });
    expect(stored.size).toBe(5);

    const shown = await temp.sql`
      SELECT v.made_with_ai, d.attribution ->> 'label' AS label, s.name, s.agreement_ref,
             a.quality ->> 'generator' AS generator
        FROM collection_items_visible v
        JOIN studio_designs d ON d.id = v.design_id
        JOIN library_assets a ON a.studio_design_id = d.id
        JOIN content_sources s ON s.id = a.source_id`;
    expect(shown).toEqual([
      {
        made_with_ai: true,
        label: 'ai_concept',
        name: 'Drawn rooms',
        agreement_ref: 'From Tatva drawings',
        generator: 'gemini-nano-banana-3',
      },
    ]);

    const again = await runAiCatalogue(temp.sql, storage, dir, TEST);
    expect(again).toMatchObject({ published: 0, skipped: 1 });
    expect(stored.size).toBe(5);
  });

  it('keeps the first batch source and model when the manifest names none', async () => {
    manifest({ items: [item('b')] });
    await runAiCatalogue(temp.sql, storage, dir, TEST);
    const [row] = await temp.sql`
      SELECT s.name, a.quality ->> 'generator' AS generator FROM library_assets a
        JOIN content_sources s ON s.id = a.source_id WHERE a.provider_asset_id = 'b'`;
    expect(row).toEqual({ name: AI_SOURCE_NAME, generator: 'gemini-nano-banana-2.1' });
  });

  it('puts a later batch after the images its collection already has', async () => {
    const collection = { slug: 'open', title: 'Open', dek: 'Grows.', node_slug: null };
    for (const key of ['d', 'c']) {
      manifest({
        source: { name: `Batch ${key}`, agreement: `Made for ${key}`, notes: 'Made up.' },
        items: [{ ...item(key), collection }],
      });
      await runAiCatalogue(temp.sql, storage, dir, TEST);
    }
    const rows = await temp.sql`
      SELECT a.provider_asset_id AS key, i.position FROM collection_items i
        JOIN collections c ON c.id = i.collection_id JOIN library_assets a ON a.id = i.library_asset_id
       WHERE c.slug = 'open' ORDER BY i.position`;
    expect(rows).toEqual([
      { key: 'd', position: 0 },
      { key: 'c', position: 1 },
    ]);
  });

  it('publishes nothing without an owner, and accepts the system record as one', async () => {
    await temp.sql`UPDATE staff SET role = 'ops'`;
    const before = stored.size;
    manifest({ items: [item('e')] });
    await expect(runAiCatalogue(temp.sql, storage, dir, TEST)).rejects.toBeInstanceOf(
      AiCatalogueRefused,
    );
    expect(stored.size).toBe(before);
    await temp.sql`INSERT INTO staff (email, name, role) VALUES ('catalogue-system@tatva.invalid', 'System', 'ops')`;
    expect(await runAiCatalogue(temp.sql, storage, dir, TEST)).toMatchObject({ published: 1 });
  });

  it('takes on production only the batch whose manifest was approved', async () => {
    const env = { APP_ENV: 'production', RAILWAY_ENVIRONMENT_NAME: 'production' };
    const sha = () =>
      createHash('sha256')
        .update(readFileSync(join(dir, 'manifest.json')))
        .digest('hex');
    manifest({ items: [item('f')] });
    const approvedSha256 = sha();
    const run = (o: object) => runAiCatalogue(temp.sql, storage, dir, { env, ...o });
    await expect(run({})).rejects.toBeInstanceOf(AiCatalogueRefused);
    await expect(run({ approvedSha256: 'yes' })).rejects.toBeInstanceOf(AiCatalogueRefused);
    await expect(
      run({ approvedSha256, env: { ...env, RAILWAY_ENVIRONMENT_NAME: 'staging' } }),
    ).rejects.toBeInstanceOf(AiCatalogueRefused);
    expect(await run({ approvedSha256 })).toMatchObject({ published: 1 });
    manifest({ items: [item('g')] });
    await expect(run({ approvedSha256 })).rejects.toBeInstanceOf(AiCatalogueRefused);
  });

  it('refuses any other environment', async () => {
    await expect(
      runAiCatalogue(temp.sql, storage, dir, { env: { APP_ENV: 'development' } }),
    ).rejects.toBeInstanceOf(AiCatalogueRefused);
  });
});

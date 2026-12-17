import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { SmcSuiteResult, type SmcMeasured } from '@tatva/contracts';
import { createTempDatabase } from '@tatva/db/testing';
import { timing } from '@tatva/design';
import type { Storage } from '@tatva/storage';
import sharp from 'sharp';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { runCanvasExport } from '../src/jobs/canvas-export';

/**
 * SMC-27: the export suite of the one benchmark harness (apps/api/test/ai/ahs-harness/smc). The real
 * export job on generated canvases, with storage in memory, so the time is drawing and not a
 * network. The time is written, never judged (D-SMC-09). Hard rule: the picture is the frame's size.
 */
const RUNS = 5;
let temp: Awaited<ReturnType<typeof createTempDatabase>>;
let owner: string;
let project: string;
const objects = new Map<string, Buffer>();
const storage = {
  read: (key: string) => Promise.resolve(objects.get(key)),
  write: (key: string, body: Buffer) => {
    objects.set(key, body);
    return Promise.resolve();
  },
  remove: () => Promise.resolve(),
} as unknown as Storage;

/** The artboards SMC-02 proposes first: a square post, a story and a wide board, in pixels. */
const FRAMES = [
  [1080, 1080],
  [1080, 1920],
  [1920, 1080],
] as const;

beforeAll(async () => {
  temp = await createTempDatabase();
  const [u] = await temp.sql<{ id: string }[]>`
    INSERT INTO users (phone, name, status, active_role)
    VALUES ('+919800015027', 'Asha Rao', 'active', 'homeowner') RETURNING id`;
  owner = u!.id;
  const [p] = await temp.sql<{ id: string }[]>`
    INSERT INTO home_projects (owner_user_id, name) VALUES (${owner}, 'Flat') RETURNING id`;
  project = p!.id;
});
afterAll(async () => {
  await temp?.drop();
});

/** One frame of `w` by `h` holding 20 elements. */
async function frame(w: number, h: number) {
  const [d] = await temp.sql<{ id: string }[]>`
    INSERT INTO canvas_documents (project_id, owner_user_id, title)
    VALUES (${project}, ${owner}, 'Bench') RETURNING id`;
  const add = async (
    type: string,
    parent: string | null,
    z: number,
    box: number[],
    props: object,
  ) => {
    const [r] = await temp.sql<{ id: string }[]>`
      INSERT INTO canvas_elements (document_id, parent_id, type, z, x, y, w, h, rotation, props, locked, created_by)
      VALUES (${d!.id}, ${parent}, ${type}, ${z}, ${box[0]!}, ${box[1]!}, ${box[2]!}, ${box[3]!}, 0,
              ${JSON.stringify(props)}::jsonb, false, ${owner}) RETURNING id`;
    return r!.id;
  };
  const f = await add('frame', null, 0, [0, 0, w, h], { name: 'Board' });
  for (let i = 0; i < 20; i += 1)
    await add(
      i % 2 ? 'text' : 'shape',
      f,
      i + 1,
      [(i % 5) * 200 + 20, Math.floor(i / 5) * 200 + 20, 180, 160],
      i % 2 ? { text: `Teak and cane ${i}`, size: 'm' } : { shape: 'rectangle', fill: 'sage' },
    );
  return { doc: d!.id, f };
}

it('draws each artboard at its own size and records the time per page', async () => {
  const results: SmcMeasured[] = [];
  let wrong = 0;
  for (const [w, h] of FRAMES) {
    const { doc, f } = await frame(w, h);
    const times: number[] = [];
    for (let i = 0; i < RUNS; i += 1) {
      const [e] = await temp.sql<{ id: string }[]>`
        INSERT INTO canvas_exports (document_id, requested_by, format, scope, scale, doc_version)
        VALUES (${doc}, ${owner}, 'png', ${JSON.stringify({ kind: 'frames', ids: [f] })}::jsonb, 1, 1)
        RETURNING id`;
      const t = performance.now();
      expect(await runCanvasExport({ sql: temp.sql, storage }, e!.id)).toBe('ready');
      times.push(performance.now() - t);
      const [file] = await temp.sql<{ key: string }[]>`
        SELECT f.storage_key AS key FROM canvas_exports x JOIN files f ON f.id = x.file_id
         WHERE x.id = ${e!.id}`;
      const meta = await sharp(objects.get(file!.key)).metadata();
      if (meta.width !== w || meta.height !== h) wrong += 1;
    }
    results.push({
      metric: 'export_page_ms',
      state: 'measured',
      case: `PNG ${w} by ${h}, 20 elements`,
      ...timing(times),
      data_set: 'generated canvas, storage in memory',
    });
  }
  results.push({
    metric: 'export_size_mismatch',
    state: 'measured',
    case: 'PNG at scale 1',
    value: wrong,
    samples: FRAMES.length * RUNS,
    data_set: 'generated canvas, storage in memory',
  });
  const suite = SmcSuiteResult.parse({ suite: 'smc-export', results });
  const out = process.env.SMC_BENCH_OUT;
  if (out) {
    mkdirSync(out, { recursive: true });
    writeFileSync(join(out, 'smc-export.json'), `${JSON.stringify(suite, null, 2)}\n`);
  }
  expect(wrong).toBe(0);
}, 60_000);

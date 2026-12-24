import { createTempDatabase } from '@tatva/db/testing';
import type { Storage } from '@tatva/storage';
import { PDFDocument } from 'pdf-lib';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runCanvasExport } from '../src/jobs/canvas-export';

/**
 * MB-09: what an export for other people holds. Notes, empty template places and hidden things are
 * not drawn or listed; a Tatva AI picture always brings its label; a picture whose permission ended is
 * the neutral tile; a chosen shape has its exact size in pixels.
 */
type Temp = Awaited<ReturnType<typeof createTempDatabase>>;
let temp: Temp;
let owner: string;
let project: string;
const objects = new Map<string, Buffer>();
const storage = {
  read: (key: string) => {
    const b = objects.get(key);
    return b ? Promise.resolve(b) : Promise.reject(new Error('missing'));
  },
  write: (key: string, body: Buffer) => {
    objects.set(key, body);
    return Promise.resolve();
  },
  remove: () => Promise.resolve(),
} as unknown as Storage;

const RED = { r: 220, g: 20, b: 20 };
const one = <T>(rows: readonly T[]): T => rows[0]!;

async function file(purpose: string): Promise<string> {
  const key = `files/${purpose}-${objects.size}.jpg`;
  objects.set(
    key,
    await sharp({ create: { width: 200, height: 200, channels: 3, background: RED } })
      .jpeg()
      .toBuffer(),
  );
  return one(
    await temp.sql<{ id: string }[]>`
      INSERT INTO files (owner_user_id, purpose, visibility, storage_key, mime, size_bytes, width, height, sha256, scan_status, moderation_status, exif_stripped, upload_completed_at, source_kind, variants)
      VALUES (${owner}, ${purpose}, 'private', ${`${key}.raw`}, 'image/jpeg', 10, 200, 200, ${'a'.repeat(64)}, 'clean', 'pending', true, now(),
              ${purpose === 'ai_output' ? 'ai_output' : 'user_upload'}, ${JSON.stringify({ display: key })}::jsonb) RETURNING id`,
  ).id;
}

type El = Record<string, unknown> & { type: string };
/** A moodboard with one white 800 by 600 page and the items on it. */
async function board(items: El[]): Promise<string> {
  const doc = one(
    await temp.sql<{ id: string }[]>`
      INSERT INTO canvas_documents (project_id, owner_user_id, title) VALUES (${project}, ${owner}, 'Living room') RETURNING id`,
  ).id;
  const ids: string[] = [];
  for (const [i, e] of [
    { type: 'frame', w: 800, h: 600, props: { name: 'Page', fill: 'white' } },
    ...items,
  ].entries()) {
    const x = e;
    ids.push(
      one(
        await temp.sql<{ id: string }[]>`
          INSERT INTO canvas_elements (document_id, parent_id, type, z, x, y, w, h, rotation, props, file_id, locked, hidden, created_by)
          VALUES (${doc}, ${typeof x.inside === 'number' ? ids[x.inside]! : null}, ${x.type}, ${i + 1}, ${(x.x as number) ?? 0}, ${(x.y as number) ?? 0},
                  ${(x.w as number) ?? 200}, ${(x.h as number) ?? 200}, 0, ${JSON.stringify(x.props ?? {})}::jsonb,
                  ${((x.props as Record<string, unknown> | undefined)?.file_id as string) ?? null}, false, ${x.hidden === true}, ${owner})
          RETURNING id`,
      ).id,
    );
  }
  return doc;
}

async function run(doc: string, o: { format?: string; size?: string | null; list?: boolean } = {}) {
  const id = one(
    await temp.sql<{ id: string }[]>`
      INSERT INTO canvas_exports (document_id, requested_by, format, scope, scale, doc_version, footer, item_list, size)
      VALUES (${doc}, ${owner}, ${o.format ?? 'png'}, ${JSON.stringify({ kind: 'board', outside: true })}::jsonb, 1, 1,
              true, ${o.list ?? false}, ${o.size === undefined ? '4_3' : o.size}) RETURNING id`,
  ).id;
  expect(await runCanvasExport({ sql: temp.sql, storage }, id)).toBe('ready');
  const key = one(
    await temp.sql<{ key: string }[]>`
      SELECT f.storage_key AS key FROM canvas_exports e JOIN files f ON f.id = e.file_id WHERE e.id = ${id}`,
  ).key;
  return objects.get(key)!;
}
const rows = async (png: Buffer, top: number, height: number) => {
  const { width } = await sharp(png).metadata();
  return sharp(png).extract({ left: 0, top, width: width, height }).removeAlpha().raw().toBuffer();
};
const BAND = 45;
/** Dark pixels between the title and "Made on Tatva": where the label's words are and nothing else is. */
async function labelled(png: Buffer): Promise<boolean> {
  const { width, height } = await sharp(png).metadata();
  const px = await sharp(png)
    .extract({
      left: Math.round(width * 0.5),
      top: height - BAND,
      width: Math.round(width * 0.37),
      height: BAND,
    })
    .greyscale()
    .raw()
    .toBuffer();
  return px.some((v) => v < 160);
}
const red = (px: Buffer) => {
  for (let i = 0; i + 2 < px.length; i += 3)
    if (px[i]! > 180 && px[i + 1]! < 80 && px[i + 2]! < 80) return true;
  return false;
};

beforeAll(async () => {
  temp = await createTempDatabase();
  owner = one(
    await temp.sql<{ id: string }[]>`
      INSERT INTO users (phone, name, status, active_role) VALUES ('+919800015901', 'Asha Rao', 'active', 'homeowner') RETURNING id`,
  ).id;
  project = one(
    await temp.sql<{ id: string }[]>`
      INSERT INTO home_projects (owner_user_id, name) VALUES (${owner}, 'Flat') RETURNING id`,
  ).id;
});
afterAll(async () => {
  await temp?.drop();
});

describe('an export for other people (MB-09)', () => {
  it('is the same picture with or without notes, empty places and hidden things (AC-4)', async () => {
    const kept: El = { type: 'text', inside: 0, x: 40, y: 40, w: 400, props: { text: 'Oak' } };
    const clean = await run(await board([kept]));
    const messy = await run(
      await board([
        kept,
        { type: 'sticky', inside: 0, x: 300, y: 200, props: { text: 'Do not tell the builder' } },
        {
          type: 'frame',
          inside: 0,
          x: 500,
          y: 300,
          props: { name: 'Add a photo', fill: 'sand', slot: { kind_hint: 'image', order: 0 } },
        },
        { type: 'shape', inside: 0, x: 10, y: 300, hidden: true, props: { shape: 'rectangle' } },
      ]),
    );
    expect(Buffer.compare(await rows(clean, 0, 1755), await rows(messy, 0, 1755))).toBe(0);
  });

  // MB-02 AC-6 and MB-09 AC-4: ten exports, each with its own empty places, a hidden item, a note
  // and a comment pinned on the board. None of them changes a pixel.
  it('leaves empty places, hidden items, notes and comment pins out of 10 of 10 exports', async () => {
    for (let i = 0; i < 10; i += 1) {
      const kept: El = {
        type: 'text',
        inside: 0,
        x: 30 + i * 8,
        y: 30 + i * 5,
        w: 400,
        props: { text: `Oak ${i}` },
      };
      const clean = await run(await board([kept]));
      const doc = await board([
        kept,
        {
          type: 'frame',
          inside: 0,
          x: 40 + i * 30,
          y: 200 + i * 10,
          props: { name: 'Add a photo', fill: 'sand', slot: { kind_hint: 'image', order: 0 } },
        },
        {
          type: 'shape',
          inside: 0,
          x: 500 - i * 20,
          y: 100,
          hidden: true,
          props: { shape: 'rectangle' },
        },
        { type: 'sticky', inside: 0, x: 300, y: 250, props: { text: `Private note ${i}` } },
      ]);
      const [thread] = await temp.sql<{ id: string }[]>`
        INSERT INTO canvas_threads (document_id, made_on_version, anchor_kind, x, y, created_by)
        VALUES (${doc}, 1, 'point', ${100 + i * 50}, ${100 + i * 30}, ${owner}) RETURNING id`;
      await temp.sql`
        INSERT INTO canvas_comments (thread_id, author_user_id, body)
        VALUES (${thread!.id}, ${owner}, ${`Private comment ${i}`})`;
      const messy = await run(doc);
      expect(
        Buffer.compare(await rows(clean, 0, 1755), await rows(messy, 0, 1755)),
        `export ${i}`,
      ).toBe(0);
    }
  }, 120_000);

  it('carries the Tatva AI label on every export with a Tatva AI item, and only then (AC-3)', async () => {
    const own = await file('canvas_asset');
    const ai = await file('ai_output');
    const at = { type: 'image', inside: 0, x: 100, y: 100 };
    expect(await labelled(await run(await board([{ ...at, props: { file_id: own } }])))).toBe(
      false,
    );
    const marks: Record<string, unknown>[] = [
      { file_id: own, made_with_ai: true },
      { file_id: own, generated: { run_id: 'r' } },
      { file_id: own, suggested: 'tatva_ai' },
      // The element lost its mark; the file still says who made it.
      { file_id: ai },
      { file_id: ai, made_with_ai: false },
    ];
    for (const props of marks)
      for (const size of ['4_3', 'a4'])
        expect(await labelled(await run(await board([{ ...at, props }]), { size }))).toBe(true);
  });

  it('has the exact size of its shape (AC-6)', async () => {
    const doc = await board([]);
    const of = async (size: string) => {
      const m = await sharp(await run(doc, { size })).metadata();
      return [m.width, m.height];
    };
    expect(await of('4_3')).toEqual([2400, 1800]);
    expect(await of('9_16')).toEqual([1350, 2400]);
  });

  it('draws a picture whose permission ended as the neutral tile', async () => {
    const pic = await file('canvas_asset');
    const at = { type: 'image', inside: 0, x: 100, y: 100 };
    const ended = { kind: 'collection_item', id: '7b7e11b0-0000-4000-8000-000000000001' };
    const whole = (png: Buffer) => rows(png, 0, 1700);
    expect(red(await whole(await run(await board([{ ...at, props: { file_id: pic } }]))))).toBe(
      true,
    );
    expect(
      red(await whole(await run(await board([{ ...at, props: { file_id: pic, source: ended } }])))),
    ).toBe(false);
  });

  it('a PDF adds the page of what is on it; what is hidden is not listed', async () => {
    const product = (props: Record<string, unknown>, more = {}): El => ({
      type: 'product',
      inside: 0,
      props: { name: 'Teak sofa', ...props },
      ...more,
    });
    const pages = async (items: El[]) =>
      PDFDocument.load(await run(await board(items), { format: 'pdf', size: 'a4', list: true }));
    expect((await pages([product({})])).getPageCount()).toBe(2);
    const many = Array.from({ length: 30 }, () => product({}));
    expect((await pages(many)).getPageCount()).toBeGreaterThan(3);
    const hidden: El[] = many.map((e, i) => (i ? { ...e, inside: 1 } : { ...e, type: 'group' }));
    hidden[0]!.hidden = true;
    expect((await pages(hidden)).getPageCount()).toBe(2);
  });
});

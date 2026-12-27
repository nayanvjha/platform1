import fontkit from '@pdf-lib/fontkit';
import { scene } from '@tatva/core';
import { createTempDatabase } from '@tatva/db/testing';
import type { Storage } from '@tatva/storage';
import { PDFDict, PDFDocument, PDFName } from 'pdf-lib';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { canvasSvg, wrap } from '../src/exports/canvas-render';
import { loadFonts } from '../src/jobs/board-export';
import {
  markFailed,
  pdfTextY,
  runCanvasExport,
  runCanvasExportSweep,
} from '../src/jobs/canvas-export';

/**
 * G-15 canvas export: PDF pages equal the frames asked for; PNG of a board; the "Made with AI" mark is
 * drawn (pixel sample); a picture whose file has gone shows the neutral tile; too large fails with a
 * closed reason; the failed path marks the row; save-to-project adds a project asset; the sweep keeps
 * saved files and removes the rest. Storage is an in-memory stand-in (local SeaweedFS is TD-70).
 */
type Temp = Awaited<ReturnType<typeof createTempDatabase>>;
let temp: Temp;
let owner: string;
let project: string;
let doc: string;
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
  remove: (key: string) => {
    objects.delete(key);
    return Promise.resolve();
  },
} as unknown as Storage;

const el = (o: Record<string, unknown>) => ({
  type: 'shape',
  parent_id: null,
  z: 1,
  x: 0,
  y: 0,
  w: 100,
  h: 100,
  rotation: 0,
  props: { shape: 'rectangle', fill: 'sage' },
  locked: false,
  ...o,
});

async function insert(e: Record<string, unknown>): Promise<string> {
  const [r] = await temp.sql<{ id: string }[]>`
    INSERT INTO canvas_elements (document_id, parent_id, type, z, x, y, w, h, rotation, props, file_id, locked, created_by)
    VALUES (${doc}, ${(e.parent_id as string | null) ?? null}, ${e.type as string}, ${e.z as number}, ${e.x as number}, ${e.y as number},
            ${e.w as number}, ${e.h as number}, 0, ${JSON.stringify(e.props)}::jsonb, ${(e.file_id as string | null) ?? null}, false, ${owner})
    RETURNING id`;
  return r!.id;
}

async function exportRow(format: string, scope: object, scale = 1): Promise<string> {
  const [r] = await temp.sql<{ id: string }[]>`
    INSERT INTO canvas_exports (document_id, requested_by, format, scope, scale, doc_version)
    VALUES (${doc}, ${owner}, ${format}, ${JSON.stringify(scope)}::jsonb, ${scale}, 1) RETURNING id`;
  return r!.id;
}

let frameA: string;
let frameB: string;
let aiFile: string;

beforeAll(async () => {
  temp = await createTempDatabase();
  const [u] = await temp.sql<{ id: string }[]>`
    INSERT INTO users (phone, name, status, active_role) VALUES ('+919800015001', 'Asha Rao', 'active', 'homeowner') RETURNING id`;
  owner = u!.id;
  const [p] = await temp.sql<
    { id: string }[]
  >`INSERT INTO home_projects (owner_user_id, name) VALUES (${owner}, 'Flat') RETURNING id`;
  project = p!.id;
  const [d] = await temp.sql<{ id: string }[]>`
    INSERT INTO canvas_documents (project_id, owner_user_id, title) VALUES (${project}, ${owner}, 'Living room') RETURNING id`;
  doc = d!.id;
  // A light picture (so the dark AI badge stands out), stored as the display rung.
  const pic = await sharp({
    create: { width: 400, height: 300, channels: 3, background: { r: 240, g: 236, b: 226 } },
  })
    .jpeg()
    .toBuffer();
  objects.set('files/ai/display.jpg', pic);
  const [f] = await temp.sql<{ id: string }[]>`
    INSERT INTO files (owner_user_id, purpose, visibility, storage_key, mime, size_bytes, width, height, sha256, scan_status, moderation_status, exif_stripped, upload_completed_at, variants)
    VALUES (${owner}, 'canvas_asset', 'private', 'files/ai/x.jpg', 'image/jpeg', 10, 400, 300, ${'d'.repeat(64)}, 'clean', 'pending', true, now(),
            '{"display":"files/ai/display.jpg"}'::jsonb) RETURNING id`;
  aiFile = f!.id;
  frameA = await insert(
    el({ type: 'frame', x: 0, y: 0, w: 600, h: 400, props: { name: 'One', fill: 'white' } }),
  );
  frameB = await insert(
    el({ type: 'frame', x: 700, y: 0, w: 600, h: 400, props: { name: 'Two', fill: 'white' } }),
  );
  await insert(
    el({
      type: 'image',
      x: 50,
      y: 50,
      w: 400,
      h: 300,
      z: 2,
      file_id: aiFile,
      props: { file_id: aiFile, made_with_ai: true },
    }),
  );
  await insert(
    el({
      type: 'product',
      x: 760,
      y: 40,
      w: 240,
      h: 320,
      z: 2,
      props: {
        name: 'Teak table',
        match: 'similar',
        from: 'design',
        size_line: '180 x 90 cm · Estimated',
      },
    }),
  );
});
afterAll(async () => {
  await temp?.drop();
});

describe('renderer', () => {
  it('draws the Made with AI badge over an AI picture (dark pixels at the badge), the match label, never a price', async () => {
    const els = (
      await temp.sql`SELECT id, type, parent_id, z, x, y, w, h, rotation, props, locked, version, file_id FROM canvas_elements WHERE document_id = ${doc}`
    ).map((e) => ({ ...e, z: Number(e.z) })) as never[];
    const pic = await sharp(objects.get('files/ai/display.jpg')).jpeg().toBuffer();
    const svg = canvasSvg(
      els,
      { x: 0, y: 0, w: 600, h: 400 },
      { scale: 1, images: new Map([[aiFile, `data:image/jpeg;base64,${pic.toString('base64')}`]]) },
    );
    expect(svg).toContain('Made with Tatva AI');
    // AI-12: the one label is on the picture itself, not only at the foot of the page.
    expect(svg).toContain('Tatva AI concept, not measured');
    const all = canvasSvg(els, { x: 700, y: 0, w: 600, h: 400 }, { scale: 1, images: new Map() });
    expect(all).toContain('Similar product');
    expect(all).not.toMatch(/₹|price/i);
    const { data, info } = await sharp(Buffer.from(svg))
      .raw()
      .toBuffer({ resolveWithObject: true });
    // Inside the badge (picture at 50,50; badge from 58,58): the ink background, not the light picture.
    const at = (x: number, y: number) => data[(y * info.width + x) * info.channels]!;
    expect(at(62, 62)).toBeLessThan(80);
    expect(at(300, 250)).toBeGreaterThan(200);
  });

  it('the box behind "Made with Tatva AI" is wide enough for the words on it', () => {
    const svg = canvasSvg(
      [
        el({
          id: 'a',
          type: 'image',
          w: 400,
          h: 400,
          props: { file_id: 'f', made_with_ai: true },
        }),
      ] as never,
      { x: 0, y: 0, w: 400, h: 400 },
      { scale: 1, images: new Map([['f', 'data:image/png;base64,']]) },
    );
    const at = svg.indexOf(scene.AI_PICTURE_LEVEL_LABEL);
    expect(at).toBeGreaterThan(0);
    const mark = svg.slice(svg.lastIndexOf('<g><rect', at), at);
    const num = (name: string, from: string) =>
      Number(new RegExp(` ${name}="([\\d.]+)"`).exec(from)![1]);
    const words = mark.slice(mark.lastIndexOf('<text'));
    const font = fontkit.create(loadFonts().plex);
    const run = font.layout(scene.AI_PICTURE_LEVEL_LABEL).advanceWidth / font.unitsPerEm;
    const pad = num('x', words) - num('x', mark);
    expect(num('width', mark)).toBeGreaterThanOrEqual(run * num('font-size', words) + pad * 2);
  });

  it('wraps long text and draws a gone picture as a neutral tile', () => {
    expect(wrap('one two three four five six seven', 60, 16).length).toBeGreaterThan(1);
    const svg = canvasSvg(
      [
        {
          id: '00000000-0000-4000-8000-000000000001',
          type: 'image',
          parent_id: null,
          z: 1,
          x: 0,
          y: 0,
          w: 100,
          h: 100,
          rotation: 0,
          props: { file_id: 'f' },
          locked: false,
          version: 1,
          file_id: 'f',
        } as never,
      ],
      { x: 0, y: 0, w: 100, h: 100 },
      { scale: 1, images: new Map([['f', null]]) },
    );
    expect(svg).toContain('Image no longer available');
  });
});

describe('job', () => {
  it('a PDF of two frames has two pages; a PNG of the board is one picture', async () => {
    const id = await exportRow('pdf', { kind: 'frames', ids: [frameA, frameB] });
    expect(await runCanvasExport({ sql: temp.sql, storage }, id)).toBe('ready');
    const [r] = await temp.sql<{ status: string; page_count: number; key: string }[]>`
      SELECT e.status, e.page_count, f.storage_key AS key FROM canvas_exports e JOIN files f ON f.id = e.file_id WHERE e.id = ${id}`;
    expect(r).toMatchObject({ status: 'ready', page_count: 2 });
    // W1.01 (AC-07): the level printed at issue time stays on the row, whatever changes later.
    const level = async () =>
      (
        await temp.sql<
          { output_level: number }[]
        >`SELECT output_level FROM canvas_exports WHERE id = ${id}`
      )[0]!.output_level;
    expect(await level()).toBe(1);
    await temp.sql`UPDATE canvas_elements SET props = props || '{"made_with_ai": false}'::jsonb`;
    expect(await level()).toBe(1);
    expect((await PDFDocument.load(objects.get(r!.key)!)).getPageCount()).toBe(2);
    const png = await exportRow('png', { kind: 'board' }, 2);
    expect(await runCanvasExport({ sql: temp.sql, storage }, png)).toBe('ready');
    const [p] = await temp.sql<
      { key: string }[]
    >`SELECT f.storage_key AS key FROM canvas_exports e JOIN files f ON f.id = e.file_id WHERE e.id = ${png}`;
    const meta = await sharp(objects.get(p!.key)).metadata();
    expect(meta.format).toBe('png');
    expect(meta.width).toBe((1300 + 48) * 2);
  });

  it('too large fails with a closed reason; the failed path marks a queued row', async () => {
    const id = await exportRow('png', { kind: 'board' }, 2);
    expect(await runCanvasExport({ sql: temp.sql, storage }, id, 1_000_000)).toBe('failed');
    expect(
      (await temp.sql`SELECT status, error_code FROM canvas_exports WHERE id = ${id}`)[0],
    ).toEqual({ status: 'failed', error_code: 'too_large' });
    const q = await exportRow('jpg', { kind: 'board' });
    await markFailed(temp.sql, q, 'crashed');
    expect((await temp.sql`SELECT status FROM canvas_exports WHERE id = ${q}`)[0]).toEqual({
      status: 'failed',
    });
  });

  it('save to project adds a file asset; the sweep keeps it and removes the rest', async () => {
    const id = await exportRow('jpg', { kind: 'frames', ids: [frameA], save_to_project: true });
    expect(await runCanvasExport({ sql: temp.sql, storage }, id)).toBe('ready');
    const [a] = await temp.sql<{ kind: string; source_kind: string }[]>`
      SELECT a.kind, a.source_kind FROM project_assets a JOIN canvas_exports e ON e.file_id = a.file_id WHERE e.id = ${id}`;
    expect(a).toEqual({ kind: 'file', source_kind: 'canvas' });
    await temp.sql`UPDATE canvas_exports SET finished_at = now() - interval '2 hours' WHERE status = 'ready'`;
    const { removed } = await runCanvasExportSweep({ sql: temp.sql, storage }, 30);
    expect(removed).toBe(2);
    const [kept] = await temp.sql<{ deleted: boolean }[]>`
      SELECT f.deleted_at IS NOT NULL AS deleted FROM canvas_exports e JOIN files f ON f.id = e.file_id WHERE e.id = ${id}`;
    expect(kept).toEqual({ deleted: false });
  });
});

describe('hidden layers', () => {
  it('a hidden group and what is inside it are left out of the export', async () => {
    const g = await insert(el({ type: 'group', x: 3000, y: 0, w: 200, h: 200 }));
    await insert(el({ parent_id: g, x: 0, y: 0, w: 200, h: 200 }));
    const lone = await insert(el({ x: 3500, y: 0 }));
    await temp.sql`UPDATE canvas_elements SET hidden = true WHERE id IN (${g}, ${lone})`;
    const png = await exportRow('png', { kind: 'board' }, 1);
    expect(await runCanvasExport({ sql: temp.sql, storage }, png)).toBe('ready');
    const [p] = await temp.sql<
      { key: string }[]
    >`SELECT f.storage_key AS key FROM canvas_exports e JOIN files f ON f.id = e.file_id WHERE e.id = ${png}`;
    // Only the two frames (0 to 1300 wide) and the margin: nothing at x 3000 or beyond.
    expect((await sharp(objects.get(p!.key)).metadata()).width).toBe(1300 + 48);
    await temp.sql`UPDATE canvas_elements SET deleted_at = now() WHERE id IN (${g}, ${lone}) OR parent_id = ${g}`;
  });
});

describe('vector PDF on paper (W2.01, AC-09)', () => {
  it('an A3 landscape PDF has that page size and writes the words as text', async () => {
    const frame = await insert(
      el({
        type: 'frame',
        x: 2000,
        y: 0,
        w: 800,
        h: 600,
        props: { name: 'Words', clip: true, fill: 'white' },
      }),
    );
    await insert(
      el({
        type: 'text',
        parent_id: frame,
        x: 40,
        y: 40,
        w: 600,
        h: 60,
        props: { text: 'Warm oak floor', size: 'l' },
      }),
    );
    const [r] = await temp.sql<{ id: string }[]>`
      INSERT INTO canvas_exports (document_id, requested_by, format, scope, scale, doc_version, paper)
      VALUES (${doc}, ${owner}, 'pdf', ${JSON.stringify({ kind: 'frames', ids: [frame] })}::jsonb, 1, 1, 'A3-landscape')
      RETURNING id`;
    expect(await runCanvasExport({ sql: temp.sql, storage }, r!.id)).toBe('ready');
    const [f] = await temp.sql<{ key: string }[]>`
      SELECT f.storage_key AS key FROM canvas_exports e JOIN files f ON f.id = e.file_id WHERE e.id = ${r!.id}`;
    const bytes = objects.get(f!.key)!;
    const pdf = await PDFDocument.load(bytes);
    const { width, height } = pdf.getPage(0).getSize();
    expect([Math.round(width), Math.round(height)]).toEqual([1191, 842]);
    // A font resource on the page: the words are text a reader can select, not pixels.
    const fonts = pdf.getPage(0).node.Resources()?.lookup(PDFName.of('Font'), PDFDict);
    expect(fonts?.keys().length).toBeGreaterThan(0);
  });

  it('a 25 x 20 cm page comes out as a 25 x 20 cm page, and as that many pixels (SMC-02)', async () => {
    const page = scene.artboard('cm_25x20');
    const frame = await insert(
      el({
        type: 'frame',
        x: 5000,
        y: 0,
        ...scene.artboardBox(page),
        props: { name: 'Page', fill: 'white', artboard: page },
      }),
    );
    const made = async (format: string, scale: number) => {
      const id = await exportRow(format, { kind: 'frames', ids: [frame] }, scale);
      expect(await runCanvasExport({ sql: temp.sql, storage }, id)).toBe('ready');
      const [r] = await temp.sql<{ key: string }[]>`
        SELECT f.storage_key AS key FROM canvas_exports e JOIN files f ON f.id = e.file_id WHERE e.id = ${id}`;
      return objects.get(r!.key)!;
    };
    const { width, height } = (await PDFDocument.load(await made('pdf', 1))).getPage(0).getSize();
    expect((width / 72) * 25.4).toBeCloseTo(250, 3);
    expect((height / 72) * 25.4).toBeCloseTo(200, 3);
    const px = await sharp(await made('png', 2)).metadata();
    expect(Math.abs(px.width - (250 / 25.4) * 72 * 2)).toBeLessThanOrEqual(1);
    expect(Math.abs(px.height - (200 / 25.4) * 72 * 2)).toBeLessThanOrEqual(1);
  });
});

describe('crop, flip and opacity (SMC-04)', () => {
  it('a cropped picture exports only its window, flipped and faded, in every format', async () => {
    // Left half red, right half blue. The window keeps the right half.
    const red = { r: 200, g: 20, b: 20 };
    const blue = { r: 20, g: 20, b: 200 };
    const half = (background: typeof red) =>
      sharp({ create: { width: 200, height: 300, channels: 3, background } })
        .png()
        .toBuffer();
    objects.set(
      'files/two/display.jpg',
      await sharp({ create: { width: 400, height: 300, channels: 3, background: red } })
        .composite([{ input: await half(blue), left: 200, top: 0 }])
        .jpeg({ quality: 95 })
        .toBuffer(),
    );
    const [f] = await temp.sql<{ id: string }[]>`
      INSERT INTO files (owner_user_id, purpose, visibility, storage_key, mime, size_bytes, width, height, sha256, scan_status, moderation_status, exif_stripped, upload_completed_at, variants)
      VALUES (${owner}, 'canvas_asset', 'private', 'files/two/o.jpg', 'image/jpeg', 10, 400, 300, ${'c'.repeat(64)}, 'clean', 'approved', true, now(),
              ${JSON.stringify({ display: 'files/two/display.jpg' })}::jsonb) RETURNING id`;
    const place = (x: number, props: object) =>
      insert(
        el({
          type: 'image',
          x,
          y: 5000,
          w: 200,
          h: 300,
          file_id: f!.id,
          props: { file_id: f!.id, ...props },
        }),
      );
    const crop = { t: 0, r: 0, b: 0, l: 0.5 };
    const cut = await place(0, { crop });
    const across = { t: 0, r: 0.25, b: 0, l: 0.25 };
    const turned = await place(400, { crop: across, flip_x: true });
    const faint = await place(800, { crop, opacity: 0.25 });
    const pixels = async (ids: string[]) => {
      const id = await exportRow('png', { kind: 'selection', ids });
      expect(await runCanvasExport({ sql: temp.sql, storage }, id)).toBe('ready');
      return sharp(objects.get(`exports/canvas/${id}.png`))
        .removeAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
    };
    const at = (p: Awaited<ReturnType<typeof pixels>>, x: number, y: number) => {
      const i = (y * p.info.width + x) * 3;
      return { r: p.data[i]!, g: p.data[i + 1]!, b: p.data[i + 2]! };
    };
    // The page has a margin of 24; no red is left anywhere in the cut picture.
    const one = await pixels([cut]);
    for (let x = 30; x < 220; x += 10) {
      const c = at(one, x, 150);
      expect(c.b).toBeGreaterThan(150);
      expect(c.r).toBeLessThan(80);
    }
    // Red then blue in the file; blue then red once turned over.
    const two = await pixels([turned]);
    expect(at(two, 50, 150).b).toBeGreaterThan(150);
    expect(at(two, 200, 150).r).toBeGreaterThan(150);
    const three = at(await pixels([faint]), 120, 150);
    expect(three.r).toBeGreaterThan(150);
    expect(three.b).toBeGreaterThan(three.r);
    // The PDF holds one picture, the page itself: the uncut file is never inside it.
    const pdfId = await exportRow('pdf', { kind: 'selection', ids: [cut] });
    expect(await runCanvasExport({ sql: temp.sql, storage }, pdfId)).toBe('ready');
    const pdf = await PDFDocument.load(objects.get(`exports/canvas/${pdfId}.pdf`)!);
    const sizes = pdf.context
      .enumerateIndirectObjects()
      .flatMap(([, o]) => ('dict' in o ? [(o as { dict: PDFDict }).dict] : []))
      .filter((d) => d.get(PDFName.of('Subtype')) === PDFName.of('Image'))
      .map((d) => [String(d.get(PDFName.of('Width'))), String(d.get(PDFName.of('Height')))]);
    expect(new Set(sizes.map((x) => x.join('x')))).toEqual(new Set(['248x348']));
    await temp.sql`DELETE FROM canvas_elements WHERE id IN ${temp.sql([cut, turned, faint])}`;
  });
});

describe('words in a PDF (fault 23)', () => {
  it('stand where the picture draws them, with and without a footer band under it', () => {
    const rect = { y: 100, h: 200 };
    // The top of the picture is `oy + h * k`, whatever is under it.
    expect(pdfTextY(100, rect, 2, 0)).toBe(400);
    expect(pdfTextY(100, rect, 2, 36)).toBe(436);
    expect(pdfTextY(300, rect, 2, 36)).toBe(36);
  });
});

describe('footer and item list (MB-09)', () => {
  it('a footer adds a band under the content and the item list adds a last page; off by default', async () => {
    const frame = await insert(
      el({
        type: 'frame',
        x: 4000,
        y: 0,
        w: 800,
        h: 600,
        props: { name: 'Footer', clip: true, fill: 'white' },
      }),
    );
    const make = async (footer: boolean, itemList: boolean) => {
      const [r] = await temp.sql<{ id: string }[]>`
        INSERT INTO canvas_exports (document_id, requested_by, format, scope, scale, doc_version, footer, item_list)
        VALUES (${doc}, ${owner}, 'pdf', ${JSON.stringify({ kind: 'frames', ids: [frame] })}::jsonb, 1, 1, ${footer}, ${itemList})
        RETURNING id`;
      expect(await runCanvasExport({ sql: temp.sql, storage }, r!.id)).toBe('ready');
      const [f] = await temp.sql<{ key: string }[]>`
        SELECT f.storage_key AS key FROM canvas_exports e JOIN files f ON f.id = e.file_id WHERE e.id = ${r!.id}`;
      return PDFDocument.load(objects.get(f!.key)!);
    };
    const plain = await make(false, false);
    expect(plain.getPageCount()).toBe(1);
    expect(Math.round(plain.getPage(0).getSize().height)).toBe(600);
    const footed = await make(true, false);
    expect(Math.round(footed.getPage(0).getSize().height)).toBe(628);
    const listed = await make(true, true);
    expect(listed.getPageCount()).toBe(2);
  });

  it('a PNG gets the footer band and a 9:16 shape without cropping the frame', async () => {
    const frame = await insert(
      el({
        type: 'frame',
        x: 6000,
        y: 0,
        w: 800,
        h: 600,
        props: { name: 'Shape', clip: true, fill: 'white' },
      }),
    );
    const make = async (footer: boolean, size: string | null) => {
      const [r] = await temp.sql<{ id: string }[]>`
        INSERT INTO canvas_exports (document_id, requested_by, format, scope, scale, doc_version, footer, size)
        VALUES (${doc}, ${owner}, 'png', ${JSON.stringify({ kind: 'frames', ids: [frame] })}::jsonb, 1, 1, ${footer}, ${size})
        RETURNING id`;
      expect(await runCanvasExport({ sql: temp.sql, storage }, r!.id)).toBe('ready');
      const [f] = await temp.sql<{ key: string }[]>`
        SELECT f.storage_key AS key FROM canvas_exports e JOIN files f ON f.id = e.file_id WHERE e.id = ${r!.id}`;
      const m = await sharp(objects.get(f!.key)).metadata();
      return [m.width, m.height];
    };
    expect(await make(false, null)).toEqual([800, 600]);
    expect(await make(true, null)).toEqual([800, 628]);
    const [w, h] = await make(false, '9_16');
    expect(w! / h!).toBeCloseTo(9 / 16, 1);
    expect(h!).toBe(2400);
  });
});

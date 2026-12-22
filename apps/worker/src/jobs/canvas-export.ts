import type { CanvasElement } from '@tatva/contracts';
import { scene } from '@tatva/core';
import type { Storage } from '@tatva/storage';
import fontkit from '@pdf-lib/fontkit';
import { PDFDocument, rgb } from 'pdf-lib';
import type { Sql } from 'postgres';
import sharp from 'sharp';
import { canvasSvg, exportPages, missingPageSvg, textRuns } from '../exports/canvas-render';
import { loadFonts } from './board-export';
import {
  FOOTER_BAND,
  footerSvg,
  footerWords,
  pdfSizePoints,
  sizeBox,
  type ExportSize,
  itemLines,
  type ListedProduct,
} from '../exports/canvas-footer';

/**
 * G-15 canvas export (09_CANVAS section 12) on the `canvas-export` queue (concurrency 1). Claims the
 * row (`queued` to `preparing`), loads the live elements, reads each picture's tagged display copy
 * (never an AI master), draws every page as SVG, rasterises it with sharp and writes PNG, JPG or a
 * PDF (one page per frame, or one page for the board or the selection). PNG and JPG of several frames
 * stack the frames top to bottom. Checks for `cancelled` between pages. Stores a private
 * `canvas_export` file and, when asked and the canvas is in a project, adds it to the project's
 * assets (kind `file`, source `canvas`). Failures name a closed reason, never the canvas's content.
 */
export interface CanvasExportDeps {
  sql: Sql;
  storage: Storage;
  log?: { warn: (o: object, m: string) => void };
}
type Outcome = 'ready' | 'failed' | 'skipped';
type Crop = ReturnType<typeof scene.cropOf>;

const MAX_IMAGE_BYTES = 25 * 1024 * 1024;
const GAP = 24;

interface Row {
  id: string;
  document_id: string;
  requested_by: string;
  format: 'png' | 'jpg' | 'pdf';
  scope:
    | { kind: 'board' }
    | { kind: 'frames' | 'selection'; ids: string[]; save_to_project?: boolean }
    | { kind: 'board'; save_to_project?: boolean };
  scale: 1 | 2;
  /** 0100 (W2.01): A4 or A3, portrait or landscape; null: each page at its frame's size. */
  paper: 'A4-portrait' | 'A4-landscape' | 'A3-portrait' | 'A3-landscape' | null;
  /** 0250 (MB-09): the footer band and the item list page of a PDF. */
  footer: boolean;
  item_list: boolean;
  /** 0252 (MB-09): 4:3, A4 portrait or 9:16; null: the content's own size. */
  size: ExportSize | null;
}

/** Paper in PDF points (ISO 216): A4 595.28 x 841.89, A3 841.89 x 1190.55. */
const PAPER: Record<string, [number, number]> = {
  A4: [595.28, 841.89],
  A3: [841.89, 1190.55],
};
export function paperSize(paper: NonNullable<Row['paper']>): [number, number] {
  const [size, orient] = paper.split('-') as ['A4' | 'A3', 'portrait' | 'landscape'];
  const [w, h] = PAPER[size]!;
  return orient === 'landscape' ? [h, w] : [w, h];
}

type PdfPage = ReturnType<PDFDocument['addPage']>;
type PdfFont = Awaited<ReturnType<PDFDocument['embedFont']>>;

/** The footer band: title and date left, the Tatva AI label in the middle when needed, "Made on Tatva" right. */
function drawFooter(
  page: PdfPage,
  font: PdfFont,
  width: number,
  words: ReturnType<typeof footerWords>,
): void {
  const size = 8;
  const y = 10;
  const color = rgb(0.3, 0.29, 0.26);
  page.drawText(words.left, { x: 14, y, size, font, color });
  if (words.middle)
    page.drawText(words.middle, {
      x: (width - font.widthOfTextAtSize(words.middle, size)) / 2,
      y,
      size,
      font,
      color,
    });
  page.drawText(words.right, {
    x: width - 14 - font.widthOfTextAtSize(words.right, size),
    y,
    size,
    font,
    color,
  });
}

/** The product elements of a moodboard, resolved against the catalogue; no price is read. */
async function listProducts(sql: Sql, documentId: string): Promise<ListedProduct[]> {
  const rows = await sql<
    {
      name: string | null;
      pname: string | null;
      maker: string | null;
      materials: string[] | null;
      colours: string[] | null;
      status: string | null;
      prov: ListedProduct['provenance'];
      pid: string | null;
    }[]
  >`
    SELECT e.props->>'name' AS name, p.name AS pname,
           (SELECT m.name FROM catalogue_makers m WHERE m.id = p.maker_id) AS maker,
           p.materials, p.colours, p.status, p.id AS pid,
           (SELECT v.size_provenance FROM catalogue_variants v
             WHERE v.product_id = p.id AND v.status = 'active'
               AND (e.props->>'variant_id' IS NULL OR v.id::text = e.props->>'variant_id')
             ORDER BY v.code LIMIT 1) AS prov
      FROM canvas_elements e
      LEFT JOIN catalogue_products p
             ON (e.props->>'product_id') ~ '^[0-9a-f-]{36}$' AND p.id = (e.props->>'product_id')::uuid
     WHERE e.document_id = ${documentId} AND e.type = 'product' AND e.deleted_at IS NULL AND NOT e.hidden
     ORDER BY e.y, e.x, e.id`;
  return rows.map((r) => ({
    name: (r.pname ?? r.name ?? 'Product').slice(0, 80),
    maker: r.maker,
    materials: r.materials ?? [],
    colours: r.colours ?? [],
    retired: !r.pid || r.status === 'retired',
    provenance: r.prov ?? null,
  }));
}

export class CanvasExportError extends Error {
  constructor(readonly code: 'too_large' | 'file_too_large' | 'render' | 'empty') {
    super(code);
    this.name = 'CanvasExportError';
  }
}

async function stage(sql: Sql, id: string, s: string, progress: number): Promise<boolean> {
  const [r] = await sql<{ id: string }[]>`
    UPDATE canvas_exports SET stage = ${s}, progress = ${Math.max(0, Math.min(100, Math.round(progress)))},
           status = CASE WHEN status = 'preparing' AND ${s} <> 'preparing' THEN 'rendering' ELSE status END
     WHERE id = ${id} AND status IN ('preparing', 'rendering') RETURNING id`;
  return !!r;
}

/**
 * Pictures as data URIs at the size they are drawn (display copy; AI pictures keep their mark).
 * SMC-04: a cropped picture is cut first, so only the window's pixels are scaled, drawn and kept;
 * the same file with two crops is two pictures.
 */
async function loadImages(
  deps: CanvasExportDeps,
  els: readonly CanvasElement[],
  scale: number,
): Promise<Map<string, string | null>> {
  const want = new Map<string, Map<string, { crop: Crop; long: number }>>();
  for (const e of els) {
    const fid = typeof e.props.file_id === 'string' ? e.props.file_id : null;
    if (!fid) continue;
    const crop = scene.cropOf(e.props);
    const key = scene.pictureKey(fid, crop);
    const cuts = want.get(fid) ?? new Map<string, { crop: Crop; long: number }>();
    const long = Math.max(cuts.get(key)?.long ?? 0, Math.max(e.w, e.h) * scale);
    want.set(fid, cuts.set(key, { crop, long }));
  }
  const out = new Map<string, string | null>();
  if (!want.size) return out;
  const rows = await deps.sql<
    {
      id: string;
      variants: Record<string, string> | null;
      storage_key: string;
      purpose: string;
      deleted: boolean;
    }[]
  >`
    SELECT id, variants, storage_key, purpose::text AS purpose, deleted_at IS NOT NULL AS deleted FROM files
     WHERE id IN ${deps.sql([...want.keys()])}`;
  for (const f of rows) {
    const cuts = want.get(f.id)!;
    // The display rung of an AI picture is the tagged copy (J-30); an untagged master is never read.
    const key = f.variants?.display ?? (f.purpose === 'ai_master' ? null : f.storage_key);
    if (f.deleted || !key || f.purpose === 'ai_master') continue;
    const bytes = await deps.storage.read(key, MAX_IMAGE_BYTES).catch(() => null);
    if (!bytes) continue;
    for (const [name, { crop, long: wide }] of cuts) {
      try {
        const long = Math.max(16, Math.min(4000, Math.round(wide)));
        let pic = sharp(bytes, { failOn: 'none' }).rotate();
        if (crop) {
          const { data, info } = await pic.toBuffer({ resolveWithObject: true });
          pic = sharp(data).extract(scene.cropPixels({ w: info.width, h: info.height }, crop));
        }
        pic = pic.resize({ width: long, height: long, fit: 'inside', withoutEnlargement: true });
        // MB-03: a cut out picture keeps what is behind it in view.
        const clear = (await sharp(bytes).metadata()).hasAlpha;
        const small = await (clear ? pic.png() : pic.jpeg({ quality: 82 })).toBuffer();
        out.set(name, `data:image/${clear ? 'png' : 'jpeg'};base64,${small.toString('base64')}`);
      } catch {
        out.set(name, null);
      }
    }
  }
  for (const cuts of want.values()) for (const k of cuts.keys()) if (!out.has(k)) out.set(k, null);
  return out;
}

/**
 * Hidden layers are left out (`AND NOT hidden`); what sat inside a hidden group or frame is left out
 * too. A live row whose parent is not in the list can only be under a hidden one (a delete removes
 * the whole subtree), so those rows are dropped until none remain.
 */
export function shownOnly(els: CanvasElement[]): CanvasElement[] {
  let out = els;
  for (;;) {
    const ids = new Set(out.map((e) => e.id));
    const next = out.filter((e) => !e.parent_id || ids.has(e.parent_id));
    if (next.length === out.length) return out;
    out = next;
  }
}

export async function runCanvasExport(
  deps: CanvasExportDeps,
  exportId: string,
  maxPixels = 40_000_000,
): Promise<Outcome> {
  const { sql, storage } = deps;
  const [row] = await sql<Row[]>`
    UPDATE canvas_exports SET status = 'preparing', stage = 'preparing', progress = 0
     WHERE id = ${exportId} AND status = 'queued'
     RETURNING id, document_id, requested_by, format, scope, scale, paper, footer, item_list, size`;
  if (!row) return 'skipped';
  try {
    const els = shownOnly(
      (
        await sql<(Omit<CanvasElement, 'z'> & { z: string })[]>`
          SELECT id, type, parent_id, z, x, y, w, h, rotation, props, locked, version, file_id FROM canvas_elements
           WHERE document_id = ${row.document_id} AND deleted_at IS NULL AND NOT hidden`
      ).map((e) => ({ ...e, z: Number(e.z), rotation: Number(e.rotation) })),
    );
    if (!els.length) throw new CanvasExportError('empty');
    const scope =
      row.scope.kind === 'board'
        ? { kind: 'board' as const }
        : { kind: row.scope.kind, ids: row.scope.ids };
    const pages = exportPages(els, scope);
    for (const p of pages)
      if (p.rect.w * p.rect.h * row.scale * row.scale > maxPixels)
        throw new CanvasExportError('too_large');
    if (!(await stage(sql, row.id, 'pictures', 10))) return 'skipped';
    const images = await loadImages(deps, els, row.scale);
    const rasters: { png: Buffer; w: number; h: number }[] = [];
    for (const [i, p] of pages.entries()) {
      if (!(await stage(sql, row.id, 'drawing', 20 + (60 * i) / pages.length))) return 'skipped';
      // W2.01: a PDF writes the words as text, so its picture layer leaves them out.
      const svg = p.missing
        ? missingPageSvg(p.rect, row.scale)
        : canvasSvg(els, p.rect, {
            scale: row.scale,
            images,
            ...(p.only ? { only: p.only } : {}),
            noText: row.format === 'pdf',
          });
      const png = await sharp(Buffer.from(svg), { limitInputPixels: maxPixels + 1, density: 72 })
        .png()
        .toBuffer();
      rasters.push({
        png,
        w: Math.round(p.rect.w * row.scale),
        h: Math.round(p.rect.h * row.scale),
      });
    }
    if (!(await stage(sql, row.id, 'writing', 85))) return 'skipped';
    let bytes: Buffer;
    let mime: string;
    const hasAi = els.some((e) => e.props && typeof e.props === 'object' && 'generated' in e.props);
    const [doc] = row.footer
      ? await sql<
          { title: string }[]
        >`SELECT title FROM canvas_documents WHERE id = ${row.document_id}`
      : [];
    if (row.format === 'pdf') {
      const pdf = await PDFDocument.create();
      pdf.setTitle('Canvas export');
      pdf.setProducer('Tatva');
      pdf.registerFontkit(fontkit);
      const font = await pdf.embedFont(loadFonts().plex, { subset: true });
      const band = row.footer ? FOOTER_BAND : 0;
      for (const [i, r] of rasters.entries()) {
        const img = await pdf.embedPng(r.png);
        const rect = pages[i]!.rect;
        // One page point per canvas unit, or the content fitted (centred) to the chosen paper. A footer
        // band sits under the content, never over it.
        const [pw, ph] = row.paper
          ? paperSize(row.paper)
          : row.size
            ? pdfSizePoints(row.size)
            : [rect.w, rect.h + band];
        const k = Math.min(pw / rect.w, (ph - band) / rect.h);
        const ox = (pw - rect.w * k) / 2;
        const oy = band + (ph - band - rect.h * k) / 2;
        const page = pdf.addPage([pw, ph]);
        if (row.footer)
          drawFooter(
            page,
            font,
            pw,
            footerWords({ title: doc?.title ?? '', date: new Date(), hasAi }),
          );
        page.drawImage(img, { x: ox, y: oy, width: rect.w * k, height: rect.h * k });
        // W2.01 (AC-09): the words as selectable text, where the picture would have drawn them.
        if (!pages[i]!.missing)
          for (const t of textRuns(els, rect, pages[i]!.only)) {
            const size = t.size * k;
            const width = font.widthOfTextAtSize(t.text, size);
            const x =
              ox +
              (t.x - rect.x) * k -
              (t.align === 'end' ? width : t.align === 'middle' ? width / 2 : 0);
            const y = ph - (oy + (t.y - rect.y) * k);
            page.drawText(t.text, {
              x,
              y,
              size,
              font,
              color: rgb(0.13, 0.12, 0.1),
              ...(t.opacity === undefined ? {} : { opacity: t.opacity }),
            });
          }
      }
      if (row.item_list) {
        const items = await listProducts(sql, row.document_id);
        const [pw, ph] = row.paper
          ? paperSize(row.paper)
          : row.size
            ? pdfSizePoints(row.size)
            : [595.28, 841.89];
        let page = pdf.addPage([pw, ph]);
        let y = ph - 56;
        page.drawText('What is on this moodboard', {
          x: 40,
          y,
          size: 16,
          font,
          color: rgb(0.12, 0.11, 0.1),
        });
        y -= 28;
        const lines = itemLines(items);
        if (!lines.length) {
          page.drawText('No products on this moodboard.', {
            x: 40,
            y,
            size: 11,
            font,
            color: rgb(0.12, 0.11, 0.1),
          });
        }
        for (const line of lines) {
          if (y < 56) {
            page = pdf.addPage([pw, ph]);
            y = ph - 56;
          }
          page.drawText(line.slice(0, 110), {
            x: 40,
            y,
            size: 10,
            font,
            color: rgb(0.12, 0.11, 0.1),
          });
          y -= 18;
        }
        if (row.footer)
          drawFooter(
            page,
            font,
            pw,
            footerWords({ title: doc?.title ?? '', date: new Date(), hasAi }),
          );
      }
      bytes = Buffer.from(await pdf.save());
      mime = 'application/pdf';
    } else {
      let one = rasters[0]!.png;
      if (rasters.length > 1) {
        const W = Math.max(...rasters.map((r) => r.w));
        const H = rasters.reduce((n, r) => n + r.h, 0) + GAP * (rasters.length - 1);
        if (W * H > maxPixels) throw new CanvasExportError('too_large');
        let top = 0;
        const layers = rasters.map((r) => {
          const l = { input: r.png, top, left: 0 };
          top += r.h + GAP;
          return l;
        });
        one = await sharp({
          create: { width: W, height: H, channels: 3, background: { r: 255, g: 255, b: 255 } },
        })
          .composite(layers)
          .png()
          .toBuffer();
      }
      if (row.size || row.footer) {
        const meta = await sharp(one).metadata();
        const cw = meta.width ?? rasters[0]!.w;
        const ch = meta.height ?? rasters[0]!.h;
        const box = row.size ? sizeBox(row.size, cw, ch) : { w: cw, h: ch };
        if (box.w * box.h > maxPixels) throw new CanvasExportError('too_large');
        const white = { r: 255, g: 255, b: 255, alpha: 1 };
        let framed = sharp(one).flatten({ background: white });
        if (box.w !== cw || box.h !== ch)
          framed = sharp(
            await framed
              .extend({
                top: Math.floor((box.h - ch) / 2),
                bottom: Math.ceil((box.h - ch) / 2),
                left: Math.floor((box.w - cw) / 2),
                right: Math.ceil((box.w - cw) / 2),
                background: white,
              })
              .png()
              .toBuffer(),
          );
        if (row.footer) {
          const strip = FOOTER_BAND * row.scale;
          const svg = footerSvg(
            box.w,
            row.scale,
            footerWords({ title: doc?.title ?? '', date: new Date(), hasAi }),
          );
          one = await sharp(
            await framed.extend({ bottom: strip, background: white }).png().toBuffer(),
          )
            .composite([{ input: Buffer.from(svg), top: box.h, left: 0 }])
            .png()
            .toBuffer();
        } else one = await framed.png().toBuffer();
      }
      bytes =
        row.format === 'jpg'
          ? await sharp(one)
              .flatten({ background: { r: 255, g: 255, b: 255 } })
              .jpeg({ quality: 88, mozjpeg: true })
              .toBuffer()
          : one;
      mime = row.format === 'jpg' ? 'image/jpeg' : 'image/png';
    }
    if (bytes.byteLength > MAX_IMAGE_BYTES * 4) throw new CanvasExportError('file_too_large');
    const key = `exports/canvas/${row.id}.${row.format}`;
    await storage.write(key, bytes, mime);
    const [file] = await sql<{ id: string }[]>`
      INSERT INTO files (owner_user_id, purpose, storage_key, mime, size_bytes, scan_status, exif_stripped, moderation_status)
      VALUES (${row.requested_by}, 'canvas_export', ${key}, ${mime}, ${bytes.byteLength}, 'clean', true, 'approved')
      RETURNING id`;
    const [ok] = await sql<{ id: string }[]>`
      UPDATE canvas_exports SET status = 'ready', stage = NULL, progress = 100, file_id = ${file!.id},
             page_count = ${row.format === 'pdf' ? rasters.length : 1}, output_level = 1,
             finished_at = now()
       WHERE id = ${row.id} AND status IN ('preparing', 'rendering') RETURNING id`;
    if (!ok) {
      // Cancelled while writing: nothing is kept.
      await storage.remove(key);
      await sql`UPDATE files SET deleted_at = now() WHERE id = ${file!.id}`;
      return 'skipped';
    }
    if ('save_to_project' in row.scope && row.scope.save_to_project) {
      await sql`
        INSERT INTO project_assets (project_id, kind, file_id, title, source_kind, provenance, added_by)
        SELECT d.project_id, 'file', ${file!.id}, left('Export of ' || d.title, 120), 'canvas',
               ${JSON.stringify({ kind: 'canvas_export', export_id: row.id, document_id: row.document_id, format: row.format })}::jsonb, ${row.requested_by}
          FROM canvas_documents d WHERE d.id = ${row.document_id} AND d.project_id IS NOT NULL`;
    }
    return 'ready';
  } catch (err) {
    const code = err instanceof CanvasExportError ? err.code : 'render';
    deps.log?.warn(
      { exportId, err: err instanceof Error ? err.name : 'Error', code },
      'canvas export failed',
    );
    await markFailed(sql, row.id, code);
    return 'failed';
  }
}

/** The queue's `failed` handler and the job's own catch both end here: the row says why, closed words. */
export async function markFailed(sql: Sql, exportId: string, code: string): Promise<void> {
  await sql`
    UPDATE canvas_exports SET status = 'failed', stage = NULL, error_code = ${code.slice(0, 64)}, finished_at = now()
     WHERE id = ${exportId} AND status IN ('queued', 'preparing', 'rendering')`;
}

/**
 * The sweep (on `maintenance`): export files older than `sweep_after_minutes` are removed unless the
 * member saved them to a project (a live project asset keeps the file); rows older than a day go.
 */
export async function runCanvasExportSweep(
  deps: { sql: Sql; storage: Storage },
  sweepAfterMinutes: number,
): Promise<{ removed: number }> {
  const old = await deps.sql<{ id: string; file_id: string; storage_key: string }[]>`
    SELECT e.id, e.file_id, f.storage_key FROM canvas_exports e JOIN files f ON f.id = e.file_id AND f.deleted_at IS NULL
     WHERE e.finished_at < now() - make_interval(mins => ${sweepAfterMinutes})
       AND NOT EXISTS (SELECT 1 FROM project_assets a WHERE a.file_id = e.file_id AND a.deleted_at IS NULL)`;
  for (const e of old) {
    await deps.storage.remove(e.storage_key);
    await deps.sql`UPDATE files SET deleted_at = coalesce(deleted_at, now()) WHERE id = ${e.file_id}`;
  }
  await deps.sql`
    DELETE FROM canvas_exports WHERE finished_at < now() - interval '1 day'
       AND (file_id IS NULL OR NOT EXISTS (SELECT 1 FROM project_assets a WHERE a.file_id = canvas_exports.file_id AND a.deleted_at IS NULL))`;
  return { removed: old.length };
}

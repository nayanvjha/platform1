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
  itemRows,
  LONG_EDGE,
  pdfSizePoints,
  sizedPage,
  type ExportSize,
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
  /** `outside` (MB-09): notes and empty template places are left out, and lapsed pictures too. */
  scope: ({ kind: 'board' } | { kind: 'frames' | 'selection'; ids: string[] }) & {
    save_to_project?: boolean;
    outside?: boolean;
  };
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
/**
 * A canvas height as a PDF height, which counts up from the foot of the page. Measured from where
 * the picture stands (`oy`), since a footer band lifts it: words stay on the thing they name.
 */
export function pdfTextY(y: number, rect: { y: number; h: number }, k: number, oy: number): number {
  return oy + (rect.y + rect.h - y) * k;
}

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

const INK = rgb(0.12, 0.11, 0.1);
const SOFT = rgb(0.3, 0.29, 0.26);
const hexRgb = (hex: string) =>
  rgb(
    parseInt(hex.slice(1, 3), 16) / 255,
    parseInt(hex.slice(3, 5), 16) / 255,
    parseInt(hex.slice(5, 7), 16) / 255,
  );

/** Words cut to lines no wider than `width`; a single word longer than that is cut with dots. */
function fitLines(font: PdfFont, text: string, size: number, width: number): string[] {
  const out: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (font.widthOfTextAtSize(next, size) <= width) {
      line = next;
      continue;
    }
    if (line) out.push(line);
    line = word;
    while (line.length > 1 && font.widthOfTextAtSize(line, size) > width)
      line = `${line.replace(/\.*$/, '').slice(0, -1)}...`;
  }
  if (line) out.push(line);
  return out;
}

/** "What is on this moodboard": the products, then the colours and finishes. Never a price. */
function drawItemPages(
  pdf: PDFDocument,
  font: PdfFont,
  [pw, ph]: [number, number],
  o: {
    rows: ReturnType<typeof itemRows>;
    colours: { hex: string; name: string }[];
    footer: ReturnType<typeof footerWords> | null;
  },
): void {
  const left = 40;
  const width = pw - left * 2;
  let page: PdfPage;
  let y = 0;
  const open = () => {
    page = pdf.addPage([pw, ph]);
    if (o.footer) drawFooter(page, font, pw, o.footer);
    y = ph - 56;
  };
  const room = (need: number) => {
    if (y - need < 48) open();
  };
  const write = (text: string, size: number, color = INK, x = left) => {
    for (const line of fitLines(font, text, size, width - (x - left))) {
      room(size);
      page.drawText(line, { x, y, size, font, color });
      y -= size * 1.45;
    }
  };
  open();
  write('What is on this moodboard', 16);
  y -= 8;
  if (!o.rows.length) write('No products on this moodboard.', 11, SOFT);
  for (const r of o.rows) {
    room(64);
    page!.drawLine({
      start: { x: left, y: y + 14 },
      end: { x: pw - left, y: y + 14 },
      thickness: 0.5,
      color: rgb(0.82, 0.8, 0.76),
    });
    y -= 4;
    write(r.name, 11);
    if (r.detail) write(r.detail, 9.5, SOFT);
    if (r.chip) {
      const w = Math.min(width, font.widthOfTextAtSize(r.chip, 8.5) + 12);
      page!.drawRectangle({
        x: left,
        y: y - 4,
        width: w,
        height: 14,
        borderWidth: 0.6,
        borderColor: SOFT,
      });
      page!.drawText(r.chip, { x: left + 6, y, size: 8.5, font, color: INK });
      y -= 16;
    }
    y -= 12;
  }
  if (!o.colours.length) return;
  room(80);
  y -= 8;
  write('Colours and finishes', 13);
  y -= 4;
  for (const c of o.colours) {
    room(24);
    page!.drawRectangle({
      x: left,
      y: y - 4,
      width: 16,
      height: 16,
      color: hexRgb(c.hex),
      borderWidth: 0.4,
      borderColor: SOFT,
    });
    write(c.name === c.hex ? c.hex : `${c.name}, ${c.hex}`, 10, INK, left + 26);
    y -= 8;
  }
}

/** The product elements that are drawn, resolved against the catalogue; no price is read. */
async function listProducts(sql: Sql, shown: readonly CanvasElement[]): Promise<ListedProduct[]> {
  const ids = shown.filter((e) => e.type === 'product').map((e) => e.id);
  if (!ids.length) return [];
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
             ORDER BY (v.id::text = e.props->>'variant_id') DESC NULLS LAST, v.code LIMIT 1) AS prov
      FROM canvas_elements e
      LEFT JOIN catalogue_products p
             ON (e.props->>'product_id') ~ '^[0-9a-f-]{36}$' AND p.id = (e.props->>'product_id')::uuid
     WHERE e.id IN ${sql(ids)}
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

/** The colours and finishes on the moodboard, each once, in reading order. */
function listColours(shown: readonly CanvasElement[]): { hex: string; name: string }[] {
  const out = new Map<string, { hex: string; name: string }>();
  for (const e of [...shown].sort((a, b) => a.y - b.y || a.x - b.x)) {
    const { hex, name } = e.props;
    if (e.type !== 'swatch' || typeof hex !== 'string' || !/^#[0-9a-f]{6}$/i.test(hex)) continue;
    const label = typeof name === 'string' && name ? name.slice(0, 60) : hex;
    out.set(`${hex.toLowerCase()} ${label}`, { hex: hex.toLowerCase(), name: label });
  }
  return [...out.values()].slice(0, 24);
}

/**
 * MB-09 section 11: a picture whose display permission has ended (a maker's, or an idea's licence) is
 * drawn as the neutral tile. The same two checks as the canvas file route.
 */
async function withoutLapsed(sql: Sql, els: CanvasElement[]): Promise<CanvasElement[]> {
  const ids = els.filter((e) => typeof e.props.file_id === 'string').map((e) => e.id);
  if (!ids.length) return els;
  const lapsed = await sql<{ id: string }[]>`
    SELECT e.id FROM canvas_elements e
     WHERE e.id IN ${sql(ids)}
       AND ((e.props->>'product_id' IS NOT NULL AND NOT EXISTS (
              SELECT 1 FROM catalogue_product_images pi
                JOIN catalogue_source_permissions sp ON sp.id = pi.permission_id
               WHERE pi.product_id::text = e.props->>'product_id' AND pi.file_id = e.file_id
                 AND sp.allow_display AND sp.revoked_at IS NULL
                 AND (sp.expires_on IS NULL OR sp.expires_on >= current_date)))
         OR (e.props->'source'->>'kind' = 'collection_item' AND NOT EXISTS (
              SELECT 1 FROM collection_items ci
                JOIN collections c ON c.id = ci.collection_id AND c.status = 'live'
                LEFT JOIN library_assets la ON la.id = ci.library_asset_id
                LEFT JOIN content_licences l ON l.id = la.licence_id
                LEFT JOIN studio_designs d ON d.id = ci.studio_design_id
                LEFT JOIN library_assets lad ON lad.studio_design_id = d.id
                LEFT JOIN content_licences ld ON ld.id = lad.licence_id
               WHERE ci.id::text = e.props->'source'->>'id'
                 AND coalesce(la.status::text = 'published', d.status::text = 'published', false)
                 AND coalesce(l.allowed_display, ld.allowed_display, d.source_kind::text <> 'licensed'))))`;
  const gone = new Set(lapsed.map((r) => r.id));
  // A file id no picture is loaded for: the renderer's own "Image no longer available" tile.
  return els.map((e) =>
    gone.has(e.id) ? { ...e, file_id: null, props: { ...e.props, file_id: GONE_FILE } } : e,
  );
}
const GONE_FILE = '00000000-0000-0000-0000-000000000000';

/** A picture Tatva AI made says so even when the element lost the mark (its file is the record). */
async function withAiMarks(sql: Sql, els: CanvasElement[]): Promise<CanvasElement[]> {
  const files = [...new Set(els.map((e) => e.file_id).filter((f): f is string => !!f))];
  if (!files.length) return els;
  const made = new Set(
    (
      await sql<{ id: string }[]>`
        SELECT id FROM files WHERE id IN ${sql(files)} AND purpose::text IN ('ai_output', 'ai_master')`
    ).map((r) => r.id),
  );
  return els.map((e) =>
    e.file_id && made.has(e.file_id) ? { ...e, props: { ...e.props, made_with_ai: true } } : e,
  );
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
    const outside = row.scope.outside === true;
    let els = shownOnly(
      (
        await sql<(Omit<CanvasElement, 'z'> & { z: string })[]>`
          SELECT id, type, parent_id, z, x, y, w, h, rotation, props, locked, version, file_id FROM canvas_elements
           WHERE document_id = ${row.document_id} AND deleted_at IS NULL AND NOT hidden`
      ).map((e) => ({ ...e, z: Number(e.z), rotation: Number(e.rotation) })),
    );
    if (outside) els = await withoutLapsed(sql, scene.outside(els));
    els = await withAiMarks(sql, els);
    if (!els.length) throw new CanvasExportError('empty');
    const scope =
      row.scope.kind === 'board'
        ? { kind: 'board' as const }
        : { kind: row.scope.kind, ids: row.scope.ids };
    const pages = exportPages(els, scope);
    const stacked = {
      w: Math.max(...pages.map((p) => p.rect.w)),
      h: pages.reduce((n, p) => n + p.rect.h, 0) + GAP * (pages.length - 1),
    };
    // A chosen shape has a fixed size in pixels, so the content is drawn once at the size it needs.
    const sized =
      row.size && row.format !== 'pdf'
        ? sizedPage(row.size, stacked.w, stacked.h, { footer: row.footer, scale: row.scale })
        : null;
    const pdfScale = (p: (typeof pages)[number]) =>
      row.size ? Math.min(4, (LONG_EDGE * row.scale) / Math.max(p.rect.w, p.rect.h)) : row.scale;
    const drawAt = (p: (typeof pages)[number]): number => (sized ? sized.k : pdfScale(p));
    for (const p of pages)
      if (p.rect.w * p.rect.h * drawAt(p) ** 2 > maxPixels)
        throw new CanvasExportError('too_large');
    if (!(await stage(sql, row.id, 'pictures', 10))) return 'skipped';
    const images = await loadImages(deps, els, Math.max(...pages.map(drawAt)));
    const rasters: { png: Buffer; w: number; h: number }[] = [];
    for (const [i, p] of pages.entries()) {
      if (!(await stage(sql, row.id, 'drawing', 20 + (60 * i) / pages.length))) return 'skipped';
      // W2.01: a PDF writes the words as text, so its picture layer leaves them out.
      const at = drawAt(p);
      const svg = p.missing
        ? missingPageSvg(p.rect, at)
        : canvasSvg(els, p.rect, {
            scale: at,
            images,
            ...(p.only ? { only: p.only } : {}),
            noText: row.format === 'pdf',
          });
      const png = await sharp(Buffer.from(svg), { limitInputPixels: maxPixels + 1, density: 72 })
        .png()
        .toBuffer();
      rasters.push({
        png,
        w: Math.max(1, Math.round(p.rect.w * at)),
        h: Math.max(1, Math.round(p.rect.h * at)),
      });
    }
    if (!(await stage(sql, row.id, 'writing', 85))) return 'skipped';
    let bytes: Buffer;
    let mime: string;
    const hasAi = scene.hasTatvaAiItem(els);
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
            const y = pdfTextY(t.y, rect, k, oy);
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
        const [pw, ph] = row.paper
          ? paperSize(row.paper)
          : row.size
            ? pdfSizePoints(row.size)
            : [595.28, 841.89];
        drawItemPages(pdf, font, [pw, ph], {
          rows: itemRows(await listProducts(sql, els)),
          colours: listColours(els),
          footer: row.footer
            ? footerWords({ title: doc?.title ?? '', date: new Date(), hasAi })
            : null,
        });
      }
      bytes = Buffer.from(await pdf.save());
      mime = 'application/pdf';
    } else {
      let one = rasters[0]!.png;
      if (rasters.length > 1) {
        const W = Math.max(...rasters.map((r) => r.w));
        const gap = Math.round(GAP * (sized ? sized.k : 1));
        const H = rasters.reduce((n, r) => n + r.h, 0) + gap * (rasters.length - 1);
        if (W * H > maxPixels) throw new CanvasExportError('too_large');
        let top = 0;
        const layers = rasters.map((r) => {
          const l = { input: r.png, top, left: 0 };
          top += r.h + gap;
          return l;
        });
        one = await sharp({
          create: { width: W, height: H, channels: 3, background: { r: 255, g: 255, b: 255 } },
        })
          .composite(layers)
          .png()
          .toBuffer();
      }
      if (sized || row.footer) {
        const meta = await sharp(one).metadata();
        const cw = meta.width ?? rasters[0]!.w;
        const ch = meta.height ?? rasters[0]!.h;
        // Without a chosen shape the footer is a strip added under the picture.
        const page = sized ?? {
          w: cw,
          h: ch + FOOTER_BAND * row.scale,
          band: FOOTER_BAND * row.scale,
          left: 0,
          top: 0,
        };
        if (page.w * page.h > maxPixels) throw new CanvasExportError('too_large');
        const words = footerWords({ title: doc?.title ?? '', date: new Date(), hasAi });
        // Rounding can leave the drawing a pixel wider than its place.
        const body =
          cw > page.w || ch > page.h - page.band
            ? await sharp(one)
                .resize(Math.min(cw, page.w), Math.min(ch, page.h - page.band), { fit: 'fill' })
                .toBuffer()
            : one;
        one = await sharp({
          create: {
            width: page.w,
            height: page.h,
            channels: 3,
            background: { r: 255, g: 255, b: 255 },
          },
        })
          .composite([
            { input: body, top: page.top, left: page.left },
            ...(page.band
              ? [
                  {
                    input: Buffer.from(footerSvg(page.w, page.band, words)),
                    top: page.h - page.band,
                    left: 0,
                  },
                ]
              : []),
          ])
          .png()
          .toBuffer();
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

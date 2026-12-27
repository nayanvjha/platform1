import {
  absoluteRect,
  drawOrder,
  sceneFrom,
  unionRect,
  type Rect,
  type Scene,
  type SceneElement,
} from './index';
import { cropOf, flipOf, opacityOf, pictureArea, pictureBox, pictureKey } from './crop';
import { TATVA_AI_LABEL } from './outside';

type CanvasElement = SceneElement & { file_id?: string | null };

/**
 * G-15 (09_CANVAS section 12): a canvas region drawn as SVG, for the canvas-export job (sharp turns it
 * into PNG or JPG; PDF pages embed the PNG) and the shared viewer page. Colours come in as a palette
 * (the worker passes the light theme design values; the web its own). Pure: pictures come in as data URIs,
 * already resized and taken from the tagged display copy (never the untagged AI master). Every
 * picture made with AI keeps its "Made with Tatva AI" mark, every product card its match label and size
 * line (never a price), every imported picture its credit. Comment pins are never drawn. A picture
 * whose file has gone is a neutral tile with "Image no longer available". Rotation is drawn for the
 * element itself; a rotated group's children are drawn unrotated (recorded).
 */
export type ExportRect = Rect;

/** The canvas colour names (as the web editor), plus paper and the AI badge, as colour strings. */
export interface CanvasPalette {
  ink: string;
  muted: string;
  accent: string;
  sage: string;
  clay: string;
  sand: string;
  sky: string;
  rose: string;
  white: string;
  paper: string;
  badgeBg: string;
  badgeFg: string;
}
const NAMED = ['ink', 'muted', 'accent', 'sage', 'clay', 'sand', 'sky', 'rose', 'white'] as const;
let P: CanvasPalette;
const colour = (name: unknown, fallback: (typeof NAMED)[number]): string => {
  if (name === 'none') return 'none';
  // MB-05: a recoloured item holds the palette's own hex.
  if (typeof name === 'string' && /^#[0-9a-f]{6}$/i.test(name)) return name;
  return typeof name === 'string' && (NAMED as readonly string[]).includes(name)
    ? P[name as (typeof NAMED)[number]]
    : P[fallback];
};
const FONT = "'IBM Plex Sans', 'Helvetica Neue', Arial, sans-serif";
const BODY = 16;
const CAPTION = 12;
const MATCH: Record<string, string> = {
  exact: 'Exact product',
  similar: 'Similar product',
  ai_approximation: 'Tatva AI approximation',
  custom_concept: 'Custom concept',
};

export const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Greedy word wrap by an average glyph width (0.55 em, an estimate for IBM Plex Sans). */
export function wrap(text: string, width: number, size: number, maxLines = 40): string[] {
  const perLine = Math.max(1, Math.floor(width / (size * 0.55)));
  const out: string[] = [];
  for (const para of text.split('\n')) {
    let line = '';
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (next.length > perLine && line) {
        out.push(line);
        line = word;
      } else line = next;
      if (out.length >= maxLines) return out;
    }
    out.push(line);
  }
  return out.slice(0, maxLines);
}

const textBlock = (
  lines: string[],
  x: number,
  y: number,
  size: number,
  fill: string,
  anchor = 'start',
) =>
  lines
    .map(
      (l, i) =>
        `<text x="${x}" y="${y + size * (i + 1) * 1.25}" font-family="${FONT}" font-size="${size}" fill="${fill}" text-anchor="${anchor}">${esc(l)}</text>`,
    )
    .join('');

/** W1.01: the level words every Tatva AI picture carries (OUTPUT_LEVEL_LABELS[1] in contracts). */
export const AI_PICTURE_LEVEL_LABEL = 'Level 1: Visual idea only';

/** AI-12: three lines, the last one the label every Tatva AI concept picture carries. */
const BADGE_H = CAPTION * 4.5;
const badge = (x: number, y: number) =>
  `<g><rect x="${x + 8}" y="${y + 8}" width="${CAPTION * 15.8}" height="${BADGE_H}" rx="4" fill="${P.badgeBg}"/>` +
  `<text x="${x + 8 + CAPTION * 0.6}" y="${y + 8 + CAPTION * 1.35}" font-family="${FONT}" font-size="${CAPTION}" fill="${P.badgeFg}">Made with Tatva AI</text>` +
  `<text x="${x + 8 + CAPTION * 0.6}" y="${y + 8 + CAPTION * 2.65}" font-family="${FONT}" font-size="${CAPTION}" fill="${P.badgeFg}">${AI_PICTURE_LEVEL_LABEL}</text>` +
  `<text x="${x + 8 + CAPTION * 0.6}" y="${y + 8 + CAPTION * 3.95}" font-family="${FONT}" font-size="${CAPTION}" fill="${P.badgeFg}">${TATVA_AI_LABEL}</text></g>`;

/**
 * A picture's credit is written just below it. Where a frame would cut that line off (a picture that
 * fills a template's place, or one at the foot of a page), it goes inside the picture's lower edge.
 */
export function creditInside(sc: Scene, id: string): boolean {
  const e = sc.get(id);
  if (!e) return false;
  let foot = e.y + e.h + CAPTION * 1.25 + 4;
  for (let p = e.parent_id ? sc.get(e.parent_id) : undefined; p;) {
    if (p.type === 'frame' && p.props.clip !== false && foot > p.h) return true;
    foot += p.y;
    p = p.parent_id ? sc.get(p.parent_id) : undefined;
  }
  return false;
}

/** The whole credit on its own ground, on as many lines as it needs. */
function creditOnPicture(text: string, { x, y, w, h }: Rect): string {
  const lines = wrap(text, w - 12, CAPTION);
  const tall = lines.length * CAPTION * 1.25 + 6;
  const wide = Math.min(w, Math.max(...lines.map((l) => l.length)) * CAPTION * 0.6 + 12);
  return (
    `<rect x="${x}" y="${y + h - tall}" width="${wide}" height="${tall}" fill="${P.badgeBg}"/>` +
    textBlock(lines, x + 6, y + h - tall, CAPTION, P.badgeFg)
  );
}

/** MB-08: what a person took from a Tatva AI suggestion says so wherever the moodboard is drawn. */
export const SUGGESTED_LABEL = 'Tatva AI suggestion';
export const isSuggested = (e: { props: Record<string, unknown> }): boolean =>
  e.props.suggested === 'tatva_ai';
/** Under the "Made with Tatva AI" mark when an item has both. */
export const suggestedTop = (e: { props: Record<string, unknown> }): number =>
  e.props.made_with_ai === true ? BADGE_H + 12 : 8;
const suggestedMark = (x: number, y: number) =>
  `<g><rect x="${x + 8}" y="${y}" width="${CAPTION * 10.2}" height="${CAPTION * 1.8}" rx="4" fill="${P.badgeBg}"/>` +
  `<text x="${x + 8 + CAPTION * 0.6}" y="${y + CAPTION * 1.25}" font-family="${FONT}" font-size="${CAPTION}" fill="${P.badgeFg}">${SUGGESTED_LABEL}</text></g>`;

/** SMC-04: what may fade (a picture, a shape, words), wrapped; marks and credits are drawn outside. */
const faded = (p: Record<string, unknown>, svg: string): string => {
  const o = opacityOf(p);
  return o < 1 ? `<g opacity="${o}">${svg}</g>` : svg;
};

/**
 * One picture in its area, cut and mirrored. The export passes the crop window's own pixels under
 * `pictureKey`, so a whole picture never reaches the file; the shared viewer has only the whole one.
 */
function pictureSvg(
  p: Record<string, unknown>,
  fid: string,
  r: Rect,
  images: ReadonlyMap<string, string | null>,
): string | null {
  const crop = cropOf(p);
  const cut = crop ? images.get(pictureKey(fid, crop)) : undefined;
  const uri = cut === undefined ? images.get(fid) : cut;
  if (!uri) return null;
  const img = (b: Rect) =>
    `<image x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" preserveAspectRatio="xMidYMid slice" href="${uri}"/>`;
  const body =
    crop && cut === undefined
      ? `<svg x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" viewBox="0 0 ${r.w} ${r.h}" preserveAspectRatio="none">${img(pictureBox(r, crop))}</svg>`
      : img(r);
  const f = flipOf(p);
  if (!f.x && !f.y) return body;
  return `<g transform="translate(${f.x ? 2 * r.x + r.w : 0} ${f.y ? 2 * r.y + r.h : 0}) scale(${f.x ? -1 : 1} ${f.y ? -1 : 1})">${body}</g>`;
}

/** One element at absolute position (`a`), as SVG. */
function elementSvg(
  e: CanvasElement,
  a: Rect,
  images: ReadonlyMap<string, string | null>,
  noText = false,
  inside = false,
): string {
  const p = e.props;
  const { x, y, w, h } = a;
  const rot = e.rotation ? ` transform="rotate(${e.rotation} ${x} ${y})"` : '';
  const parts: string[] = [];
  switch (e.type) {
    case 'frame':
      parts.push(
        `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${colour(p.fill, 'white')}"/>`,
      );
      break;
    case 'shape':
      parts.push(
        faded(
          p,
          p.shape === 'ellipse'
            ? `<ellipse cx="${x + w / 2}" cy="${y + h / 2}" rx="${w / 2}" ry="${h / 2}" fill="${colour(p.fill, 'sage')}" stroke="${colour(p.stroke, 'ink')}" stroke-width="${Number(p.stroke_width ?? 1)}"/>`
            : `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${colour(p.fill, 'sage')}" stroke="${colour(p.stroke, 'ink')}" stroke-width="${Number(p.stroke_width ?? 1)}"/>`,
        ),
      );
      break;
    case 'line': {
      const pts = Array.isArray(p.points) ? (p.points as number[]) : [0, 0, w, h];
      const stroke = colour(p.stroke, 'ink');
      const sw = Number(p.stroke_width ?? 2);
      const coords: string[] = [];
      for (let i = 0; i + 1 < pts.length; i += 2) coords.push(`${x + pts[i]!},${y + pts[i + 1]!}`);
      parts.push(
        `<polyline points="${coords.join(' ')}" fill="none" stroke="${stroke}" stroke-width="${sw}"/>`,
      );
      if (p.arrow && pts.length >= 4) {
        const [x1, y1, x2, y2] = pts.slice(-4) as [number, number, number, number];
        const ang = Math.atan2(y2 - y1, x2 - x1);
        const s = 8 + sw * 2;
        const tip = [x + x2, y + y2];
        const l = [tip[0]! - s * Math.cos(ang - 0.4), tip[1]! - s * Math.sin(ang - 0.4)];
        const r = [tip[0]! - s * Math.cos(ang + 0.4), tip[1]! - s * Math.sin(ang + 0.4)];
        parts.push(
          `<polygon points="${tip.join(',')} ${l.join(',')} ${r.join(',')}" fill="${stroke}"/>`,
        );
      }
      break;
    }
    case 'sticky':
      parts.push(
        `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${colour(p.colour ?? 'sand', 'sand')}"/>`,
      );
      // W2.01: a vector PDF writes the words itself (selectable), so the picture layer leaves them out.
      if (noText) break;
      parts.push(
        textBlock(
          wrap(typeof p.text === 'string' ? p.text : '', w - 16, BODY),
          x + 8,
          y + 4,
          BODY,
          colour('ink', 'ink'),
        ),
      );
      break;
    case 'text': {
      if (noText) break;
      const size = p.size === 'l' ? 28 : p.size === 's' ? CAPTION : BODY;
      const anchor =
        p.align === 'right'
          ? 'end'
          : p.align === 'centre' || p.align === 'center'
            ? 'middle'
            : 'start';
      const ax = anchor === 'end' ? x + w : anchor === 'middle' ? x + w / 2 : x;
      parts.push(
        faded(
          p,
          textBlock(
            wrap(typeof p.text === 'string' ? p.text : '', w, size),
            ax,
            y - size * 0.25,
            size,
            colour(p.colour, 'ink'),
            anchor,
          ),
        ),
      );
      break;
    }
    case 'swatch': {
      const hex = typeof p.hex === 'string' && /^#[0-9a-f]{6}$/i.test(p.hex) ? p.hex : P.sand;
      const labelH = Math.min(h * 0.35, 56);
      parts.push(
        `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${P.white}" stroke="${P.muted}" stroke-width="0.5"/>`,
      );
      parts.push(
        faded(p, `<rect x="${x}" y="${y}" width="${w}" height="${h - labelH}" fill="${hex}"/>`),
      );
      parts.push(
        textBlock(
          [typeof p.name === 'string' ? p.name : hex],
          x + 8,
          y + h - labelH,
          CAPTION,
          colour('ink', 'ink'),
        ),
      );
      if (typeof p.family === 'string' && p.family !== p.name)
        parts.push(
          textBlock(
            [p.family],
            x + 8,
            y + h - labelH + CAPTION * 1.4,
            CAPTION,
            colour('muted', 'muted'),
          ),
        );
      break;
    }
    case 'image':
    case 'product':
    case 'plan_snapshot': {
      const card = e.type === 'product';
      const picH = pictureArea({ type: e.type, w, h }).h;
      const fid = typeof p.file_id === 'string' ? p.file_id : null;
      const ground = `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${card ? P.white : P.sand}"${card ? ` stroke="${P.muted}" stroke-width="0.5"` : ''}/>`;
      const pic = fid ? pictureSvg(p, fid, { x, y, w, h: picH }, images) : null;
      parts.push(card ? `${ground}${faded(p, pic ?? '')}` : faded(p, `${ground}${pic ?? ''}`));
      if (fid && !pic)
        parts.push(
          textBlock(
            ['Image no longer available'],
            x + w / 2,
            y + picH / 2 - CAPTION,
            CAPTION,
            colour('muted', 'muted'),
            'middle',
          ),
        );
      if (card) {
        const label =
          p.from === 'design' && typeof p.match === 'string' ? (MATCH[p.match] ?? null) : null;
        const lines = [
          typeof p.name === 'string' ? p.name : 'Product',
          label,
          typeof p.size_line === 'string' ? p.size_line : null,
        ].filter((l): l is string => !!l);
        lines.forEach((l, i) =>
          parts.push(
            textBlock(
              [l],
              x + 8,
              y + picH + 2 + i * (CAPTION + 6),
              i === 0 ? BODY : CAPTION,
              colour(i === 0 ? 'ink' : 'muted', 'ink'),
            ),
          ),
        );
      }
      if (p.made_with_ai === true) parts.push(badge(x, y));
      if (typeof p.credit === 'string' && p.credit)
        parts.push(
          inside
            ? creditOnPicture(p.credit, a)
            : textBlock([p.credit], x + 4, y + h, CAPTION, colour('muted', 'muted')),
        );
      if (e.type === 'plan_snapshot' && typeof p.title === 'string')
        parts.push(
          textBlock([`Plan: ${p.title}`], x, y - CAPTION * 1.6, CAPTION, colour('muted', 'muted')),
        );
      break;
    }
    default:
      break;
  }
  if (parts.length && isSuggested(e)) parts.push(suggestedMark(x, y + suggestedTop(e)));
  return parts.length ? `<g${rot}>${parts.join('')}</g>` : '';
}

/**
 * The elements inside `rect` (by absolute box) drawn on a white page of `rect`'s size times `scale`.
 * `only` limits drawing to those ids and their descendants (a selection or a frame's content).
 */
export function canvasSvg(
  elements: readonly CanvasElement[],
  rect: ExportRect,
  opts: {
    scale: number;
    images: ReadonlyMap<string, string | null>;
    only?: ReadonlySet<string>;
    palette: CanvasPalette;
    /** W2.01: leave the words out (a vector PDF draws them as text). */
    noText?: boolean;
  },
): string {
  P = opts.palette;
  const sc = sceneFrom(elements.map(({ file_id: _f, ...rest }) => rest));
  const byId = new Map(elements.map((e) => [e.id, e]));
  const within = (id: string): boolean => {
    if (!opts.only) return true;
    let cur: string | null = id;
    while (cur) {
      if (opts.only.has(cur)) return true;
      cur = byId.get(cur)?.parent_id ?? null;
    }
    return false;
  };
  // A hidden element is not drawn, nor anything inside it.
  const shown = (id: string): boolean => {
    for (let cur: string | null = id; cur; cur = byId.get(cur)?.parent_id ?? null)
      if (byId.get(cur)?.hidden === true) return false;
    return true;
  };
  const body: string[] = [];
  for (const s of drawOrder(sc)) {
    const e = byId.get(s.id);
    const a = absoluteRect(sc, s.id);
    if (!e || !a || !within(e.id) || !shown(e.id)) continue;
    if (a.x > rect.x + rect.w || a.y > rect.y + rect.h || a.x + a.w < rect.x || a.y + a.h < rect.y)
      continue;
    body.push(elementSvg(e, a, opts.images, opts.noText === true, creditInside(sc, e.id)));
  }
  const W = Math.max(1, Math.round(rect.w * opts.scale));
  const H = Math.max(1, Math.round(rect.h * opts.scale));
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${W}" height="${H}" viewBox="${rect.x} ${rect.y} ${rect.w} ${rect.h}">` +
    `<rect x="${rect.x}" y="${rect.y}" width="${rect.w}" height="${rect.h}" fill="${P.paper}"/>${body.join('')}</svg>`
  );
}

/** The pages of an export: the whole board, each frame, or the selection's bounds (margin 24). */
export function exportPages(
  elements: readonly CanvasElement[],
  scope: { kind: 'board' } | { kind: 'frames' | 'selection'; ids: string[] },
): { rect: ExportRect; only?: Set<string>; missing?: boolean }[] {
  const sc = sceneFrom(elements.map(({ file_id: _f, ...rest }) => rest));
  const pad = (r: Rect, m = 24): Rect => ({
    x: r.x - m,
    y: r.y - m,
    w: r.w + m * 2,
    h: r.h + m * 2,
  });
  if (scope.kind === 'board') {
    const r = unionRect(
      elements
        .filter((e) => !e.parent_id)
        .map((e) => absoluteRect(sc, e.id))
        .filter((x): x is Rect => !!x),
    );
    return [{ rect: pad(r ?? { x: 0, y: 0, w: 800, h: 600 }) }];
  }
  if (scope.kind === 'frames') {
    return scope.ids.map((id) => {
      const r = sc.get(id)?.type === 'frame' ? absoluteRect(sc, id) : null;
      // A frame page shows everything on the frame's area, children or not (items are often laid over it).
      return r ? { rect: r } : { rect: { x: 0, y: 0, w: 800, h: 200 }, missing: true };
    });
  }
  const live = scope.ids.filter((id) => sc.has(id));
  const r = unionRect(live.map((id) => absoluteRect(sc, id)).filter((x): x is Rect => !!x));
  return [{ rect: pad(r ?? { x: 0, y: 0, w: 800, h: 600 }), only: new Set(live) }];
}

/** A page for a frame deleted after the export was asked for. */
export function missingPageSvg(rect: ExportRect, scale: number, palette: CanvasPalette): string {
  P = palette;
  const W = Math.round(rect.w * scale);
  const H = Math.round(rect.h * scale);
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${rect.w} ${rect.h}">` +
    `<rect width="${rect.w}" height="${rect.h}" fill="${P.paper}"/>` +
    textBlock(
      ['This frame was deleted after the export was asked for.'],
      rect.w / 2,
      rect.h / 2 - BODY,
      BODY,
      P.muted,
      'middle',
    ) +
    '</svg>'
  );
}

/** Scenario 2 W2.01: one line of words on an export page, in canvas units; (x, y) is its baseline. */
export interface TextRun {
  text: string;
  x: number;
  y: number;
  size: number;
  align: 'start' | 'middle' | 'end';
  /** A canvas colour name (the PDF writer maps it). */
  colour: string;
  /** SMC-04: below 1 when the words are faded. */
  opacity?: number;
}

/**
 * The words of the text and sticky elements on one export page, wrapped exactly as `canvasSvg`
 * wraps them, so a vector PDF can write them as selectable text over a picture drawn with `noText`.
 */
export function textRuns(
  elements: readonly CanvasElement[],
  rect: ExportRect,
  only?: ReadonlySet<string>,
): TextRun[] {
  const sc = sceneFrom(elements.map(({ file_id: _f, ...rest }) => rest));
  const byId = new Map(elements.map((e) => [e.id, e]));
  const inside = (id: string): boolean => {
    let shownSoFar = true;
    let within = !only;
    for (let cur: string | null = id; cur; cur = byId.get(cur)?.parent_id ?? null) {
      if (byId.get(cur)?.hidden === true) shownSoFar = false;
      if (only?.has(cur)) within = true;
    }
    return shownSoFar && within;
  };
  const out: TextRun[] = [];
  for (const s of drawOrder(sc)) {
    const e = byId.get(s.id);
    const a = absoluteRect(sc, s.id);
    if (!e || !a || !inside(e.id) || (e.type !== 'text' && e.type !== 'sticky')) continue;
    if (a.x > rect.x + rect.w || a.y > rect.y + rect.h || a.x + a.w < rect.x || a.y + a.h < rect.y)
      continue;
    const p = e.props;
    const words = typeof p.text === 'string' ? p.text : '';
    if (e.type === 'sticky') {
      wrap(words, a.w - 16, BODY).forEach((line, i) =>
        out.push({
          text: line,
          x: a.x + 8,
          y: a.y + 4 + BODY * (i + 1) * 1.25,
          size: BODY,
          align: 'start',
          colour: 'ink',
        }),
      );
      continue;
    }
    const size = p.size === 'l' ? 28 : p.size === 's' ? CAPTION : BODY;
    const align =
      p.align === 'right'
        ? 'end'
        : p.align === 'centre' || p.align === 'center'
          ? 'middle'
          : 'start';
    const ax = align === 'end' ? a.x + a.w : align === 'middle' ? a.x + a.w / 2 : a.x;
    wrap(words, a.w, size).forEach((line, i) =>
      out.push({
        text: line,
        x: ax,
        y: a.y - size * 0.25 + size * (i + 1) * 1.25,
        size,
        align,
        colour: typeof p.colour === 'string' ? p.colour : 'ink',
        ...(opacityOf(p) < 1 ? { opacity: opacityOf(p) } : {}),
      }),
    );
  }
  return out;
}

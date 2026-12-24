import {
  hasDevanagari,
  installFontkitShim,
  printableText,
  scriptRuns,
  SHAPING_PROBE,
  wrapText,
} from '@tatva/pdf/text';
import { tokens } from '@tatva/tokens';
import type { PDFFont } from 'pdf-lib';
import { SUMMARY_COPY, fillCopy } from './copy';
import { summaryText, type PackSummary } from './summary';

/**
 * BF-160 item 5 (D-BF-1601, REVIEW): the summary as an A4 PDF, written in the browser with
 * `pdf-lib` 1.17.1 (the worker's pinned version), loaded only when a pack is made, so the editor's
 * first load does not grow. With `fonts` it embeds IBM Plex Sans 400 and 500, the same TTF files
 * the worker's drawing sheets embed (copied to `/fonts/pack/`, OFL 1.1; the web's own WOFF2 files
 * cannot be subset by fontkit), through `@pdf-lib/fontkit` 1.1.1, again the worker's version.
 * Without fonts (offline, a font that fails, or a test)
 * it falls back to the PDF standard Helvetica. Either way a character the font cannot draw is
 * replaced with "?" and nothing is logged.
 *
 * BF-196 item 4 (D-BF-1962, REVIEW): Plex has no Devanagari, so Hindi room names printed as "?".
 * With `fonts.devanagari` (Noto Sans Devanagari 400 and 500, OFL 1.1: the Devanagari WOFF files of
 * `@fontsource/noto-sans-devanagari` 5.2.8 unpacked to TTF by `scripts/pack-fonts.mjs`, because
 * fontkit cannot read the 500 WOFF's `loca` table) each line is split into runs: Devanagari letters
 * are drawn in Noto (shaped by fontkit, so joined letters and vowel signs are right), the rest in
 * Plex.
 */

export { printableText, scriptRuns, wrapText };

export interface SummaryFonts {
  regular: Uint8Array;
  medium: Uint8Array;
  /** BF-196: Noto Sans Devanagari 400 and 500, for runs of Hindi (and other Devanagari) letters. */
  devanagari?: { regular: Uint8Array; medium: Uint8Array } | null;
}

export interface SummaryPdfResult {
  bytes: Uint8Array;
  pageCount: number;
  /** True when a character could not be drawn and was replaced with "?". */
  replacedCharacters: boolean;
}

/** ISO 216 A4 portrait in points. */
const PAGE_W = 595.28;
const PAGE_H = 841.89;
const MARGIN = 56;
const WIDTH = PAGE_W - MARGIN * 2;

/** Token colours: `ink-1` text, `ink-3` notes, `brand` the rule under the title. */
function hex(value: string): [number, number, number] {
  const h = value.replace('#', '');
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as [number, number, number];
}

export async function summaryPdf(
  summary: PackSummary,
  fonts: SummaryFonts | null = null,
): Promise<SummaryPdfResult> {
  const lib = await import('pdf-lib');
  const pdf = await lib.PDFDocument.create();
  pdf.setTitle(`${summary.title}: ${summary.kicker}`);
  pdf.setCreator(summary.made_with);
  pdf.setProducer(summary.made_with);
  if (summary.geometry_line) pdf.setSubject(summary.geometry_line);
  let regular: PDFFont;
  let medium: PDFFont;
  let devaRegular: PDFFont | null = null;
  let devaMedium: PDFFont | null = null;
  if (fonts) {
    const fontkit = (await import('@pdf-lib/fontkit')).default;
    pdf.registerFontkit(fontkit);
    regular = await pdf.embedFont(fonts.regular, { subset: true });
    medium = await pdf.embedFont(fonts.medium, { subset: true });
    // Only a summary with Devanagari letters carries the Noto fonts; one that cannot shape a test
    // word is left out, so a font problem prints "?" as before instead of stopping the pack.
    if (fonts.devanagari && hasDevanagari(summaryText(summary))) {
      try {
        installFontkitShim();
        const r = await pdf.embedFont(fonts.devanagari.regular, { subset: true });
        const m = await pdf.embedFont(fonts.devanagari.medium, { subset: true });
        r.widthOfTextAtSize(SHAPING_PROBE, 10);
        m.widthOfTextAtSize(SHAPING_PROBE, 10);
        devaRegular = r;
        devaMedium = m;
      } catch {
        devaRegular = null;
        devaMedium = null;
      }
    }
  } else {
    regular = await pdf.embedFont(lib.StandardFonts.Helvetica);
    medium = await pdf.embedFont(lib.StandardFonts.HelveticaBold);
  }
  type Font = PDFFont;
  const charsOf = (f: Font | null) => new Set(f ? f.getCharacterSet() : []);
  const sets = new Map<Font, ReadonlySet<number>>([
    [regular, charsOf(regular)],
    [medium, charsOf(medium)],
  ]);
  if (devaRegular) sets.set(devaRegular, charsOf(devaRegular));
  if (devaMedium) sets.set(devaMedium, charsOf(devaMedium));
  let replaced = false;
  /** A line as drawable runs: each with its font and the characters that font cannot draw as "?". */
  const runsOf = (s: string, bold: boolean) => {
    const base = bold ? medium : regular;
    const deva = bold ? devaMedium : devaRegular;
    const out: { font: Font; text: string }[] = [];
    for (const r of scriptRuns(s.replace(/[\n\t]/g, ' '))) {
      const font = r.deva && deva ? deva : base;
      const text = printableText(r.text, sets.get(font)!);
      if (text !== r.text) replaced = true;
      // Runs in one font are drawn as one (without the Noto fonts, Hindi stays in the Plex run).
      const last = out[out.length - 1];
      if (last && last.font === font) last.text += text;
      else out.push({ font, text });
    }
    return out;
  };
  const widthOf = (s: string, bold: boolean, size: number) =>
    runsOf(s, bold).reduce((w, r) => w + r.font.widthOfTextAtSize(r.text, size), 0);

  // pdf-lib's colour maker, from the token values (never a typed colour).
  const colour = lib.rgb;
  const ink = colour(...hex(tokens.color['ink-1']));
  const soft = colour(...hex(tokens.color['ink-3']));
  const brand = colour(...hex(tokens.color.brand));

  let page = pdf.addPage([PAGE_W, PAGE_H]);
  let y = PAGE_H - MARGIN;
  const ensure = (h: number) => {
    if (y - h >= MARGIN + 24) return;
    page = pdf.addPage([PAGE_W, PAGE_H]);
    y = PAGE_H - MARGIN;
  };
  const drawRuns = (line: string, bold: boolean, x: number, size: number, color: typeof ink) => {
    let at = x;
    for (const run of runsOf(line, bold)) {
      if (run.text) page.drawText(run.text, { x: at, y, size, font: run.font, color });
      at += run.font.widthOfTextAtSize(run.text, size);
    }
  };
  const write = (
    text: string,
    opts: { size: number; bold?: boolean; color?: typeof ink; indent?: number; after?: number },
  ) => {
    const bold = Boolean(opts.bold);
    const indent = opts.indent ?? 0;
    const lead = opts.size * 1.35;
    for (const line of wrapText(text, WIDTH - indent, (s) => widthOf(s, bold, opts.size))) {
      ensure(lead);
      y -= lead;
      drawRuns(line, bold, MARGIN + indent, opts.size, opts.color ?? ink);
    }
    y -= opts.after ?? 0;
  };

  // 1. Title.
  write(summary.title, { size: 20, bold: true, after: 2 });
  write(summary.kicker, { size: 13, after: 2 });
  write(summary.date, { size: 10, color: soft });
  write(summary.made_with, { size: 10, color: soft, after: 8 });
  page.drawLine({
    start: { x: MARGIN, y },
    end: { x: MARGIN + WIDTH, y },
    thickness: 1,
    color: brand,
  });
  y -= 10;

  // 2 to 7. The sections, in order.
  for (const section of summary.sections) {
    ensure(40);
    y -= 8;
    write(section.heading, { size: 13, bold: true, after: 4 });
    for (const line of section.lines) {
      write(line.text, { size: 10.5, indent: 8 });
      if (line.note) write(line.note, { size: 9, color: soft, indent: 16 });
      y -= 3;
    }
  }

  const pages = pdf.getPages();
  pages.forEach((p, i) => {
    const text = fillCopy(SUMMARY_COPY.page, { n: String(i + 1), total: String(pages.length) });
    page = p;
    y = MARGIN - 20;
    drawRuns(`${summary.title}. ${text}`, false, MARGIN, 8, soft);
  });

  const bytes = await pdf.save({ useObjectStreams: false });
  return { bytes, pageCount: pages.length, replacedCharacters: replaced };
}

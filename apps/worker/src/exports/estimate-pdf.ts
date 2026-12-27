import fontkit from '@pdf-lib/fontkit';
import {
  agreedPreview,
  FIRM_FILE_MARK_TEXT,
  FIRM_FILE_WORDS,
  firmFileState,
  marksOf,
  roomName,
  QUOTE_WORDS,
  quoteUnstagedLine,
  SCOPE_STATE_LABEL,
  stageAmountsFor,
  stagesOpen,
  type FirmFile,
  type QuoteDocument,
} from '@tatva/contracts';
import {
  hasDevanagari,
  installFontkitShim,
  printableText,
  scriptRuns,
  SHAPING_PROBE,
  wrapText,
} from '@tatva/pdf/text';
import { tokens } from '@tatva/tokens';
import { PDFDocument, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import type { PdfFonts } from './board-pdf';

/**
 * INT-04 FR-10: the estimate as an A4 PDF. Pure: it draws the quote document the API built, so the
 * PDF and the screen agree, and works out no figure of its own.
 */
export interface EstimatePdfResult {
  bytes: Uint8Array;
  pageCount: number;
  /** Every line drawn, in order, a label and its figure as one (the fonts are subset, so tests read this). */
  texts: string[];
  logo: boolean;
}

export interface EstimateFonts extends PdfFonts {
  /** For Hindi and other Devanagari letters, which Plex does not hold. */
  devanagari?: { regular: Uint8Array; medium: Uint8Array };
}

const A4: [number, number] = [595, 842];
const [PW, PH] = A4;
const MARGIN = 40;
const FOOTER = 30;
const WIDTH = PW - MARGIN * 2;
const LEADING = 1.4;
/** Right edges of the figure columns, and the widths a figure is fitted to. */
const COL = {
  label: 240,
  quantity: { right: MARGIN + 325, width: 75 },
  rate: { right: MARGIN + 415, width: 84 },
  amount: { right: PW - MARGIN, width: 94 },
} as const;
const LOGO = { width: 120, height: 48 } as const;

const hex = (h: string) => {
  const v = h.replace('#', '');
  return rgb(
    parseInt(v.slice(0, 2), 16) / 255,
    parseInt(v.slice(2, 4), 16) / 255,
    parseInt(v.slice(4, 6), 16) / 255,
  );
};
const INK = hex(tokens.color['ink-1']);
const QUIET = hex(tokens.color['ink-3']);
const RULE = hex(tokens.color['chalk-3']);
const WARN = hex(tokens.semantic.border.error);

/** "2026-12-22" as "22 Dec 2026". */
const day = (d: string) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });

interface Style {
  size?: number;
  bold?: boolean;
  color?: ReturnType<typeof rgb>;
}

export async function renderEstimatePdf(
  doc: QuoteDocument,
  fonts: EstimateFonts,
  logo: Uint8Array | null = null,
  /** A firm's client copy says more: what is missing, estimated, left out and changed. */
  file: FirmFile | null = null,
): Promise<EstimatePdfResult> {
  const texts: string[] = [];
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  pdf.setTitle(`${doc.title} version ${doc.version}`);
  pdf.setCreator('Tatva');
  pdf.setProducer('Tatva');
  const plex = await pdf.embedFont(fonts.plex, { subset: true });
  const medium = await pdf.embedFont(fonts.plexMedium, { subset: true });
  let hindi: { regular: PDFFont; medium: PDFFont } | null = null;
  if (fonts.devanagari && hasDevanagari(JSON.stringify(file ?? doc))) {
    installFontkitShim();
    const regular = await pdf.embedFont(fonts.devanagari.regular, { subset: true });
    const bold = await pdf.embedFont(fonts.devanagari.medium, { subset: true });
    regular.widthOfTextAtSize(SHAPING_PROBE, 10);
    bold.widthOfTextAtSize(SHAPING_PROBE, 10);
    hindi = { regular, medium: bold };
  }
  const held = new Map<PDFFont, ReadonlySet<number>>();
  const charsOf = (f: PDFFont) => {
    const known = held.get(f) ?? new Set(f.getCharacterSet());
    held.set(f, known);
    return known;
  };
  const runsOf = (s: string, bold: boolean) =>
    scriptRuns(s).map((r) => {
      const latin = bold ? medium : plex;
      const font = r.deva && hindi ? (bold ? hindi.medium : hindi.regular) : latin;
      return { font, text: printableText(r.text, charsOf(font)) };
    });
  const widthOf = (s: string, size: number, bold = false) =>
    runsOf(s, bold).reduce((w, r) => w + r.font.widthOfTextAtSize(r.text, size), 0);
  const linesOf = (s: string, width: number, size: number, bold = false) =>
    s.split('\n').flatMap((p) => wrapText(p, width, (x) => widthOf(x, size, bold)));

  let page!: PDFPage;
  let y = 0;
  const addPage = () => {
    page = pdf.addPage(A4);
    page.drawRectangle({ x: 0, y: 0, width: PW, height: PH, color: hex(tokens.color['chalk-1']) });
    y = PH - MARGIN;
  };
  addPage();
  const room = (height: number) => {
    if (y - height < MARGIN + FOOTER) addPage();
  };
  const at = (s: string, x: number, top: number, { size = 10, bold, color = INK }: Style) => {
    let left = x;
    for (const r of runsOf(s, bold === true)) {
      if (r.text) page.drawText(r.text, { x: left, y: top - size, size, font: r.font, color });
      left += r.font.widthOfTextAtSize(r.text, size);
    }
  };
  /** A figure against its column's right edge, made smaller only when the column is too narrow. */
  const figure = (s: string, right: number, width: number, top: number, style: Style) => {
    const size = style.size ?? 10;
    const wide = widthOf(s, size, style.bold);
    const fitted = wide > width ? (size * width) / wide : size;
    at(s, right - widthOf(s, fitted, style.bold), top + fitted - size, { ...style, size: fitted });
  };
  const rule = () => {
    page.drawLine({
      start: { x: MARGIN, y },
      end: { x: PW - MARGIN, y },
      thickness: 0.5,
      color: RULE,
    });
  };
  const text = (s: string, style: Style = {}, width = WIDTH) => {
    const size = style.size ?? 10;
    for (const line of linesOf(s, width, size, style.bold)) {
      room(size * LEADING);
      if (line) texts.push(line);
      at(line, MARGIN, y, style);
      y -= size * LEADING;
    }
  };
  const heading = (s: string) => {
    // A heading never ends a page on its own.
    room(90);
    y -= 14;
    text(s, { size: 13, bold: true });
    y -= 2;
  };
  /** A label with figures on its first line. Kept whole on one page unless it is longer than one. */
  const row = (
    label: string,
    notes: readonly string[],
    figures: readonly { value: string; right: number; width: number }[],
    { bold, size = 10, width = COL.label }: { bold?: boolean; size?: number; width?: number } = {},
  ) => {
    const head = linesOf(label, width, size, bold);
    const small = notes.flatMap((n) => linesOf(n, width, 9));
    room(Math.min((head.length * size + small.length * 9) * LEADING + 8, PH - MARGIN * 2 - FOOTER));
    y -= 4;
    for (const f of figures) figure(f.value, f.right, f.width, y, { bold: bold ?? false, size });
    texts.push([label, ...figures.map((f) => f.value)].join(' '), ...notes);
    for (const line of head) {
      room(size * LEADING);
      at(line, MARGIN, y, { bold: bold ?? false, size });
      y -= size * LEADING;
    }
    for (const line of small) {
      room(9 * LEADING);
      at(line, MARGIN, y, { size: 9, color: QUIET });
      y -= 9 * LEADING;
    }
    y -= 4;
  };
  const amount = (value: string) => [{ value, ...COL.amount, width: 160 }];
  const total = (label: string, value: string, notes: string[] = [], bold = false) =>
    row(label, notes, amount(value), { bold, width: 340, size: bold ? 13 : 10 });

  // -- who and when
  let drawn = false;
  let left = WIDTH;
  let under = y;
  if (logo) {
    const img = await pdf.embedPng(logo).catch(() => null);
    if (img) {
      const { width, height } = img.scaleToFit(LOGO.width, LOGO.height);
      page.drawImage(img, { x: PW - MARGIN - width, y: y - height, width, height });
      left = WIDTH - LOGO.width - 16;
      under = y - height;
      drawn = true;
    }
  }
  text(doc.title, { size: 22, bold: true }, left);
  text(
    [
      doc.quote_number,
      `Version ${doc.version}`,
      // Tatva sends nothing to an outside client, so the PDF gives only its day.
      doc.sent_on && `${doc.outside_client ? 'Dated' : 'Sent'} ${day(doc.sent_on)}`,
      doc.valid_until && `Valid until ${day(doc.valid_until)}`,
    ]
      .filter(Boolean)
      .join(' \u00b7 '),
    { color: QUIET },
    left,
  );
  y -= 8;
  if (doc.business) {
    const b = doc.business;
    text(b.business_name, { size: 12, bold: true }, left);
    for (const line of [b.address, b.gstin && `GSTIN ${b.gstin}`, b.phone, b.email])
      if (line) text(line, {}, left);
  } else if (doc.business_note) text(doc.business_note, { color: QUIET }, left);
  y = Math.min(y, under - 8);
  const state = file ? firmFileState(file) : null;
  const marks = file ? marksOf(file) : new Map<string, string[]>();
  if (file) {
    y -= 6;
    text(FIRM_FILE_WORDS.forClient(file.client, file.job), { size: 11 });
    text(`${FIRM_FILE_WORDS.rates(day(file.rates_on))}. ${file.tax_words}`, { color: QUIET });
    if (state) {
      y -= 6;
      text([`${state}.`, ...file.missing].join(' '), { size: 12, bold: true, color: WARN });
    }
  }

  // -- the work, room by room
  const columns = () => {
    const style: Style = { size: 9, color: QUIET };
    at('Item', MARGIN, y, style);
    figure('Quantity', COL.quantity.right, COL.quantity.width, y, style);
    figure('Rate', COL.rate.right, COL.rate.width, y, style);
    figure('Amount', COL.amount.right, COL.amount.width, y, style);
    y -= 9 * LEADING + 2;
    rule();
  };
  for (const r of doc.rooms) {
    room(90);
    const name = file ? roomName(r.room) : (r.room ?? 'Other items');
    heading(name);
    columns();
    for (const l of r.lines) {
      const needed = (marks.get(l.line_id) ?? []).includes(FIRM_FILE_MARK_TEXT.rate_needed);
      // A firm's file names the room and the columns again on each new page.
      if (file && y < MARGIN + FOOTER + 60) {
        addPage();
        text(FIRM_FILE_WORDS.goesOn(name), { bold: true });
        y -= 2;
        columns();
      }
      const before = page;
      const unit = l.unit.replace(/_/g, ' ');
      const tax =
        l.tax_rate_percent !== null
          ? `GST ${l.tax_rate_percent}%`
          : l.tax_treatment === 'exempt'
            ? 'GST exempt'
            : null;
      row(
        l.label,
        [
          l.length !== null && l.width !== null ? `${l.length} x ${l.width}` : null,
          l.description,
          l.discount.paise > 0 ? `After a discount of ${l.discount.display}` : null,
          tax,
          ...(marks.get(l.line_id) ?? []).filter((m) => m !== FIRM_FILE_MARK_TEXT.rate_needed),
        ].filter((n): n is string => !!n),
        [
          { value: `${l.quantity} ${unit}`, ...COL.quantity },
          // No rate is said in words: a zero would read as a price.
          { value: needed ? FIRM_FILE_MARK_TEXT.rate_needed : l.rate.display, ...COL.rate },
          { value: needed ? '-' : l.amount.display, ...COL.amount },
        ],
      );
      if (page === before) rule();
    }
    const listed = r.lines.reduce((a, l) => a + l.amount.paise, 0);
    row(
      'Room total',
      listed === r.total.paise ? [] : ['After this room\u2019s share of the discount on the quote'],
      amount(r.total.display),
      { bold: true },
    );
  }

  // -- totals
  const t = doc.totals;
  heading('Totals');
  rule();
  const included = t.tax.paise > 0 && t.subtotal.paise + t.round_off.paise === t.total.paise;
  total(
    t.discount.paise > 0 ? 'Subtotal after discount' : 'Subtotal',
    t.subtotal.display,
    t.discount.paise > 0 ? [`Discounts already taken off: ${t.discount.display}`] : [],
  );
  for (const r of doc.tax_rows)
    total(
      `${r.igst ? 'IGST' : 'GST'} at ${r.rate_percent}% on ${r.taxable.display}`,
      r.tax.display,
      r.cgst && r.sgst ? [`CGST ${r.cgst.display}, SGST ${r.sgst.display}`] : [],
    );
  if (t.tax.paise > 0 || doc.tax_rows.length === 0)
    total(included ? 'GST, already in the amounts above' : 'Total GST', t.tax.display);
  if (t.round_off.paise !== 0) total('Round off', t.round_off.display);
  rule();
  const partial = [...marks.values()].some((m) => m.includes(FIRM_FILE_MARK_TEXT.rate_needed));
  total(
    'Total',
    t.total.display,
    [...(partial ? [FIRM_FILE_WORDS.partial] : []), doc.amount_in_words],
    true,
  );

  if (doc.fee_options.length) {
    heading('Design fee options');
    text(QUOTE_WORDS.optionsAdded);
    for (const f of doc.fee_options)
      total(
        f.title,
        f.total.display,
        [
          f.tax.paise > 0 && f.fee.paise === f.total.paise
            ? `Includes GST of ${f.tax.display}`
            : `Fee ${f.fee.display}, GST ${f.tax.display}`,
          f.scope,
          f.deliverables,
          f.exclusions && `Not included: ${f.exclusions}`,
        ].filter((n): n is string => !!n),
      );
  }
  const settled = agreedPreview(doc, doc.chosen_fee_option_id ?? null);
  if (settled) total(QUOTE_WORDS.agreedTotal, settled.amount.display, [settled.parts], true);
  if (doc.milestones.length) {
    heading('Stages');
    const chosen = doc.chosen_fee_option_id ?? null;
    const open = stagesOpen(doc, chosen);
    const option = doc.fee_options.find((f) => f.fee_option_id === chosen);
    if (open) text(QUOTE_WORDS.amountsDepend);
    else if (option) text(QUOTE_WORDS.milestonesFor(option.title));
    const amounts = stageAmountsFor(doc, chosen);
    for (const [i, m] of doc.milestones.entries())
      total(
        m.title,
        amounts[i]!,
        [
          m.planned_date ? `Planned for ${day(m.planned_date)}` : '',
          m.percent === undefined || open ? '' : `${m.percent}% of the total`,
        ].filter(Boolean),
      );
    const rest = quoteUnstagedLine(doc, chosen);
    if (rest) text(rest);
  }
  if (file) {
    heading(FIRM_FILE_WORDS.included);
    if (file.scope.length === 0) text(FIRM_FILE_WORDS.noScope);
    for (const s of file.scope) total(s.name, SCOPE_STATE_LABEL[s.state], s.note ? [s.note] : []);
    if (file.change) {
      const c = file.change;
      heading(FIRM_FILE_WORDS.changes(c.from_version));
      const kinds = { added: 'Added', removed: 'Removed', changed: 'Changed' } as const;
      for (const l of c.lines)
        total(
          `${kinds[l.kind]}: ${l.label}, ${roomName(l.room)}`,
          l.difference.display,
          [l.before && `Before: ${l.before}`, l.after && `Now: ${l.after}`].filter(
            (n): n is string => !!n,
          ),
        );
      if (c.rest.paise !== 0) total(FIRM_FILE_WORDS.rest, c.rest.display);
      total('Difference in the total', c.difference.display, [
        `Version ${c.from_version} was ${c.from_total.display}`,
      ]);
      for (const o of c.other) {
        text(o.title, { bold: true });
        text(`${QUOTE_WORDS.before}: ${o.before.join('; ') || QUOTE_WORDS.none}`, { size: 9 });
        text(`Now: ${o.after.join('; ') || QUOTE_WORDS.none}`, { size: 9 });
        y -= 4;
      }
    }
  }
  const terms = [doc.payment_terms, doc.terms, doc.payment_instructions].filter(Boolean);
  if (terms.length) {
    heading('Terms');
    for (const term of terms) {
      text(term);
      y -= 6;
    }
  }
  y -= 10;
  for (const note of doc.notes) text(note, { size: 9, color: QUIET });
  if (file) text(FIRM_FILE_WORDS.check(file.content_hash), { size: 8, color: QUIET });

  const pages = pdf.getPages();
  for (const [i, p] of pages.entries()) {
    page = p;
    const top = MARGIN + 9;
    const style: Style = { size: 9, color: QUIET };
    at(
      [doc.quote_number, `Version ${doc.version}`, state].filter(Boolean).join(' \u00b7 '),
      MARGIN,
      top,
      style,
    );
    figure(`Page ${i + 1} of ${pages.length}`, PW - MARGIN, 120, top, style);
  }
  return { bytes: await pdf.save(), pageCount: pages.length, texts, logo: drawn };
}

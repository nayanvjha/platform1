import fontkit from '@pdf-lib/fontkit';
import type { QuoteDocument } from '@tatva/contracts';
import { tokens } from '@tatva/tokens';
import { PDFDocument, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import { wrap, type PdfFonts } from './board-pdf';

/**
 * INT-04 FR-10: the estimate as an A4 PDF. Pure: it draws the quote document the API built, so the
 * PDF and the screen agree, and works out no figure of its own.
 */
export interface EstimatePdfResult {
  bytes: Uint8Array;
  pageCount: number;
  /** Every string drawn, in order (the fonts are subset, so tests read this). */
  texts: string[];
}

const A4: [number, number] = [595, 842];
const MARGIN = 40;
const hex = (h: string) => {
  const v = h.replace('#', '');
  return rgb(
    parseInt(v.slice(0, 2), 16) / 255,
    parseInt(v.slice(2, 4), 16) / 255,
    parseInt(v.slice(4, 6), 16) / 255,
  );
};

export async function renderEstimatePdf(
  doc: QuoteDocument,
  fonts: PdfFonts,
): Promise<EstimatePdfResult> {
  const texts: string[] = [];
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  pdf.setTitle(`${doc.title} version ${doc.version}`);
  pdf.setCreator('Tatva');
  pdf.setProducer('Tatva');
  const plex = await pdf.embedFont(fonts.plex, { subset: true });
  const medium = await pdf.embedFont(fonts.plexMedium, { subset: true });
  const [pw, ph] = A4;
  const ink = hex(tokens.color['ink-1']);
  const quiet = hex(tokens.color['ink-3']);
  const addPage = (): PDFPage => {
    const p = pdf.addPage(A4);
    p.drawRectangle({ x: 0, y: 0, width: pw, height: ph, color: hex(tokens.color['chalk-1']) });
    return p;
  };
  let page = addPage();
  let y = ph - MARGIN;
  const text = (s: string, font: PDFFont = plex, size = 10, color = ink, indent = 0) => {
    for (const line of wrap(s, font, size, pw - MARGIN * 2 - indent)) {
      if (y - size * 1.4 < MARGIN) {
        page = addPage();
        y = ph - MARGIN;
      }
      texts.push(line);
      page.drawText(line, { x: MARGIN + indent, y: y - size, size, font, color });
      y -= size * 1.4;
    }
  };
  const heading = (s: string) => {
    y -= 10;
    text(s, medium, 13);
  };

  text(doc.title, medium, 22);
  text(
    [
      doc.quote_number,
      `Version ${doc.version}`,
      doc.sent_on && `Sent ${doc.sent_on}`,
      doc.valid_until && `Valid until ${doc.valid_until}`,
    ]
      .filter(Boolean)
      .join(' \u00b7 '),
    plex,
    10,
    quiet,
  );
  if (doc.business) {
    y -= 6;
    const b = doc.business;
    text(b.business_name, medium, 11);
    for (const line of [b.address, b.gstin && `GSTIN ${b.gstin}`, b.phone, b.email])
      if (line) text(line);
  } else if (doc.business_note) {
    y -= 6;
    text(doc.business_note, plex, 10, quiet);
  }

  for (const room of doc.rooms) {
    heading(room.room ?? 'Other items');
    for (const l of room.lines) {
      text(`${l.label}: ${l.quantity} ${l.unit.replace(/_/g, ' ')} at ${l.rate.display}`);
      if (l.description) text(l.description, plex, 9, quiet, 12);
      if (l.discount.paise > 0) text(`Discount ${l.discount.display}`, plex, 9, quiet, 12);
      text(`Amount ${l.amount.display}`, medium, 10, ink, 12);
    }
    text(`Room total ${room.total.display}`, medium);
  }

  heading('Totals');
  const t = doc.totals;
  text(`Subtotal ${t.subtotal.display}`);
  if (t.discount.paise > 0) text(`Discount ${t.discount.display}`);
  for (const r of doc.tax_rows)
    text(
      r.igst
        ? `IGST at ${r.rate_percent}% on ${r.taxable.display}: ${r.igst.display}`
        : r.cgst && r.sgst
          ? `GST at ${r.rate_percent}% on ${r.taxable.display}: CGST ${r.cgst.display}, SGST ${r.sgst.display}`
          : `GST at ${r.rate_percent}% on ${r.taxable.display}: ${r.tax.display}`,
    );
  text(`GST ${t.tax.display}`);
  if (t.round_off.paise !== 0) text(`Round off ${t.round_off.display}`);
  text(`Total ${t.total.display}`, medium, 13);
  text(doc.amount_in_words, plex, 9, quiet);

  if (doc.fee_options.length) {
    heading('Design fee options');
    for (const f of doc.fee_options) {
      text(`${f.title}: ${f.total.display} (fee ${f.fee.display}, GST ${f.tax.display})`);
      for (const line of [f.scope, f.deliverables, f.exclusions && `Not included: ${f.exclusions}`])
        if (line) text(line, plex, 9, quiet, 12);
    }
  }
  if (doc.milestones.length) {
    heading('Stages');
    for (const m of doc.milestones) text(`${m.title}: ${m.amount.display}`);
  }
  const terms = [doc.payment_terms, doc.terms, doc.payment_instructions].filter(Boolean);
  if (terms.length) {
    heading('Terms');
    for (const term of terms) text(term);
  }
  y -= 10;
  for (const note of doc.notes) text(note, plex, 9, quiet);

  return { bytes: await pdf.save(), pageCount: pdf.getPageCount(), texts };
}

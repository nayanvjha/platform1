import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { FIRM_FILE_MARK_TEXT, FirmFile, marksOf, unitWords } from '@tatva/contracts';
import { readXlsx } from '@tatva/storage';
import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { renderEstimatePdf } from '../src/exports/estimate-pdf';
import { firmXlsx } from '../src/exports/firm-xlsx';
import { estimateFonts } from '../src/jobs/estimate-export';

/**
 * Both files are drawn from documents the server built (made-up firm, 100 lines), then read
 * back and compared with the document. `FIRM_FILE_OUT` keeps the drawn files to look at.
 */
const fixture = (name: string) =>
  FirmFile.parse(
    JSON.parse(readFileSync(join(__dirname, `fixtures/firm-files/${name}.json`), 'utf8')),
  );
const keep = (name: string, bytes: Uint8Array) => {
  if (process.env.FIRM_FILE_OUT) writeFileSync(`${process.env.FIRM_FILE_OUT}/${name}`, bytes);
};
const excel = (name: string, file: FirmFile) => {
  const bytes = firmXlsx(file);
  keep(`${name}.xlsx`, bytes);
  return bytes;
};
const pdf = async (name: string, file: FirmFile) => {
  const drawn = await renderEstimatePdf(file.quote, estimateFonts(), null, file);
  keep(`${name}.pdf`, drawn.bytes);
  return drawn;
};
/** Every part of the workbook as text, whatever sheet it is on. */
function parts(bytes: Uint8Array): string {
  const b = Buffer.from(bytes);
  let out = '';
  for (let at = 0; b.readUInt32LE(at) === 0x04034b50;) {
    const [method, size] = [b.readUInt16LE(at + 8), b.readUInt32LE(at + 18)];
    const from = at + 30 + b.readUInt16LE(at + 26) + b.readUInt16LE(at + 28);
    const raw = b.subarray(from, from + size);
    out += (method === 8 ? inflateRawSync(raw) : raw).toString('utf8');
    at = from + size;
  }
  return out;
}
const PRIVATE = ['PRIVATE-', 'For the firm only', 'Internal copy'];
const flat = (s: string) => s.replace(/\s+/g, ' ');

describe('the files of a firm', () => {
  const client = fixture('client-2');
  const incomplete = fixture('incomplete');
  const internal = fixture('internal-3');

  it.each([
    ['client-2', client],
    ['incomplete', incomplete],
    ['internal-3', internal],
  ])('writes every line and total of %s to Excel as the document has them', (name, file) => {
    const rows = readXlsx(excel(name, file)).rows;
    const at = rows.findIndex((r) => r[1] === 'Item');
    const lines = rows.slice(at + 1).filter((r) => r[3]);
    const want = file.quote.rooms.flatMap((r) => r.lines);
    expect(lines).toHaveLength(want.length);
    want.forEach((l, i) => {
      const got = lines[i]!;
      expect(got[1]!.replace(/^'/, '')).toBe(l.label);
      expect(Number(got[3])).toBe(l.quantity);
      expect(got[4]).toBe(unitWords(l.unit));
      // A line without a rate says so and shows no price, not a zero.
      const needed = file.marks.some(
        (m) => m.line_id === l.line_id && m.marks.includes('rate_needed'),
      );
      expect(needed).toBe(l.rate.paise === 0);
      if (needed) return expect([got[5], got[7], got[9]]).toEqual(['', '', 'Rate needed']);
      expect(Math.round(Number(got[5]) * 100)).toBe(l.rate.paise);
      expect(Math.round(Number(got[7]) * 100)).toBe(l.amount.paise);
    });
    const total = rows.find((r) => r[0] === 'Total')!;
    expect(Math.round(Number(total[7]) * 100)).toBe(file.quote.totals.total.paise);
  });

  it.each([
    ['client-2', client],
    ['incomplete', incomplete],
  ])('draws every line and the total of %s in the PDF', async (name, file) => {
    const { texts, bytes, pageCount } = await pdf(name, file);
    const all = flat(texts.join('\n'));
    for (const l of file.quote.rooms.flatMap((r) => r.lines)) {
      expect(all).toContain(flat(l.label));
      expect(all).toContain(
        l.rate.paise === 0
          ? flat(`${l.label} ${l.quantity} ${unitWords(l.unit)} Rate needed -`)
          : flat(l.amount.display),
      );
    }
    expect(all).toContain(flat(file.quote.totals.total.display));
    expect(all).toContain(file.content_hash.slice(0, 12));
    expect(pageCount).toBeGreaterThan(2);
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(pageCount);
  });

  it('shows a price that went down with its minus', () => {
    const difference = { paise: -40_026, display: '' };
    const bytes = firmXlsx({ ...client, change: { ...client.change!, difference } });
    expect(parts(bytes)).toContain('<v>-400.26</v>');
  });

  it('keeps a text that looks like a formula as text', () => {
    const bytes = excel('client-2', client);
    expect(parts(bytes)).not.toContain('<f>');
    expect(parts(bytes)).toContain("'=SUM(A1:A9)*2");
  });

  it('keeps what is only for the firm out of both client files', async () => {
    const read = [
      parts(excel('client-2', client)),
      parts(excel('incomplete', incomplete)),
      (await pdf('client-2', client)).texts.join('\n'),
      (await pdf('incomplete', incomplete)).texts.join('\n'),
    ];
    for (const text of read) for (const p of PRIVATE) expect(text).not.toContain(p);
    expect(parts(excel('internal-3', internal))).toContain('PRIVATE-LINE-NOTE');
  });

  it('says in both files what is missing, estimated and an example', async () => {
    const [a, b] = client.quote.rooms.flatMap((r) => r.lines);
    const marked: FirmFile = {
      ...client,
      marks: [
        { line_id: a!.line_id, marks: ['estimated'] },
        { line_id: b!.line_id, marks: ['example_rate'] },
      ],
    };
    const text = parts(excel('marked', marked));
    const drawn = flat((await pdf('marked', marked)).texts.join('\n'));
    for (const m of ['estimated', 'example_rate'] as const) {
      expect(text).toContain(FIRM_FILE_MARK_TEXT[m]);
      expect(drawn).toContain(FIRM_FILE_MARK_TEXT[m]);
    }
    expect(marksOf(marked).size).toBe(2);
    const missing = parts(excel('incomplete', incomplete));
    const page = flat((await pdf('incomplete', incomplete)).texts.join('\n'));
    for (const m of [...incomplete.missing, 'incomplete.']) {
      expect(missing).toContain(m);
      expect(page).toContain(m);
    }
  });
});

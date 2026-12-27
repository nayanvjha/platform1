import { describe, expect, it } from 'vitest';
import { CsvError, isFormulaCell, parseCsv, readCsvFile } from './csv';

describe('parseCsv (DS-032)', () => {
  it('reads plain rows with LF and CRLF', () => {
    expect(parseCsv('a,b\n1,2\n').rows).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
    expect(parseCsv('a,b\r\n1,2\r\n3,4').rows).toEqual([
      ['a', 'b'],
      ['1', '2'],
      ['3', '4'],
    ]);
  });

  it('handles quotes, escaped quotes, commas and newlines inside quotes', () => {
    const r = parseCsv('name,note\n"Bed, queen","He said ""hi"""\n"two\nlines",x');
    expect(r.rows).toEqual([
      ['name', 'note'],
      ['Bed, queen', 'He said "hi"'],
      ['two\nlines', 'x'],
    ]);
    expect(r.lines).toEqual([1, 2, 3]);
  });

  it('keeps empty cells and ragged rows as they are', () => {
    expect(parseCsv('a,,c\n1\n,,\n').rows).toEqual([['a', '', 'c'], ['1'], ['', '', '']]);
    // A line holding only an empty quoted cell is a blank line.
    expect(parseCsv('""').rows).toEqual([]);
  });

  it('drops a byte-order mark and blank lines', () => {
    expect(parseCsv('﻿a,b\n\n1,2\n\n').rows).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
  });

  it('caps the rows', () => {
    expect(() => parseCsv('a\nb\nc', { maxRows: 2 })).toThrow(CsvError);
    expect(parseCsv('a\nb', { maxRows: 2 }).rows).toHaveLength(2);
  });

  it('refuses an unclosed or stray quote', () => {
    expect(() => parseCsv('a,"b\n1,2')).toThrow(/never closed/);
    expect(() => parseCsv('a,b"c"')).toThrow(/inside a cell/);
    expect(() => parseCsv('"a"b')).toThrow(/closing quote/);
  });

  it('spots formula cells', () => {
    for (const v of ['=SUM(A1)', '+1', '-2', '@x']) expect(isFormulaCell(v)).toBe(true);
    for (const v of ['Bed', '1200', '']) expect(isFormulaCell(v)).toBe(false);
  });
});

describe('readCsvFile', () => {
  const rows = [
    ['Item', 'Rate'],
    ['Shutter, "gloss"', '1,250'],
    ['Loft', '55,50'],
  ];
  const text = (sep: string) =>
    rows.map((r) => r.map((c) => `"${c.replace(/"/g, '""')}"`).join(sep)).join('\r\n');
  it.each([',', ';', '\t'])('finds the separator %j', (sep) => {
    expect(readCsvFile(new TextEncoder().encode(text(sep))).rows).toEqual(rows);
  });
  it('reads UTF-16, a byte-order mark and an old Windows file', () => {
    const wide = new Uint8Array(Buffer.from(`\ufeff${text('\t')}`, 'utf16le'));
    expect(readCsvFile(wide).rows).toEqual(rows);
    expect(readCsvFile(new TextEncoder().encode(`\ufeff${text(',')}`)).rows).toEqual(rows);
    expect(readCsvFile(new Uint8Array([0x46, 0x74, 0xb2, 0x2c, 0x31])).rows).toEqual([
      ['Ft²', '1'],
    ]);
  });
  it('is not misled by commas in names and amounts, or by a quote mark in a cell', () => {
    const lines = ['Rates, 2026', 'Item\tRate', 'Loft, 12 mm, gloss\t1,25,000', '""""\t2,500'];
    expect(readCsvFile(new TextEncoder().encode(lines.join('\n'))).rows).toEqual([
      ['Rates, 2026'],
      ['Item', 'Rate'],
      ['Loft, 12 mm, gloss', '1,25,000'],
      ['"', '2,500'],
    ]);
  });
});

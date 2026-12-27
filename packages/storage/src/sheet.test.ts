import { deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import {
  readJsonFeed,
  readMarkedSheet,
  readSheet,
  readXlsx,
  SheetError,
  sheetFormat,
} from './sheet';

/** A minimal .xlsx: a zip (no CRC, which the reader does not need) of the given parts. */
function zip(parts: Record<string, string>, store = false): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(parts)) {
    const raw = Buffer.from(text, 'utf8');
    const data = store ? raw : deflateRawSync(raw);
    const nameBuf = Buffer.from(name, 'utf8');
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(store ? 0 : 8, 8);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(store ? 0 : 8, 10);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, nameBuf, data);
    centrals.push(central, nameBuf);
    offset += local.length + nameBuf.length + data.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(parts).length, 8);
  end.writeUInt16LE(Object.keys(parts).length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}

const WORKBOOK = `<?xml version="1.0"?><workbook xmlns:r="r"><sheets>
  <sheet name="Products" sheetId="1" r:id="rId7"/></sheets></workbook>`;
const RELS = `<Relationships><Relationship Id="rId7" Type="ws" Target="worksheets/products.xml"/></Relationships>`;
const SST = `<sst><si><t>Brand</t></si><si><t>Name</t></si><si><r><t>Fixture </t></r><r><t xml:space="preserve">Woods &amp; Co</t></r></si></sst>`;
const SHEET = `<worksheet><sheetData>
  <row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="inlineStr"><is><t>Width (cm)</t></is></c></row>
  <row r="2"><c r="A2" t="s"><v>2</v></c><c r="C2"><f>SUM(1,1)</f><v>180</v></c></row>
  <row r="3"/>
  <row r="4"><c r="B4" t="str"><v>Queen bed &lt;teak&gt;</v></c></row>
</sheetData></worksheet>`;

describe('readXlsx (EC-005)', () => {
  it('reads the first sheet through the workbook relationship, shared and inline text', () => {
    const file = zip({
      'xl/workbook.xml': WORKBOOK,
      'xl/_rels/workbook.xml.rels': RELS,
      'xl/sharedStrings.xml': SST,
      'xl/worksheets/products.xml': SHEET,
    });
    expect(readXlsx(file)).toEqual({
      rows: [
        ['Brand', 'Name', 'Width (cm)'],
        ['Fixture Woods & Co', '', '180'],
        ['', 'Queen bed <teak>'],
      ],
      lines: [1, 2, 4],
    });
    expect(
      readXlsx(zip({ 'xl/worksheets/sheet1.xml': SHEET, 'xl/sharedStrings.xml': SST }, true))
        .rows[0],
    ).toEqual(['Brand', 'Name', 'Width (cm)']);
  });

  it('refuses a damaged file, a missing sheet and too many rows', () => {
    expect(() => readXlsx(Buffer.from('PK\u0003\u0004 not really a zip'))).toThrow(SheetError);
    expect(() => readXlsx(zip({ 'docProps/app.xml': '<x/>' }))).toThrow(/no sheet/);
    expect(() =>
      readXlsx(zip({ 'xl/worksheets/sheet1.xml': SHEET, 'xl/sharedStrings.xml': SST }), {
        maxRows: 2,
      }),
    ).toThrow(/more than 1 rows/);
  });
});

describe('formats', () => {
  it('tells the format by the first bytes and the name', () => {
    expect(sheetFormat('a.xlsx', zip({ a: 'b' }))).toBe('xlsx');
    expect(sheetFormat('a.csv', zip({ a: 'b' }))).toBeNull();
    expect(sheetFormat('a.csv', Buffer.from('Brand,Name\n'))).toBe('csv');
    expect(sheetFormat('feed.json', Buffer.from('[{"a":1}]'))).toBe('json');
    expect(sheetFormat('a.exe', Buffer.from([0x4d, 0x5a, 0, 0]))).toBeNull();
  });

  it('reads a JSON feed as rows, nested values as text or empty', () => {
    expect(
      readJsonFeed(
        JSON.stringify({
          products: [
            { brand: 'A', images: ['x', 'y'] },
            { name: 'N', o: { p: 1 } },
          ],
        }),
      ),
    ).toEqual({
      rows: [
        ['brand', 'images', 'name', 'o'],
        ['A', 'x y', '', ''],
        ['', '', 'N', ''],
      ],
      lines: [1, 2, 3],
    });
    expect(() => readJsonFeed('{"a":1}')).toThrow(/list of products/);
  });

  it('refuses a file with only a header', () => {
    const parseCsv = (t: string) => ({
      rows: t
        .split('\n')
        .filter(Boolean)
        .map((l) => l.split(',')),
      lines: [1],
    });
    expect(() => readSheet('csv', Buffer.from('Brand,Name\n'), { maxRows: 10, parseCsv })).toThrow(
      /no rows/,
    );
  });
});

describe('readMarkedSheet', () => {
  const book = (sheets: string) => `<workbook xmlns:r="r"><sheets>${sheets}</sheets></workbook>`;
  const rel = (id: string, to: string) =>
    `<Relationship Id="${id}" Target="worksheets/${to}.xml"/>`;
  const STYLES = `<styleSheet><numFmts><numFmt numFmtId="170" formatCode="[$₹-4009] #,##0.00"/>
    <numFmt numFmtId="171" formatCode="[$$-409]#,##0"/><numFmt numFmtId="172" formatCode="dd/mm/yy"/>
    <numFmt numFmtId="173" formatCode="#,##0&quot; per day&quot;"/></numFmts>
    <fonts><font/><font><strike/></font><font><strike val="0"/></font></fonts>
    <cellXfs><xf numFmtId="0" fontId="0"/><xf numFmtId="170" fontId="1"/><xf numFmtId="171" fontId="2"/>
    <xf numFmtId="172"/><xf numFmtId="10"/><xf numFmtId="173"/></cellXfs></styleSheet>`;
  const ROWS = `<worksheet><cols><col min="4" max="5" hidden="1"/></cols><sheetData>
    <row r="1"><c r="A1" t="inlineStr"><is><t>Item</t></is></c></row>
    <row r="3" hidden="1"><c r="A3" t="inlineStr"><is><t>Shutter</t></is></c>
      <c r="B3" s="1"><v>1250</v></c><c r="C3" s="2"><v>45</v></c><c r="D3" s="3"><v>46023</v></c>
      <c r="E3" s="4"><v>0.18</v></c><c r="F3" s="5"><f>5*250</f><v>1250</v></c></row>
    <row r="4"><c r="B4" t="e"><v>#REF!</v></c><c r="C4"><f>1+1</f></c></row>
    <row r="5"/></sheetData><mergeCells><mergeCell ref="A3:A4"/><mergeCell ref="A1:C1"/></mergeCells></worksheet>`;
  const parts = {
    'xl/workbook.xml': book(
      '<sheet name="Old" state="hidden" r:id="a"/><sheet name="Rates" r:id="b"/>',
    ),
    'xl/_rels/workbook.xml.rels': `<Relationships>${rel('a', 'old')}${rel('b', 'rates')}</Relationships>`,
    'xl/styles.xml': STYLES,
    'xl/worksheets/old.xml': SHEET,
    'xl/worksheets/rates.xml': ROWS,
  };
  const opts = { maxRows: 10, maxColumns: 10 };

  it('opens the first sheet that can be seen, with the marks of each cell', () => {
    const got = readMarkedSheet(zip(parts), opts);
    expect(got.sheets).toEqual([
      { name: 'Old', hidden: true },
      { name: 'Rates', hidden: false },
    ]);
    expect(got.hidden_columns).toEqual([3, 4]);
    expect(got.rows).toEqual([
      { line: 1, hidden: false, cells: [{ text: 'Item' }] },
      {
        line: 3,
        hidden: true,
        cells: [
          { text: 'Shutter', merged: 'Shutter' },
          { text: '1250', number: true, struck: true },
          { text: '45', number: true, foreign: true },
          { text: '46023', number: true, date: true },
          { text: '0.18', number: true, percent: true },
          { text: '1250', number: true, formula: true, shown_as: 'per day' },
        ],
      },
      {
        line: 4,
        hidden: false,
        cells: [
          { text: '', merged: 'Shutter' },
          { text: '#REF!', error: true },
        ],
      },
    ]);
    expect(readMarkedSheet(zip(parts), { ...opts, sheet: 0 }).rows).toHaveLength(3);
  });

  it('says what a number format shows beside, or in place of, the number', () => {
    const shown = (code: string) => {
      const esc = code.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/>/g, '&gt;');
      const styles = `<styleSheet><numFmts><numFmt numFmtId="170" formatCode="${esc}"/></numFmts>
        <cellXfs><xf numFmtId="0"/><xf numFmtId="170"/></cellXfs></styleSheet>`;
      const got = readMarkedSheet(zip({ ...parts, 'xl/styles.xml': styles }), opts);
      return got.rows[1]!.cells[1]!.shown_as ?? null;
    };
    for (const plain of [
      '"₹"#,##0.00',
      '[$₹-4009]\\ #,##0.00',
      '_-* #,##0.00_-;-* #,##0.00_-;_-* "-"??_-;_-@_-',
      '[>=10000000]##\\,##\\,##\\,##0;[>=100000]##\\,##\\,##0;##,##0',
      '"Rs. "0"/-"',
      '#,##0;[Red]-#,##0',
      '#,##0;"minus "#,##0',
    ])
      expect(shown(plain), plain).toBeNull();
    expect(shown('0" per box"')).toBe('per box');
    expect(shown('General" doz"')).toBe('doz');
    expect(shown('0"*"')).toBe('*');
    expect(shown('0.0,"k"')).toBe('thousands');
    expect(shown(';;')).toBe('nothing');
    expect(shown('"see note"')).toBe('nothing');
  });

  it('a row or column of no size is as good as hidden', () => {
    const thin = ROWS.replace('hidden="1"/></cols>', 'width="0"/></cols>').replace(
      '<row r="4">',
      '<row r="4" ht="0" customHeight="1">',
    );
    const got = readMarkedSheet(zip({ ...parts, 'xl/worksheets/rates.xml': thin }), opts);
    expect(got.hidden_columns).toEqual([3, 4]);
    expect(got.rows.map((r) => r.hidden)).toEqual([false, true, true]);
  });

  it('keeps comments, and marks text written in the colour of its background', () => {
    const cell = (ref: string, s: number) => `<c r="${ref}" s="${s}"><v>90</v></c>`;
    const got = readMarkedSheet(
      zip({
        'xl/workbook.xml': book('<sheet name="Rates" r:id="a"/>'),
        'xl/_rels/workbook.xml.rels': rel('a', 'rates'),
        'xl/worksheets/rates.xml': `<sheetData><row r="1">${[0, 1, 2, 3].map((s) => cell(`${'ABCD'[s]}1`, s)).join('')}</row></sheetData>`,
        'xl/worksheets/_rels/rates.xml.rels':
          '<Relationships><Relationship Id="c" Type="http://x/relationships/comments" Target="../comments1.xml"/></Relationships>',
        'xl/comments1.xml':
          '<comments><commentList><comment ref="B1"><text><r><t>ask </t></r><r><t>first</t></r></text></comment></commentList></comments>',
        'xl/styles.xml': `<styleSheet><fonts><font><color theme="1"/></font><font><color rgb="FFFFFFFF"/></font><font><color theme="0"/></font></fonts>
          <fills><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="solid"><fgColor theme="4"/></patternFill></fill></fills>
          <cellXfs><xf fontId="0" fillId="0"/><xf fontId="1" fillId="0"/><xf fontId="2" fillId="0"/><xf fontId="2" fillId="1"/></cellXfs></styleSheet>`,
      }),
      opts,
    ).rows[0]!.cells;
    expect(got.map((c) => c.unseen ?? false)).toEqual([false, true, true, false]);
    expect(got.map((c) => c.comment)).toEqual([undefined, 'ask first', undefined, undefined]);
  });

  it('says so when a sheet is too long, too wide, missing or unpacks to too much', () => {
    const read = (more: Record<string, string>, o = {}) =>
      readMarkedSheet(zip({ ...parts, ...more }), { ...opts, ...o });
    expect(() => read({}, { maxRows: 2 })).toThrow(/more than 2 rows/);
    expect(() => read({}, { maxColumns: 5 })).toThrow(/more than 5 columns/);
    expect(() => read({}, { sheet: 4 })).toThrow(/no such sheet/);
    expect(() => read({ 'xl/styles.xml': ' '.repeat(20_000_000) })).toThrow(SheetError);
    const started = Date.now();
    expect(() =>
      read({ 'xl/worksheets/rates.xml': `<sheetData>${'<row><c><v>'.repeat(500_000)}` }),
    ).toThrow(/damaged/);
    expect(Date.now() - started).toBeLessThan(2_000);
    expect(() => read({ 'xl/styles.xml': '<!DOCTYPE x [<!ENTITY a "b">]><styleSheet/>' })).toThrow(
      SheetError,
    );
  });
});

/**
 * DS-032 task 8 (D-DS-306, REVIEW): a small RFC 4180 CSV reader for the staff catalogue import.
 * No dependency: quoted fields, doubled quotes inside quotes, CRLF and LF line ends, a leading
 * byte-order mark, and a row cap. Every cell is text; nothing is evaluated. An unclosed quote is
 * an error, not a guess.
 *
 * CSV: a spreadsheet saved as plain text, one row per line, cells separated by commas.
 */
export interface CsvResult {
  /** Every row, header included, as cells. Blank lines are skipped. */
  rows: string[][];
  /** 1-based line number where each row starts (for error messages). */
  lines: number[];
}

export class CsvError extends Error {
  constructor(
    readonly code: 'UNCLOSED_QUOTE' | 'TOO_MANY_ROWS' | 'BAD_QUOTE',
    readonly line: number,
    message: string,
  ) {
    super(message);
    this.name = 'CsvError';
  }
}

export function parseCsv(
  text: string,
  opts: { maxRows?: number; separator?: ',' | ';' | '\t' } = {},
): CsvResult {
  const separator = opts.separator ?? ',';
  const max = opts.maxRows ?? Number.POSITIVE_INFINITY;
  const s = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const rows: string[][] = [];
  const lines: number[] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  let wasQuoted = false;
  let line = 1;
  let rowLine = 1;
  const endCell = () => {
    row.push(cell);
    cell = '';
    wasQuoted = false;
  };
  const endRow = () => {
    endCell();
    const blank = row.length === 1 && row[0] === '';
    if (!blank) {
      if (rows.length >= max)
        throw new CsvError('TOO_MANY_ROWS', rowLine, `The file has more than ${max} rows.`);
      rows.push(row);
      lines.push(rowLine);
    }
    row = [];
  };
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]!;
    if (quoted) {
      if (ch === '"') {
        if (s[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else {
        if (ch === '\n') line++;
        cell += ch;
      }
      continue;
    }
    if (ch === '"') {
      if (cell !== '' || wasQuoted)
        throw new CsvError('BAD_QUOTE', line, `A quote appears inside a cell on line ${line}.`);
      quoted = true;
      wasQuoted = true;
    } else if (ch === separator) endCell();
    else if (ch === '\r' && s[i + 1] === '\n') {
      // CRLF: the LF ends the row.
    } else if (ch === '\n' || ch === '\r') {
      endRow();
      line++;
      rowLine = line;
    } else {
      if (wasQuoted)
        throw new CsvError('BAD_QUOTE', line, `Text follows a closing quote on line ${line}.`);
      cell += ch;
    }
  }
  if (quoted)
    throw new CsvError(
      'UNCLOSED_QUOTE',
      rowLine,
      `A quote opened on line ${rowLine} is never closed.`,
    );
  if (cell !== '' || row.length > 0 || wasQuoted) endRow();
  return { rows, lines };
}

/**
 * True when a text cell would run as a formula if the file were opened in a spreadsheet
 * (DS-032 section 11): it starts with `=`, `+`, `-` or `@`. The import refuses such cells in text
 * columns (D-DS-307) rather than rewriting them.
 */
export function isFormulaCell(value: string): boolean {
  return /^[=+\-@]/.test(value);
}

/**
 * A CSV file as saved by Excel, LibreOffice or Google Sheets. The byte-order mark, or whether
 * the bytes are valid UTF-8, says how it was written; the separator is the
 * one that cuts the most lines near the top into the same number of cells. Throws `CsvError` as `parseCsv` does.
 */
export function readCsvFile(bytes: Uint8Array, opts: { maxRows?: number } = {}): CsvResult {
  const wide = bytes[0] === 0xff && bytes[1] === 0xfe;
  const wideBig = bytes[0] === 0xfe && bytes[1] === 0xff;
  let text: string;
  if (wide || wideBig) text = new TextDecoder(wide ? 'utf-16le' : 'utf-16be').decode(bytes);
  else
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
      text = new TextDecoder('windows-1252').decode(bytes);
    }
  const head = text.split(/\r\n|\n|\r/, 60).filter((l) => l.trim());
  const count = (sep: string) => {
    const cuts = new Map<number, number>();
    for (const l of head) {
      const n = l.replace(/"[^"]*"/g, '').split(sep).length - 1;
      if (n > 0) cuts.set(n, (cuts.get(n) ?? 0) + 1);
    }
    return Math.max(0, ...cuts.values());
  };
  // Names and amounts hold commas, so at a tie a tab or a semicolon is the separator.
  const [separator] = (['\t', ';', ','] as const)
    .map((s) => [s, count(s)] as const)
    .reduce((a, b) => (b[1] > a[1] ? b : a));
  return parseCsv(text, { ...opts, separator });
}

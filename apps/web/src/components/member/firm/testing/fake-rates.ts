import type {
  FirmRateBook,
  FirmRateBookSummary,
  RateFileCheck,
  RateFileCheckBody,
  RateFileRead,
} from '@tatva/contracts';
import { readCsvFile } from '@tatva/core';
import type { MemberResult } from '@/lib/member-api';
import { recordedService } from '../../../../../../../packages/core/testing/recorded-service';
import type { RatesApi } from '../rates-api';

/** The row reader's own answers, given before (packages/core/testing/recorded-service.ts). */
export const reader = recordedService(`${import.meta.dirname}/rate-files.json.gz`);

/**
 * A stand-in for the firm's rate routes, for unit tests only. It reads only CSV.
 */
const TODAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
const no = (
  status: number,
  code: string,
  reason: string,
): Extract<MemberResult<never>, { ok: false }> => ({
  ok: false,
  status,
  code,
  details: { reason },
});
const ok = <T>(data: T): MemberResult<T> => ({ ok: true, status: 200, data });
const uuid = (book: number, row: number) =>
  `66666666-6666-4666-8666-${String(book).padStart(4, '0')}${String(row).padStart(8, '0')}`;

export function fakeRates() {
  const books: (Omit<FirmRateBook, 'state'> & {
    withdrawn: boolean;
    sha: string;
    keys: string[];
  })[] = [];
  const asked: RateFileCheckBody[] = [];
  let lastKeys: RateFileRead['keys'] = [];
  const inUse = () => books.findLast((b) => !b.withdrawn && b.starts_on <= TODAY);
  const full = (b: (typeof books)[number]): FirmRateBook => {
    const { withdrawn, sha: _sha, keys: _keys, ...rest } = b;
    const state = withdrawn
      ? 'withdrawn'
      : b.starts_on > TODAY
        ? 'not_started'
        : inUse() !== b
          ? 'replaced'
          : b.ends_on < TODAY
            ? 'ended'
            : 'in_use';
    return { ...rest, state };
  };
  const summaries = (): FirmRateBookSummary[] =>
    books
      .map((b) => {
        const { rows: _rows, ...s } = full(b);
        return s;
      })
      .reverse();
  const find = (v: number) => books.find((b) => b.version === v);
  const check = async (body: RateFileCheckBody): Promise<MemberResult<RateFileCheck>> => {
    asked.push(body);
    if (!/\.csv$/i.test(body.file_name)) return no(422, 'FIRM_RATE_FILE', 'format');
    const bytes = Uint8Array.from(atob(body.file_base64), (c) => c.charCodeAt(0));
    const { rows, lines } = readCsvFile(bytes, { maxRows: 2_000 });
    const sha256 = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))]
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    const answer = await reader.ask(
      '/v1/rates',
      JSON.stringify({
        do: 'check',
        sheet: {
          hidden_columns: [],
          rows: rows.map((r, i) => ({
            line: lines[i]!,
            hidden: false,
            cells: r.map((text) => ({ text })),
          })),
        },
        header_row: body.header_row,
        columns: body.columns,
        defaults: body.defaults,
        decisions: body.decisions,
        previous: (inUse()?.keys ?? []).map((k, i) => [k, inUse()!.rows[i]!.rate_paise]),
      }),
    );
    const { keys, ...result } = JSON.parse(answer.body) as RateFileRead;
    lastKeys = keys;
    return ok({
      file_name: body.file_name,
      sha256,
      sheets: [{ name: 'CSV file', hidden: false }],
      sheet: 0,
      ...result,
      same_file_version: books.findLast((b) => b.sha === sha256)?.version ?? null,
      latest_version: books.at(-1)?.version ?? null,
    });
  };
  const api: RatesApi = {
    list: () => Promise.resolve(ok({ data: summaries() })),
    check,
    create: async ({ name, city, starts_on, ends_on, expect, ...file }) => {
      const r = await check(file);
      if (!r.ok) return r;
      const c = r.data;
      if (c.counts.ready !== expect.ready || c.latest_version !== expect.latest_version)
        return no(409, 'PROJECT_STATE', 'check_again');
      const version = books.length + 1;
      const rows = c.rows.flatMap((x) =>
        x.state === 'ready'
          ? {
              id: uuid(version, x.row),
              row: x.row,
              name: x.name,
              category: x.category,
              spec: x.spec,
              unit: x.unit!,
              stated_paise: x.stated_paise!,
              gst_included: x.gst_included!,
              rate_paise: x.rate_paise!,
              tax_treatment: x.tax_treatment,
              tax_rate_percent: x.tax_rate_percent,
            }
          : [],
      );
      const book = {
        version,
        name,
        city,
        starts_on,
        ends_on,
        file_name: file.file_name,
        rates: rows.length,
        left_out: c.rows.length - rows.length,
        made_by: 'You',
        made_at: `${TODAY}T06:00:00.000Z`,
        rows,
        withdrawn: false,
        sha: c.sha256,
        keys: c.rows.flatMap((x, i) => (x.state === 'ready' ? lastKeys[i]! : [])),
      };
      books.push(book);
      return ok(full(book));
    },
    get: (v) => {
      const b = find(v);
      return Promise.resolve(b ? ok(full(b)) : no(404, 'NOT_FOUND', ''));
    },
    export: (v) => Promise.resolve(ok({ file_name: `rates-version-${v}.csv`, csv: '' })),
    withdraw: (v) => {
      find(v)!.withdrawn = true;
      return Promise.resolve(ok({ data: summaries() }));
    },
    // The quote needs the app itself.
    reprice: () => Promise.resolve(no(404, 'NOT_FOUND', '')),
    quoteRates: () => Promise.resolve(no(404, 'NOT_FOUND', '')),
  };
  return { api, asked, books };
}

/** A made-up file with some of the faults real files have. */
export const EXAMPLE_CSV = [
  'Item,Group,Material,Unit,Rate,GST %,GST included',
  'Wardrobe with hinged doors,Wardrobe,BWP ply and laminate,sq ft,"1,450",18,no',
  'Wardrobe with sliding doors,Wardrobe,BWP ply and laminate,sq ft,"1,700",18,no',
  'Loft over a wardrobe,Wardrobe,BWP ply and laminate,sq ft,1298,18,yes',
  'Soft-close hinge,Hardware,,nos,160,18,no',
  'Drawer unit,Wardrobe,Three drawers,nos,on request,18,no',
  'Edge band,Material,2 mm,mtr,28,18,no',
  'Handle,Hardware,Brass,dozen,2400,18,no',
  'Profile light,Hardware,,running ft,350-450,18,no',
  'Total,,,,9999,,',
].join('\r\n');

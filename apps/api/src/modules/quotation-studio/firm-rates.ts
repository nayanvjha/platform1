import type { FirmRateBookState, QuotationUnit, TaxTreatment } from '@tatva/contracts';
import { sql } from 'drizzle-orm';
import { todayIst, type Runner } from './priced';

/**
 * A firm's confirmed rate versions, read in one place for the rates screen and for its
 * quotes. Always by the firm's id, inside the firm's own row scope.
 */
export interface FirmBookRow {
  id: string;
  version: number;
  name: string;
  city: string | null;
  starts_on: string;
  ends_on: string;
  file_name: string;
  file_sha256: string;
  rates: number;
  left_out: number;
  made_by: string | null;
  created_at: string | Date;
  withdrawn: boolean;
}

export interface FirmRowRow {
  id: string;
  book_id: string;
  row_no: number;
  item_key: string;
  name: string;
  category: string;
  spec: string;
  unit: QuotationUnit;
  stated_paise: string | number;
  gst_included: boolean;
  rate_paise: string | number;
  tax_treatment: TaxTreatment;
  tax_rate_percent: string | number | null;
}

/** Newest first. */
export const firmBooks = async (run: Runner, firmId: string) =>
  (await run.execute(sql`
    SELECT b.id, b.version, b.name, b.city, b.starts_on::text AS starts_on, b.ends_on::text AS ends_on,
           b.file_name, b.file_sha256, b.left_out, u.name AS made_by, b.created_at,
           b.withdrawn_at IS NOT NULL AS withdrawn,
           (SELECT count(*)::int FROM firm_rate_rows r WHERE r.book_id = b.id) AS rates
      FROM firm_rate_books b LEFT JOIN users u ON u.id = b.created_by_user_id
     WHERE b.firm_id = ${firmId} ORDER BY b.version DESC`)) as FirmBookRow[];

/**
 * The one version new quotes use: the newest that has started and is not withdrawn. When its last
 * day has passed there is no falling back to an older one: its rates are "Rate needed".
 */
export const bookInUse = <B extends Pick<FirmBookRow, 'starts_on' | 'withdrawn' | 'version'>>(
  books: readonly B[],
  today = todayIst(),
): B | null =>
  books
    .filter((b) => !b.withdrawn && b.starts_on <= today)
    .reduce<B | null>((a, b) => (a && a.version > b.version ? a : b), null);

export function bookState(
  book: FirmBookRow,
  books: readonly FirmBookRow[],
  today = todayIst(),
): FirmRateBookState {
  if (book.withdrawn) return 'withdrawn';
  if (book.starts_on > today) return 'not_started';
  if (bookInUse(books, today)?.id !== book.id) return 'replaced';
  return book.ends_on < today ? 'ended' : 'in_use';
}

export const firmBookRows = async (run: Runner, firmId: string, bookId: string) =>
  (await run.execute(sql`
    SELECT r.id, r.book_id, r.row_no, r.item_key, r.name, r.category, r.spec, r.unit, r.stated_paise,
           r.gst_included, r.rate_paise, r.tax_treatment, r.tax_rate_percent
      FROM firm_rate_rows r
     WHERE r.firm_id = ${firmId} AND r.book_id = ${bookId} ORDER BY r.row_no`)) as FirmRowRow[];

export const percentOf = (r: Pick<FirmRowRow, 'tax_rate_percent'>) =>
  r.tax_rate_percent === null ? null : Number(r.tax_rate_percent);

/** The rate as a quote writes it: before GST, or with it when the quote's prices include GST. */
export function quotedRate(r: FirmRowRow, gstMode: string | null): number {
  const rate = Number(r.rate_paise);
  if (gstMode !== 'inclusive') return rate;
  if (r.gst_included) return Number(r.stated_paise);
  // Hundredths of a percent, so the sum stays in whole numbers.
  const bp = BigInt(Math.round((percentOf(r) ?? 0) * 100));
  return Number((BigInt(rate) * (10_000n + bp) + 5_000n) / 10_000n);
}

/** The version in use and its rows, or null. `ended` rows may be named but not quoted. */
export async function firmRatesNow(run: Runner, firmId: string) {
  const today = todayIst();
  const book = bookInUse(await firmBooks(run, firmId), today);
  if (!book) return null;
  return { book, ended: book.ends_on < today, rows: await firmBookRows(run, firmId, book.id) };
}

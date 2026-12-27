import { createHash } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import {
  RATE_FILE_MAX_BYTES,
  RATE_FILE_MAX_COLUMNS,
  RATE_FILE_MAX_ROWS,
  type FirmQuoteRates,
  type FirmRateBook,
  type FirmRateBookCreate,
  type FirmRateBookList,
  type FirmRateBookSummary,
  type FirmRateExport,
  type FirmRateRow,
  type RateFileCheck,
  type RateFileCheckBody,
  type RateFileRead,
} from '@tatva/contracts';
import { CsvError, readCsvFile } from '@tatva/core';
import type { DbHandle } from '@tatva/db';
import { readMarkedSheet, sheetFormat, SheetError, type MarkedSheet } from '@tatva/storage';
import { sql } from 'drizzle-orm';
import type { UserActor } from '../../common/access/current-user.decorator';
import { AuditService } from '../../common/audit/audit.service';
import { ApiError } from '../../common/errors/api-error';
import { DB } from '../../infra/infra.module';
import {
  bookInUse,
  bookState,
  firmBookRows,
  firmBooks,
  percentOf,
  type FirmBookRow,
  type FirmRowRow,
} from '../quotation-studio/firm-rates';
import { todayIst } from '../quotation-studio/priced';
import { FirmEngineService } from '../intelligence/firm-engine.service';
import { FeatureFlagsService } from '../settings/feature-flags.service';
import { firmAccess, firmJobAccess, type FirmJobRef } from './firm-access';
import { firstName, invalid, rowsOf, screen } from './firms.service';

type Tx = Parameters<Parameters<DbHandle['db']['transaction']>[0]>[0];

const VERSIONS_MAX = 1_000;

const unreadable = (reason: string, message?: string) =>
  new ApiError('FIRM_RATE_FILE', { reason }, message);

/** The sheet with what a reader must not miss. Nothing in the file is run or followed. */
function readFile(name: string, bytes: Buffer, sheet: number | undefined): MarkedSheet {
  const format = sheetFormat(name, bytes);
  if (format !== 'csv' && format !== 'xlsx') throw unreadable('format');
  try {
    if (format === 'xlsx')
      return readMarkedSheet(bytes, {
        sheet,
        maxRows: RATE_FILE_MAX_ROWS,
        maxColumns: RATE_FILE_MAX_COLUMNS,
      });
    const { rows, lines } = readCsvFile(bytes, { maxRows: RATE_FILE_MAX_ROWS });
    if (rows.some((r) => r.length > RATE_FILE_MAX_COLUMNS))
      throw unreadable(
        'too_many_columns',
        `The file has more than ${RATE_FILE_MAX_COLUMNS} columns.`,
      );
    return {
      sheets: [{ name: 'CSV file', hidden: false }],
      hidden_columns: [],
      rows: rows.map((r, i) => ({
        line: lines[i]!,
        hidden: false,
        cells: r.map((text) => ({ text })),
      })),
    };
  } catch (err) {
    if (err instanceof SheetError) throw unreadable(err.reason, err.message);
    if (err instanceof CsvError) throw unreadable(err.code.toLowerCase(), err.message);
    throw err;
  }
}

/**
 * A firm's own rate file, checked, confirmed as a dated version, exported and withdrawn. The
 * file is read again each time and never stored; the same reader answers the check and the yes, and
 * a version is only made from the numbers the person saw. No rate or file name is written to a log
 * or an audit entry.
 */
@Injectable()
export class FirmRatesService {
  constructor(
    @Inject(DB) private readonly handle: DbHandle,
    private readonly flags: FeatureFlagsService,
    private readonly audit: AuditService,
    private readonly engine: FirmEngineService,
  ) {}

  async assertOn(): Promise<void> {
    await this.flags.assertFirms();
    await this.flags.assertOn('lab_firm_rates');
  }

  private async inFirm<T>(
    actor: UserActor,
    firmId: string,
    run: (tx: Tx) => Promise<T>,
    lock = false,
  ): Promise<T> {
    await this.assertOn();
    return this.handle.db.transaction(async (tx) => {
      await firmAccess(tx, actor.userId, firmId, 'price.write', lock);
      return run(tx);
    });
  }

  private log(tx: Tx, actor: UserActor, firmId: string, action: string, after: object) {
    return this.audit.write(tx, {
      actor: { actorType: 'user', actorId: actor.userId },
      action,
      entityType: 'firm',
      entityId: firmId,
      after: { ...after },
    });
  }

  /** The file read against the firm's rates as they are. The engine is asked in no transaction. */
  private async checked(
    actor: UserActor,
    firmId: string,
    body: RateFileCheckBody,
  ): Promise<{ check: RateFileCheck; keys: RateFileRead['keys']; now: string | null }> {
    const bytes = Buffer.from(body.file_base64, 'base64');
    if (bytes.length > RATE_FILE_MAX_BYTES)
      throw new ApiError('FILE_TOO_LARGE', { max_bytes: RATE_FILE_MAX_BYTES, bytes: bytes.length });
    const sheet = readFile(body.file_name, bytes, body.sheet);
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const { books, now, previous } = await this.inFirm(actor, firmId, async (tx) => {
      const books = await firmBooks(tx, firmId);
      const now = bookInUse(books);
      return { books, now, previous: now ? await firmBookRows(tx, firmId, now.id) : [] };
    });
    const { keys, ...result } = await this.engine.rateFile({
      sheet: { rows: sheet.rows, hidden_columns: sheet.hidden_columns },
      header_row: body.header_row,
      columns: body.columns,
      defaults: body.defaults,
      decisions: body.decisions,
      previous: previous.map((r) => [r.item_key, Number(r.rate_paise)]),
    });
    const check = {
      file_name: body.file_name,
      sha256,
      sheets: sheet.sheets,
      sheet: body.sheet ?? 0,
      ...result,
      same_file_version: books.find((b) => b.file_sha256 === sha256)?.version ?? null,
      latest_version: books[0]?.version ?? null,
    };
    return { check, keys, now: now?.id ?? null };
  }

  /** Reads and answers. Nothing is stored. */
  async check(actor: UserActor, firmId: string, body: RateFileCheckBody): Promise<RateFileCheck> {
    return (await this.checked(actor, firmId, body)).check;
  }

  async create(actor: UserActor, firmId: string, body: FirmRateBookCreate): Promise<FirmRateBook> {
    const { name, city, starts_on, ends_on, expect, ...file } = body;
    screen(name, city);
    if (ends_on < todayIst()) throw invalid('$.ends_on', 'already_past');
    const { check, keys, now } = await this.checked(actor, firmId, file);
    return this.inFirm(
      actor,
      firmId,
      async (tx) => {
        const books = await firmBooks(tx, firmId);
        const { ready, ...others } = check.counts;
        const out = others.choice + others.refused + others.left_out;
        // Another version, another file or another answer than the person said yes to.
        if (
          check.sha256 !== expect.sha256 ||
          check.latest_version !== expect.latest_version ||
          // Another version came in, or one was taken back, while the file was read.
          (books[0]?.version ?? null) !== check.latest_version ||
          (bookInUse(books)?.id ?? null) !== now ||
          ready !== expect.ready ||
          out !== expect.out
        )
          throw new ApiError('PROJECT_STATE', { reason: 'check_again' });
        const version = (check.latest_version ?? 0) + 1;
        if (version > VERSIONS_MAX) throw new ApiError('PROJECT_STATE', { reason: 'too_many' });
        const [book] = await rowsOf<{ id: string }>(
          tx,
          sql`INSERT INTO firm_rate_books (firm_id, version, name, city, starts_on, ends_on, file_name,
                                           file_sha256, left_out, created_by_user_id)
              VALUES (${firmId}, ${version}, ${name}, ${city}, ${starts_on}::date, ${ends_on}::date,
                      ${body.file_name}, ${check.sha256}, ${out}, ${actor.userId}) RETURNING id`,
        );
        const rows = check.rows
          .map((r, i) => ({ r, key: keys[i]! }))
          .filter(({ r }) => r.state === 'ready')
          .map(({ r, key }) => ({
            row_no: r.row,
            item_key: key,
            name: r.name,
            category: r.category,
            spec: r.spec,
            unit: r.unit,
            stated_paise: r.stated_paise,
            gst_included: r.gst_included,
            rate_paise: r.rate_paise,
            tax_treatment: r.tax_treatment,
            tax_rate_percent: r.tax_treatment === 'taxable' ? r.tax_rate_percent : null,
          }));
        await tx.execute(sql`
          INSERT INTO firm_rate_rows (book_id, firm_id, row_no, item_key, name, category, spec, unit,
                                      stated_paise, gst_included, rate_paise, tax_treatment,
                                      tax_rate_percent)
          SELECT ${book!.id}, ${firmId}, x.* FROM jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) AS x(
                 row_no int, item_key text, name text, category text, spec text, unit text,
                 stated_paise bigint, gst_included boolean, rate_paise bigint, tax_treatment text,
                 tax_rate_percent numeric)`);
        await this.log(tx, actor, firmId, 'firm.rates_added', { version, rates: ready, out });
        return this.book(tx, firmId, version);
      },
      true,
    );
  }

  private summary(b: FirmBookRow, all: readonly FirmBookRow[]): FirmRateBookSummary {
    return {
      version: Number(b.version),
      name: b.name,
      city: b.city,
      starts_on: b.starts_on,
      ends_on: b.ends_on,
      state: bookState(b, all),
      file_name: b.file_name,
      rates: Number(b.rates),
      left_out: Number(b.left_out),
      made_by: firstName(b.made_by),
      made_at: new Date(b.created_at).toISOString(),
    };
  }

  private row(r: FirmRowRow): FirmRateRow {
    return {
      id: r.id,
      row: Number(r.row_no),
      name: r.name,
      category: r.category,
      spec: r.spec,
      unit: r.unit,
      stated_paise: Number(r.stated_paise),
      gst_included: r.gst_included,
      rate_paise: Number(r.rate_paise),
      tax_treatment: r.tax_treatment,
      tax_rate_percent: percentOf(r),
    };
  }

  private async find(tx: Tx, firmId: string, version: number) {
    const all = await firmBooks(tx, firmId);
    const book = all.find((b) => Number(b.version) === version);
    if (!book) throw new ApiError('NOT_FOUND');
    return { all, book };
  }

  private async book(tx: Tx, firmId: string, version: number): Promise<FirmRateBook> {
    const { all, book } = await this.find(tx, firmId, version);
    const rows = await firmBookRows(tx, firmId, book.id);
    return { ...this.summary(book, all), rows: rows.map((r) => this.row(r)) };
  }

  list(actor: UserActor, firmId: string): Promise<FirmRateBookList> {
    return this.inFirm(actor, firmId, async (tx) => {
      const all = await firmBooks(tx, firmId);
      return { data: all.map((b) => this.summary(b, all)) };
    });
  }

  get(actor: UserActor, firmId: string, version: number): Promise<FirmRateBook> {
    return this.inFirm(actor, firmId, (tx) => this.book(tx, firmId, version));
  }

  async exportCsv(actor: UserActor, firmId: string, version: number): Promise<FirmRateExport> {
    const book = await this.get(actor, firmId, version);
    const csv = await this.engine.rateCsv(book.rows);
    await this.inFirm(actor, firmId, (tx) =>
      this.log(tx, actor, firmId, 'firm.rates_exported', { version }),
    );
    return { file_name: `rates-version-${version}.csv`, csv };
  }

  /** Quotes made with it keep their rates. Saying it twice changes nothing. */
  withdraw(actor: UserActor, firmId: string, version: number): Promise<FirmRateBookList> {
    return this.inFirm(
      actor,
      firmId,
      async (tx) => {
        const { book } = await this.find(tx, firmId, version);
        if (!book.withdrawn) {
          await tx.execute(sql`
            UPDATE firm_rate_books SET withdrawn_at = now(), withdrawn_by_user_id = ${actor.userId}
             WHERE id = ${book.id} AND firm_id = ${firmId}`);
          await this.log(tx, actor, firmId, 'firm.rates_withdrawn', { version });
        }
        const all = await firmBooks(tx, firmId);
        return { data: all.map((b) => this.summary(b, all)) };
      },
      true,
    );
  }

  /** Which rate version each line of a quote came from. For the firm's staff, never its client. */
  async quoteRates(actor: UserActor, ref: FirmJobRef, version: number): Promise<FirmQuoteRates> {
    await this.assertOn();
    return this.handle.db.transaction(async (tx) => {
      const job = await firmJobAccess(tx, actor.userId, ref, 'price.read');
      const lines = await rowsOf<{ book_id: string | null; rate_paise: string | null }>(
        tx,
        sql`SELECT r.book_id, l.rate_paise FROM project_estimates e
              LEFT JOIN project_estimate_lines l ON l.project_id = e.project_id AND l.version = e.version
              LEFT JOIN firm_rate_rows r ON r.id = l.rate_item_id AND r.firm_id = ${job.firm_id}
             WHERE e.project_id = ${job.id} AND e.version = ${version}`,
      );
      if (lines.length === 0) throw new ApiError('NOT_FOUND');
      const today = todayIst();
      const all = await firmBooks(tx, job.firm_id);
      const rated = lines.filter((l) => l.rate_paise !== null);
      const now = bookInUse(all, today);
      return {
        books: all.flatMap((b) => {
          const n = rated.filter((l) => l.book_id === b.id && Number(l.rate_paise) > 0).length;
          return n === 0
            ? []
            : {
                version: Number(b.version),
                name: b.name,
                ends_on: b.ends_on,
                ended: b.ends_on < today,
                withdrawn: b.withdrawn,
                lines: n,
              };
        }),
        in_use: now && now.ends_on >= today ? Number(now.version) : null,
        typed: rated.filter((l) => l.book_id === null && Number(l.rate_paise) > 0).length,
        needed: rated.filter((l) => Number(l.rate_paise) === 0).length,
      };
    });
  }
}

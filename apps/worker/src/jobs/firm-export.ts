import { createHash } from 'node:crypto';
import { extname } from 'node:path';
import { FIRM_DATA, firmRows } from '@tatva/db';
import { csvCell, zipStored } from '@tatva/design';
import { FIRM_EXPORT_PREFIX, type Storage } from '@tatva/storage';
import type { Sql } from 'postgres';

/**
 * A copy of everything Tatva keeps of a firm, in formats any program opens: each list as
 * JSON (exact) and as CSV (for a spreadsheet), and each photo, drawing and PDF as the file it is.
 * `contents.json` names every part with its number of rows and its SHA-256, and says what was left
 * out and why. It is made from the same list the deletion is (`FIRM_DATA`).
 */
export const FIRM_EXPORT_DAYS = 3;
/** The copy is put together in memory, so a firm with more than this gets an answer, not a crash. */
export const FIRM_EXPORT_MAX_BYTES = 200 * 1024 * 1024;
const STUCK_MINUTES = 60;

const text = (s: string) => new TextEncoder().encode(s);
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');

type Row = Record<string, unknown>;
const cell = (v: unknown): string => {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  if (v instanceof Date) return v.toISOString();
  return csvCell(typeof v === 'string' ? v : JSON.stringify(v));
};
const csvOf = (columns: readonly string[], rows: readonly Row[]) =>
  // The mark at the front makes Excel read Hindi names as they are.
  `\ufeff${[columns.join(','), ...rows.map((r) => columns.map((c) => cell(r[c])).join(','))].join('\r\n')}\r\n`;

export interface FirmExportContents {
  made_at: string;
  lists: {
    file: string;
    what: string;
    group: string;
    rows: number;
    sha256: string;
    left_out: Record<string, string>;
  }[];
  files: { file: string; id: string; bytes: number; sha256: string }[];
  /** Files Tatva holds but did not put in: not checked for viruses yet, or gone from storage. */
  files_not_included: { id: string; why: 'not_checked' | 'missing' }[];
}

const README = `This is a copy of everything Tatva keeps for your firm.

lists/   every list, as .json (exact) and as .csv (opens in Excel and Google Sheets)
files/   your photos, drawings and PDFs, named by their id in lists/files
people   the names of the people who appear in the lists by an id

contents.json names every part, how many rows it has, its SHA-256, and what was left out and why.
In a .csv file a text that starts like a formula has a ' in front, so that no program runs it.
Keep this copy safe: it holds your clients' names and contacts and your rates.
`;

export async function buildFirmExport(
  sql: Sql,
  storage: Pick<Storage, 'read'>,
  firmId: string,
  maxBytes = FIRM_EXPORT_MAX_BYTES,
): Promise<{ zip: Uint8Array; contents: FirmExportContents } | 'too_large'> {
  // One moment of the database, so a quote and its lines belong together.
  const read = await sql.begin('ISOLATION LEVEL REPEATABLE READ', async (tx) => {
    const [size] = await tx<{ bytes: string }[]>`
      SELECT coalesce(sum(size_bytes), 0) AS bytes FROM files
       WHERE firm_id = ${firmId} AND deleted_at IS NULL`;
    if (Number(size!.bytes) > maxBytes) return null;
    const lists: { table: string; columns: string[]; rows: Row[] }[] = [];
    for (const [table, d] of Object.entries(FIRM_DATA)) {
      const rows = await tx.unsafe<Row[]>(`SELECT * FROM ${table} WHERE ${firmRows(table)}`, [
        firmId,
      ]);
      const columns = rows.columns.map((c) => c.name).filter((c) => !(c in (d.omit ?? {})));
      lists.push({
        table,
        columns,
        rows: rows.map((r) => Object.fromEntries(columns.map((c) => [c, r[c]]))),
      });
    }
    const files = await tx<
      { id: string; storage_key: string; clean: boolean; size_bytes: number }[]
    >`
      SELECT id, storage_key, scan_status = 'clean' AS clean, size_bytes FROM files
       WHERE firm_id = ${firmId} AND deleted_at IS NULL ORDER BY created_at, id`;
    const people = await tx<{ id: string; name: string | null }[]>`
      SELECT id, name FROM users
       WHERE id IN (SELECT user_id FROM firm_members WHERE firm_id = ${firmId}) ORDER BY id`;
    return { lists, files, people };
  });
  if (!read) return 'too_large';

  const contents: FirmExportContents = {
    made_at: new Date().toISOString(),
    lists: [],
    files: [],
    files_not_included: [],
  };
  const entries: [string, Uint8Array][] = [['README.txt', text(README)]];
  const people = text(JSON.stringify(read.people, null, 2));
  entries.push(['people.json', people]);
  let total = people.length;
  for (const { table, columns, rows } of read.lists) {
    const d = FIRM_DATA[table]!;
    const json = text(JSON.stringify(rows, null, 2));
    const csv = text(csvOf(columns, rows));
    total += json.length + csv.length;
    if (total > maxBytes) return 'too_large';
    entries.push([`lists/${table}.json`, json], [`lists/${table}.csv`, csv]);
    contents.lists.push({
      file: `lists/${table}.json`,
      what: d.what,
      group: d.group,
      rows: rows.length,
      sha256: sha(json),
      left_out: d.omit ?? {},
    });
  }
  for (const f of read.files) {
    if (!f.clean) {
      contents.files_not_included.push({ id: f.id, why: 'not_checked' });
      continue;
    }
    let bytes: Buffer;
    try {
      bytes = await storage.read(f.storage_key, maxBytes);
    } catch (err) {
      const name = err instanceof Error ? err.name : '';
      if (name !== 'NoSuchKey' && name !== 'NotFound') throw err;
      contents.files_not_included.push({ id: f.id, why: 'missing' });
      continue;
    }
    total += bytes.length;
    if (total > maxBytes) return 'too_large';
    const name = `files/${f.id}${extname(f.storage_key).toLowerCase()}`;
    entries.push([name, bytes]);
    contents.files.push({ file: name, id: f.id, bytes: bytes.length, sha256: sha(bytes) });
  }
  entries.push(['contents.json', text(JSON.stringify(contents, null, 2))]);
  return { zip: zipStored(entries), contents };
}

export interface FirmExportDeps {
  sql: Sql;
  storage: Pick<Storage, 'read' | 'write' | 'remove'>;
  log?: { warn: (obj: object, msg: string) => void };
  maxBytes?: number;
}

/** `firm-data-export` on the exports queue. Logs carry the id and the error name only. */
export async function runFirmExport(
  { sql, storage, log, maxBytes }: FirmExportDeps,
  exportId: string,
  opts: { final: boolean } = { final: true },
): Promise<'ready' | 'too_large' | 'skipped'> {
  const [row] = await sql<{ firm_id: string }[]>`
    UPDATE firm_exports SET status = 'building'
     WHERE id = ${exportId} AND status IN ('queued', 'building') RETURNING firm_id`;
  if (!row) return 'skipped';
  const fail = (code: 'too_large' | 'build') => sql`
    UPDATE firm_exports SET status = 'failed', error_code = ${code}, finished_at = now()
     WHERE id = ${exportId} AND status = 'building'`;
  const key = `${FIRM_EXPORT_PREFIX}${row.firm_id}/${exportId}.zip`;
  try {
    const made = await buildFirmExport(sql, storage, row.firm_id, maxBytes);
    if (made === 'too_large') {
      await fail('too_large');
      return 'too_large';
    }
    await storage.write(key, Buffer.from(made.zip), 'application/zip');
    const kept = await sql`
      UPDATE firm_exports
         SET status = 'ready', storage_key = ${key}, byte_size = ${made.zip.length},
             sha256 = ${sha(made.zip)}, finished_at = now(),
             contents = ${JSON.stringify({ lists: made.contents.lists.length, files: made.contents.files.length, files_not_included: made.contents.files_not_included.length })}::jsonb,
             expires_at = now() + make_interval(days => ${FIRM_EXPORT_DAYS})
       WHERE id = ${exportId} AND status = 'building'`;
    if (kept.count > 0) return 'ready';
    // The firm was deleted while its copy was being made.
    await storage.remove(key);
    return 'skipped';
  } catch (err) {
    await storage.remove(key).catch(() => undefined);
    log?.warn({ exportId, err: err instanceof Error ? err.name : 'Error' }, 'firm export failed');
    if (opts.final) await fail('build');
    throw err;
  }
}

/**
 * Hourly, for every firm: a copy whose days are over goes, also one whose firm has gone since; and
 * one that never finished is closed, so the owner can ask again.
 */
export async function runFirmExportSweep(
  sql: Sql,
  storage: Pick<Storage, 'listOlder' | 'remove'>,
  now = new Date(),
): Promise<{ removed: number; expired: number; stuck: number }> {
  const before = new Date(now.getTime() - FIRM_EXPORT_DAYS * 86_400_000);
  const keys = await storage.listOlder(FIRM_EXPORT_PREFIX, before, 500);
  for (const key of keys) await storage.remove(key);
  const expired = await sql`
    UPDATE firm_exports SET status = 'expired', storage_key = NULL
     WHERE status = 'ready' AND expires_at <= ${now.toISOString()}`;
  const stuck = await sql`
    UPDATE firm_exports SET status = 'failed', error_code = 'build', finished_at = now()
     WHERE status IN ('queued', 'building')
       AND created_at < ${now.toISOString()}::timestamptz - make_interval(mins => ${STUCK_MINUTES})`;
  return { removed: keys.length, expired: expired.count, stuck: stuck.count };
}

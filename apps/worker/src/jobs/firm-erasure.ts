import { countFirmData, firmDataCounts, setSqlScope } from '@tatva/db';
import { FIRM_ERASED_PREFIX, type Storage } from '@tatva/storage';
import type { Sql, TransactionSql } from 'postgres';

/**
 * The one way a firm is deleted, whoever starts it: an owner whose waiting days are over
 * (`runFirmDeletions`), the last person of a firm closing their account (`handOverFirms`), or the
 * replay after a backup was restored. A member of staff closing their account is not this.
 */
type Ledger = Pick<Storage, 'write'>;
const ledgerKey = (firmId: string) => `${FIRM_ERASED_PREFIX}${firmId}`;

/**
 * Runs in the caller's transaction with the firm in scope. The files are marked and the hourly file
 * purge removes the objects and the rows. The mark in the ledger is written before the commit: one
 * too many is harmless, since the replay deletes only what a person starts it for, and one too few
 * would let a restored backup bring the firm back unnoticed.
 */
export async function eraseFirm(
  tx: TransactionSql,
  firmId: string,
  ledger?: Ledger,
): Promise<boolean> {
  const [firm] = await tx`SELECT 1 FROM firms WHERE id = ${firmId} FOR UPDATE`;
  if (!firm) return false;
  const counts = firmDataCounts(await countFirmData(tx, firmId));
  const files = await tx`
    UPDATE files SET deleted_at = coalesce(deleted_at, now()) WHERE firm_id = ${firmId}`;
  const [setting] = await tx<{ value: unknown }[]>`
    SELECT value FROM settings WHERE key = 'deletion.backup_days'`;
  const days = setting ? Number(setting.value) : null;
  const report = JSON.stringify({
    counts,
    files_marked: files.count,
    backups_gone_on:
      days === null ? null : new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10),
  });
  const done = await tx`
    UPDATE firm_deletions SET status = 'done', completed_at = now(), report = ${report}::jsonb
     WHERE firm_id = ${firmId} AND status = 'waiting'`;
  if (done.count === 0)
    await tx`
      INSERT INTO firm_deletions (firm_id, status, execute_after, completed_at, report)
      VALUES (${firmId}, 'done', now(), now(), ${report}::jsonb)`;
  await tx`DELETE FROM firms WHERE id = ${firmId}`;
  await tx`
    INSERT INTO audit_log (actor_type, action, entity_type, entity_id)
    VALUES ('system', 'firm.erased', 'firm', ${firmId})`;
  await ledger?.write(ledgerKey(firmId), Buffer.alloc(0), 'application/octet-stream');
  return true;
}

const allFirms = async (sql: Sql): Promise<string[]> =>
  (await sql<{ firms: string[] }[]>`SELECT tatva_all_firms() AS firms`)[0]!.firms;

/** Deletes each firm whose waiting days are over; a request taken back in the meantime is left. */
export async function runFirmDeletions(sql: Sql, ledger?: Ledger): Promise<number> {
  const firmIds = await allFirms(sql);
  const due = await sql.begin(async (tx) => {
    await setSqlScope(tx, { firmIds });
    return tx<{ firm_id: string }[]>`
      SELECT firm_id FROM firm_deletions WHERE status = 'waiting' AND execute_after <= now()
       ORDER BY execute_after LIMIT 20`;
  });
  let erased = 0;
  for (const { firm_id } of due) {
    const gone = await sql.begin(async (tx) => {
      await setSqlScope(tx, { firmIds: [firm_id] });
      const [firm] = await tx`SELECT 1 FROM firms WHERE id = ${firm_id} FOR UPDATE`;
      const [still] = await tx`
        SELECT 1 FROM firm_deletions
         WHERE firm_id = ${firm_id} AND status = 'waiting' AND execute_after <= now() FOR UPDATE`;
      return firm && still ? eraseFirm(tx, firm_id, ledger) : false;
    });
    if (gone) erased += 1;
  }
  return erased;
}

/**
 * After a backup was restored: the firms in it that had been deleted since. It only names them
 * unless `write` is set, and then deletes them again.
 */
export async function replayFirmErasures(
  sql: Sql,
  storage: Pick<Storage, 'listOlder' | 'write'>,
  opts: { write: boolean },
): Promise<{ found: string[]; erased: number }> {
  const marked = await storage.listOlder(
    FIRM_ERASED_PREFIX,
    new Date(Date.now() + 60_000),
    100_000,
  );
  const erasedBefore = new Set(marked.map((k) => k.slice(FIRM_ERASED_PREFIX.length)));
  const found = (await allFirms(sql)).filter((id) => erasedBefore.has(id));
  let erased = 0;
  if (opts.write)
    for (const id of found)
      if (
        await sql.begin(async (tx) => {
          await setSqlScope(tx, { firmIds: [id] });
          return eraseFirm(tx, id, storage);
        })
      )
        erased += 1;
  return { found, erased };
}

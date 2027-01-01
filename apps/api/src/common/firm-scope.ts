import { setScope, type FirmScope } from '@tatva/db';
import { sql, type SQL } from 'drizzle-orm';
import { ApiError } from './errors/api-error';
import { currentFirmScope, setCurrentFirmScope } from './request-context';

/** Both the database handle and an open transaction. */
export interface ScopeRunner {
  execute(query: SQL): PromiseLike<unknown>;
}

const inTransaction = (runner: ScopeRunner): boolean => 'rollback' in runner;

/**
 * From here on this request's queries carry `scope`, and the database opens only what it
 * allows (migration 0464). It is no permission check: it says who asks, the row rules and
 * `firmAccess` decide. A request works for one firm; naming a second one answers NOT_FOUND.
 */
export async function enterScope(runner: ScopeRunner, scope: FirmScope): Promise<void> {
  const now = currentFirmScope();
  const next = { ...now, ...scope };
  if (now?.firmIds && now.firmIds.join() !== next.firmIds?.join()) throw new ApiError('NOT_FOUND');
  setCurrentFirmScope(next);
  if (inTransaction(runner)) await setScope(runner, next);
}

export const enterFirm = (runner: ScopeRunner, userId: string, firmId: string): Promise<void> =>
  enterScope(runner, { userId, firmIds: [firmId] });

/**
 * A request that names only a plan, a file or an AI run: enters the firm the record belongs to.
 * False when it belongs to none, so a missing record stays missing without a second read.
 */
export async function enterFirmOf(
  runner: ScopeRunner,
  userId: string,
  kind: 'plan' | 'file' | 'ai_run',
  id: string,
): Promise<boolean> {
  const [row] = (await runner.execute(
    sql`SELECT tatva_firm_of(${kind}, ${id}::uuid) AS firm_id`,
  )) as { firm_id: string | null }[];
  if (!row?.firm_id) return false;
  await enterFirm(runner, userId, row.firm_id);
  return true;
}

/** Whether the person is active staff of the firm now: a firm's file or AI run is never one person's. */
export async function isFirmStaff(
  runner: ScopeRunner,
  userId: string,
  firmId: string,
): Promise<boolean> {
  const rows = (await runner.execute(sql`
    SELECT 1 FROM firm_members
     WHERE firm_id = ${firmId} AND user_id = ${userId} AND status = 'active'`)) as unknown[];
  return rows.length > 0;
}

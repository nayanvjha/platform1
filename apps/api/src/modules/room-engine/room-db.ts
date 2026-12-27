import type { SQL } from 'drizzle-orm';
import type { Tx } from '../../common/database/transaction';
import { ApiError } from '../../common/errors/api-error';

export async function rowsOf<T>(run: Pick<Tx, 'execute'>, query: SQL): Promise<T[]> {
  return (await run.execute(query)) as unknown as T[];
}

export const invalid = (path: string, rule: string) =>
  new ApiError('VALIDATION_FAILED', { issues: [{ path, rule }] });

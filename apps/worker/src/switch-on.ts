import type { FeatureFlagId } from '@tatva/contracts';
import type { Sql, TransactionSql } from 'postgres';

/**
 * Whether a feature with its own stored switch (`features.<id>`) is on, as the API decides it: a
 * staff override in `features.flags` wins, then the stored switch; neither means off. For switches
 * registered with `testingDefault: false`, which no environment turns on by itself.
 */
export async function switchOn(sql: Sql | TransactionSql, id: FeatureFlagId): Promise<boolean> {
  const [row] = await sql<{ on: boolean }[]>`
    SELECT coalesce(
      (SELECT (value->'overrides'->>${id})::boolean FROM settings WHERE key = 'features.flags'),
      (SELECT (value->>'enabled')::boolean FROM settings WHERE key = ${`features.${id}`}),
      false) AS on`;
  return row?.on === true;
}

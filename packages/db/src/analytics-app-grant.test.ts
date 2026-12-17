import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTempDatabase } from './testing/temp-database';

/**
 * Migration 0181: the API signs in as a member of `tatva_app`, while the API tests connect as the
 * database owner, who may do everything. So these run the API's own statements as `tatva_app`.
 */
type TempDb = Awaited<ReturnType<typeof createTempDatabase>>;
let temp: TempDb;
beforeAll(async () => {
  temp = await createTempDatabase();
});
afterAll(async () => temp?.drop());

describe('0181 analytics linking grant', () => {
  it('lets tatva_app change who a row belongs to, and nothing else about it', async () => {
    const rows = await temp.sql<{ column: string }[]>`
      SELECT attname AS column FROM pg_attribute
       WHERE attrelid = 'analytics_events'::regclass AND attnum > 0 AND NOT attisdropped
         AND has_column_privilege('tatva_app', 'analytics_events', attname, 'UPDATE')
       ORDER BY attname`;
    expect(rows.map((r) => r.column)).toEqual(['actor_type', 'forward_state', 'user_id']);
    const [table] = await temp.sql<Record<string, boolean>[]>`
      SELECT has_table_privilege('tatva_app', 'analytics_events', 'UPDATE') AS upd,
             has_table_privilege('tatva_app', 'analytics_events', 'DELETE') AS del`;
    expect(table).toEqual({ upd: false, del: false });
  });

  it('runs the sign-in link and the declined-consent unlink as tatva_app', async () => {
    const anonymousId = randomUUID();
    const userId = randomUUID();
    await temp.sql.begin(async (tx) => {
      await tx`SET LOCAL ROLE tatva_app`;
      await tx`
        UPDATE analytics_events
           SET user_id = ${userId}, actor_type = 'user', forward_state = 'never'::analytics_forward_state
         WHERE anonymous_id = ${anonymousId} AND user_id IS NULL AND actor_type = 'guest'
           AND source = 'client' AND forward_state = 'held'
           AND created_at > now() - interval '30 days' AND created_at < now()`;
      await tx`UPDATE analytics_events SET user_id = NULL WHERE user_id = ${userId}`;
    });
  });
});

import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import postgres, { type Sql } from 'postgres';
import { scopedSql, type FirmScope } from './firm-scope';
import * as schema from './schema';

export type Database = PostgresJsDatabase<typeof schema>;

export interface DbHandle {
  /**
   * Raw postgres.js client for SQL the query builder cannot express (health checks, migrations).
   * Note: drizzle() switches this client to return timestamp columns as strings.
   */
  sql: Sql;
  /** Typed query builder over the Tatva schema. */
  db: Database;
  close(): Promise<void>;
}

export interface DbOptions {
  url: string;
  /** Pool size per process. The single launch box runs API, worker and web (T-1). */
  max?: number;
  applicationName?: string;
  /** Statement timeout in milliseconds; protects the box from runaway queries. */
  statementTimeoutMs?: number;
  /** Who the current request or job works for (`scopedSql`). */
  scope?: () => FirmScope | undefined;
}

/**
 * postgres.js (3.4.9) stops sending queries down one busy connection at `max_pipeline`, 100 by
 * default, and when the query that reaches the limit is a transaction's `begin` it forgets to
 * reserve the connection. The caller gets UNSAFE_TRANSACTION, and the connection returns to the
 * pool inside an open transaction, where a later write by anyone else looks saved and is not. A
 * retry would hide the error and keep the lost write, so the limit is never reached instead.
 * The driver reads this option but leaves it out of its types and its documentation.
 */
const NO_PIPELINE_LIMIT: object = { max_pipeline: Number.POSITIVE_INFINITY };

export function createDb(options: DbOptions): DbHandle {
  const client = postgres(options.url, {
    max: options.max ?? 10,
    idle_timeout: 30,
    connect_timeout: 10,
    // Timestamps stay ISO strings in UTC; the API formats them per 08 §1.16.
    connection: {
      application_name: options.applicationName ?? 'tatva',
      statement_timeout: options.statementTimeoutMs ?? 15_000,
      TimeZone: 'UTC',
    },
    onnotice: () => undefined,
    ...NO_PIPELINE_LIMIT,
  });
  const sql = options.scope ? scopedSql(client, options.scope) : client;
  const db = drizzle(sql, { schema });
  return { sql, db, close: () => client.end({ timeout: 5 }) };
}

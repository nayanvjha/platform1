import { sql, type SQL } from 'drizzle-orm';
import type { Sql } from 'postgres';

/**
 * Who a database query works for. The row rules of migration 0464 read these settings; a
 * query that sets none sees no firm's rows at all. Every setting is local to one transaction, so a
 * pooled connection never carries it to the next request.
 */
export interface FirmScope {
  /** The signed-in person. The database opens only firms they are active staff of. */
  userId?: string;
  /** The firm the work is for. Without a person, only the worker's logins may name one. */
  firmIds?: readonly string[];
  /** SHA-256 of a client's quote link. */
  linkHash?: string;
  /** Hash of the number an invitation was sent to. */
  inviteHash?: string;
  /** A file whose signed address was checked. */
  fileId?: string;
  /** A Tatva staff member reading a firm for support: the grant and the person who holds it. */
  support?: { id: string; staffId: string };
}

const settingsOf = (s: FirmScope): [string, string][] => [
  ['app.user_id', s.userId ?? ''],
  ['app.firm_id', s.firmIds?.join(',') ?? ''],
  ['app.link_hash', s.linkHash ?? ''],
  ['app.invite_hash', s.inviteHash ?? ''],
  ['app.file_id', s.fileId ?? ''],
  ['app.support_id', s.support?.id ?? ''],
  ['app.staff_id', s.support?.staffId ?? ''],
  // Support looks and never writes.
  ...(s.support ? ([['transaction_read_only', 'on']] as [string, string][]) : []),
];

/** Sets the scope for the rest of an open transaction. It is not a permission check. */
export async function setScope(
  tx: { execute(query: SQL): PromiseLike<unknown> },
  scope: FirmScope,
): Promise<void> {
  const parts = settingsOf(scope).map(([k, v]) => sql`set_config(${k}, ${v}, true)`);
  await tx.execute(sql`SELECT ${sql.join(parts, sql`, `)}`);
}

/** The same for a transaction of the plain client (`db.sql.begin`). */
export async function setSqlScope(tx: Pick<Sql, 'unsafe'>, scope: FirmScope): Promise<void> {
  const settings = settingsOf(scope);
  const calls = settings.map((_, i) => `set_config($${2 * i + 1}, $${2 * i + 2}, true)`);
  await tx.unsafe(`SELECT ${calls.join(', ')}`, settings.flat());
}

/** The parts of a postgres.js (3.4.9) query this file relies on; the driver does not type them. */
interface DriverQuery {
  handler: ((query: DriverQuery) => unknown) & { debug?: unknown };
  resolve: (this: void, value: unknown) => void;
  reject: (this: void, reason: unknown) => void;
}

/**
 * The client with a scope: while `scope()` names one, each query runs in a transaction of its own
 * that sets it first, and each `begin` sets it before the caller's work. With no scope the client
 * behaves exactly as before, at no cost.
 *
 * A query object is lazy and may instead be a fragment inside another query, so nothing happens
 * until the driver would send it: only its `handler` (what the driver calls to send it) is replaced.
 * Its answer is held back until the transaction has committed.
 */
export function scopedSql(base: Sql, scope: () => FirmScope | undefined): Sql {
  const wrap = <T>(made: T): T => {
    const query = made as unknown as DriverQuery;
    if (!(made instanceof Promise) || typeof query.handler !== 'function') return made;
    const send = query.handler;
    const handler: DriverQuery['handler'] = (q) => {
      const now = scope();
      return now ? inTransaction(q, now) : send(q);
    };
    handler.debug = send.debug;
    query.handler = handler;
    return made;
  };
  const inTransaction = (query: DriverQuery, now: FirmScope) => {
    const { resolve, reject } = query;
    base
      .begin(async (tx) => {
        await setSqlScope(tx, now);
        return new Promise<{ answer: unknown }>((done, failed) => {
          // Boxed, so that a result (an array) is not taken for a list of queries to wait for.
          query.resolve = (answer) => done({ answer });
          query.reject = failed;
          (tx.unsafe('') as unknown as DriverQuery).handler(query);
        });
      })
      .then(
        (r) => resolve(r.answer),
        (error: unknown) => reject(error),
      );
  };
  const begin = (...args: unknown[]) => {
    const work = args.pop() as (tx: Sql) => unknown;
    const inner = async (tx: Sql) => {
      const now = scope();
      if (now) await setSqlScope(tx, now);
      return work(tx);
    };
    return (base.begin as unknown as (...a: unknown[]) => Promise<unknown>)(...args, inner);
  };
  return new Proxy(base, {
    apply: (target, self, args): unknown => wrap(Reflect.apply(target as never, self, args)),
    get(target, name, receiver): unknown {
      if (name === 'begin') return begin;
      if (name === 'unsafe')
        return (...args: Parameters<Sql['unsafe']>) => wrap(target.unsafe(...args));
      return Reflect.get(target, name, receiver);
    },
  });
}

/** What the login may do. A superuser, or a role with BYPASSRLS, is not held by any row rule. */
export async function skipsRowRules(client: Sql): Promise<boolean> {
  const [row] = await client<{ skips: boolean }[]>`
    SELECT rolsuper OR rolbypassrls AS skips FROM pg_roles WHERE rolname = current_user`;
  return row?.skips !== false;
}

/** A BullMQ queue, as far as this file needs it. */
interface JobQueue {
  add(name: string, data: unknown, opts?: unknown): unknown;
  addBulk(jobs: { name: string; data: unknown }[]): unknown;
}

/** Every job queued while the work is for one firm carries that firm; the worker sets it again. */
export function firmStamped<Q>(queue: Q, scope: () => FirmScope | undefined): Q {
  const q = queue as JobQueue;
  const stamp = (data: unknown): unknown => {
    const firms = scope()?.firmIds;
    return firms?.length === 1 ? { ...(data as object), firm_id: firms[0] } : data;
  };
  const add = q.add.bind(q);
  const addBulk = q.addBulk.bind(q);
  q.add = (name, data, opts) => add(name, stamp(data), opts);
  q.addBulk = (jobs) => addBulk(jobs.map((j) => ({ ...j, data: stamp(j.data) })));
  return queue;
}

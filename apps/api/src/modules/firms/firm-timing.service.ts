import {
  TimingEvent,
  timingHours,
  timingRefusal,
  timingSummary,
  TIMING_WORDS as W,
  TimingActivity,
  type FirmTiming,
  type FirmTimingExport,
  type FirmTimingList,
  type FirmTimingStart,
  type FirmTimingTaps,
  type TimingSummary,
} from '@tatva/contracts';
import { releaseName } from '@tatva/core';
import type { DbHandle } from '@tatva/db';
import { Inject, Injectable } from '@nestjs/common';
import { sql, type SQL } from 'drizzle-orm';
import type { UserActor } from '../../common/access/current-user.decorator';
import { AuditService } from '../../common/audit/audit.service';
import type { Tx } from '../../common/database/transaction';
import { ApiError } from '../../common/errors/api-error';
import { DB } from '../../infra/infra.module';
import type { Runner } from '../conversations/conversation-views';
import { FeatureFlagsService } from '../settings/feature-flags.service';
import { firmAccess, firmJobAccess, type FirmJobRef } from './firm-access';
import { rowsOf } from './firms.service';

const MOST = 200;
type When = Date | string;
const iso = (d: When) => new Date(d).toISOString();

interface TimingRow {
  id: string;
  job_code: string;
  method: FirmTiming['method'];
  task: FirmTiming['task'];
  release: string | null;
  started_by: string | null;
  person: string | null;
  now: When;
}
interface EventRow {
  id: string;
  timing_id: string;
  kind: string;
  at: When | null;
  data: Record<string, unknown>;
  person: string | null;
  person_id: string | null;
}
type Kept = EventRow & { event: TimingEvent };

/**
 * A person times a task by tapping; nothing is watched. The clock is the server's: a tap
 * says how long ago it was made, never what time the device thinks it is. Times are never stored,
 * only worked out from the taps (`timingSummary`), so the page, the export and a test agree. The
 * database refuses every row while the firm has not allowed timing (0472).
 */
@Injectable()
export class FirmTimingService {
  constructor(
    @Inject(DB) private readonly handle: DbHandle,
    private readonly flags: FeatureFlagsService,
    private readonly audit: AuditService,
  ) {}

  private async assertOn(): Promise<void> {
    await this.flags.assertFirms();
    await this.flags.assertOn('lab_pilot_measure');
  }

  private async allowed(run: Runner, firmId: string): Promise<boolean> {
    const [row] = await rowsOf<{ yes: boolean }>(
      run,
      sql`SELECT tatva_firm_permission(${firmId}, 'measure') IS NOT NULL AS yes`,
    );
    return row!.yes;
  }

  private timings(run: Runner, where: SQL): Promise<TimingRow[]> {
    return rowsOf<TimingRow>(
      run,
      sql`SELECT t.id, t.job_code, t.method, t.task, t.release, now() AS now,
                 nullif(split_part(btrim(u.name), ' ', 1), '') AS started_by,
                 t.started_by_user_id AS person
            FROM firm_timings t LEFT JOIN users u ON u.id = t.started_by_user_id
           WHERE ${where} ORDER BY t.created_at, t.id LIMIT ${MOST * 10}`,
    );
  }

  private async events(run: Runner, where: SQL): Promise<Map<string, Kept[]>> {
    const rows = await rowsOf<EventRow>(
      run,
      sql`SELECT e.id, e.timing_id, e.kind, e.at, e.data, e.user_id AS person_id,
                 nullif(split_part(btrim(u.name), ' ', 1), '') AS person
            FROM firm_timing_events e JOIN firm_timings t ON t.id = e.timing_id
            LEFT JOIN users u ON u.id = e.user_id
           WHERE ${where} ORDER BY e.timing_id, e.seq`,
    );
    const by = new Map<string, Kept[]>();
    for (const r of rows) {
      const event = TimingEvent.parse({
        at: r.at === null ? null : iso(r.at),
        act: { kind: r.kind, ...r.data },
      });
      by.set(r.timing_id, [...(by.get(r.timing_id) ?? []), { ...r, event }]);
    }
    return by;
  }

  private out(t: TimingRow, kept: readonly Kept[]): FirmTiming {
    const summary = timingSummary(kept.map((k) => k.event));
    const timed = kept.filter((k) => k.at !== null);
    return {
      id: t.id,
      job_code: t.job_code,
      method: t.method,
      task: t.task,
      started_by: t.started_by,
      started_at: kept[0]?.at ? iso(kept[0].at) : null,
      last_at: timed.length > 0 ? iso(timed.at(-1)!.at!) : null,
      now: iso(t.now),
      confirmed_by: summary.confirmed
        ? (kept.findLast((k) => k.kind === 'confirm')?.person ?? null)
        : null,
      summary,
    };
  }

  private async read(run: Runner, ref: FirmJobRef, id: string): Promise<FirmTiming> {
    const [t] = await this.timings(run, sql`t.id = ${id} AND t.project_id = ${ref.id}`);
    if (!t) throw new ApiError('NOT_FOUND');
    return this.out(t, (await this.events(run, sql`t.id = ${id}`)).get(id) ?? []);
  }

  async list(actor: UserActor, ref: FirmJobRef): Promise<FirmTimingList> {
    await this.assertOn();
    const { db } = this.handle;
    await firmJobAccess(db, actor.userId, ref, 'job.read');
    const rows = await this.timings(db, sql`t.project_id = ${ref.id}`);
    const events = await this.events(db, sql`t.project_id = ${ref.id}`);
    return {
      allowed: await this.allowed(db, ref.firm_id),
      data: rows.map((t) => this.out(t, events.get(t.id) ?? [])).reverse(),
    };
  }

  /** When a tap was made: not after now, and never before the tap that came before it. */
  private async keep(
    tx: Tx,
    actor: UserActor,
    timingId: string,
    taps: { id: string; ago_ms: number | null; act: TimingEvent['act'] }[],
  ): Promise<void> {
    for (const { id, ago_ms, act } of taps) {
      const { kind, ...data } = act;
      const made = await rowsOf<{ id: string }>(
        tx,
        sql`INSERT INTO firm_timing_events (id, timing_id, seq, kind, at, data, user_id)
            SELECT ${id}, ${timingId}, coalesce(max(e.seq), 0) + 1, ${kind},
                   CASE WHEN ${ago_ms}::int IS NOT NULL THEN
                     least(now(), greatest(now() - make_interval(secs => ${ago_ms}::int / 1000.0), max(e.at)))
                   END,
                   ${JSON.stringify(data)}::jsonb, ${actor.userId}
              FROM firm_timing_events e WHERE e.timing_id = ${timingId}
            ON CONFLICT (id) DO NOTHING RETURNING id`,
      );
      if (made.length === 0) throw new ApiError('NOT_FOUND');
    }
  }

  async start(actor: UserActor, ref: FirmJobRef, body: FirmTimingStart): Promise<FirmTiming> {
    await this.assertOn();
    return this.handle.db.transaction(async (tx) => {
      await firmJobAccess(tx, actor.userId, ref, 'job.write', true);
      const [same] = await this.timings(tx, sql`t.id = ${body.id}`);
      if (same) return this.read(tx, ref, body.id);
      if (!(await this.allowed(tx, ref.firm_id)))
        throw new ApiError('PROJECT_STATE', { reason: 'not_allowed' });
      const [count] = await rowsOf<{ n: number }>(
        tx,
        sql`SELECT count(*)::int AS n FROM firm_timings WHERE project_id = ${ref.id}`,
      );
      if (count!.n >= MOST) throw new ApiError('PROJECT_STATE', { reason: 'too_many_timings' });
      // Only Tatva's own ways of working have a version of Tatva.
      const release =
        body.method === 'B' || body.method === 'C'
          ? releaseName(process.env, 'local').slice(0, 64)
          : null;
      const made = await rowsOf<{ id: string }>(
        tx,
        sql`INSERT INTO firm_timings (id, firm_id, project_id, job_code, method, task, release, started_by_user_id)
            VALUES (${body.id}, ${ref.firm_id}, ${ref.id}, ${body.job_code}, ${body.method},
                    ${body.task}, ${release}, ${actor.userId})
            ON CONFLICT (id) DO NOTHING RETURNING id`,
      );
      if (made.length === 0) throw new ApiError('NOT_FOUND');
      const { id, ago_ms, activity, by } = body.first;
      await this.keep(tx, actor, body.id, [{ id, ago_ms, act: { kind: 'start', activity, by } }]);
      return this.read(tx, ref, body.id);
    });
  }

  /** All of them or none. One that is already kept was sent twice, and is left out. */
  async taps(
    actor: UserActor,
    ref: FirmJobRef,
    timingId: string,
    body: FirmTimingTaps,
  ): Promise<FirmTiming> {
    await this.assertOn();
    return this.handle.db.transaction(async (tx) => {
      await firmJobAccess(tx, actor.userId, ref, 'job.write');
      const [row] = await rowsOf<{ id: string }>(
        tx,
        sql`SELECT id FROM firm_timings WHERE id = ${timingId} AND project_id = ${ref.id} FOR UPDATE`,
      );
      if (!row) throw new ApiError('NOT_FOUND');
      const kept = (await this.events(tx, sql`t.id = ${timingId}`)).get(timingId) ?? [];
      const have = new Set(kept.map((k) => k.id));
      const fresh = body.taps.filter((t) => !have.has(t.id));
      if (fresh.length === 0) return this.read(tx, ref, timingId);
      if (fresh.some((t) => t.act.kind === 'confirm'))
        await firmJobAccess(tx, actor.userId, ref, 'approval.record');
      if (!(await this.allowed(tx, ref.firm_id)))
        throw new ApiError('PROJECT_STATE', { reason: 'not_allowed' });
      const events = kept.map((k) => k.event);
      for (const { act } of fresh) {
        const reason = timingRefusal(events, act);
        if (reason) throw new ApiError('PROJECT_STATE', { reason });
        events.push({ at: null, act });
      }
      await this.keep(tx, actor, timingId, fresh);
      return this.read(tx, ref, timingId);
    });
  }

  /** Raw rows in the columns of the test workbook, with codes for people and no name of a client. */
  async export(actor: UserActor, firmId: string): Promise<FirmTimingExport> {
    await this.assertOn();
    return this.handle.db.transaction(async (tx) => {
      await firmAccess(tx, actor.userId, firmId, 'firm.data');
      const rows = await this.timings(tx, sql`t.firm_id = ${firmId}`);
      const events = await this.events(tx, sql`t.firm_id = ${firmId}`);
      const staff = await rowsOf<{ user_id: string }>(
        tx,
        sql`SELECT user_id FROM firm_members WHERE firm_id = ${firmId} AND user_id IS NOT NULL
             ORDER BY created_at, id`,
      );
      const code = new Map(staff.map((s, i) => [s.user_id, `P${i + 1}`]));
      const person = (id: string | null) => (id === null ? 'Left' : (code.get(id) ?? 'Left'));
      const ai = await this.aiCost(tx, firmId);
      await this.audit.write(tx, {
        actor: { actorType: 'user', actorId: actor.userId },
        action: 'firm.timing_export',
        entityType: 'firm',
        entityId: firmId,
        after: { timings: rows.length },
      });
      return timingSheets(
        rows.map((t, i) => {
          const kept = events.get(t.id) ?? [];
          return {
            run: `R${String(i + 1).padStart(3, '0')}`,
            job: t.job_code,
            method: t.method,
            task: W.task[t.task],
            person: person(t.person),
            release: t.release,
            repeat: rows
              .slice(0, i)
              .some((o) => o.job_code === t.job_code && o.person !== null && o.person === t.person),
            summary: timingSummary(kept.map((k) => k.event)),
            events: kept.map((k) => ({ ...k.event, person: person(k.person_id) })),
            ai: ai.get(t.id) ?? { tries: 0, paise: 0 },
          };
        }),
      );
    });
  }

  /** The firm's requests to a model by the people on the timer, while it ran. Failed ones count. */
  private async aiCost(run: Runner, firmId: string) {
    const rows = await rowsOf<{ id: string; tries: number; paise: string }>(
      run,
      sql`SELECT t.id, count(r.id)::int AS tries, coalesce(sum(r.cost_paise), 0)::text AS paise
            FROM firm_timings t
            JOIN LATERAL (SELECT min(e.at) AS a, max(e.at) FILTER (WHERE e.kind = 'finish') AS b,
                                 array_agg(DISTINCT e.user_id) AS people
                            FROM firm_timing_events e WHERE e.timing_id = t.id) w ON true
            JOIN ai_runs r ON r.firm_id = t.firm_id AND r.user_id = ANY (w.people)
                          AND r.created_at BETWEEN w.a AND w.b
           WHERE t.firm_id = ${firmId} GROUP BY t.id`,
    );
    return new Map(rows.map((r) => [r.id, { tries: r.tries, paise: Number(r.paise) }]));
  }
}

export interface TimedRun {
  run: string;
  job: string;
  method: FirmTiming['method'];
  task: string;
  person: string;
  release: string | null;
  repeat: boolean;
  summary: TimingSummary;
  events: (TimingEvent & { person: string })[];
  ai: { tries: number; paise: number };
}

const IST = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata',
  dateStyle: 'short',
  timeStyle: 'medium',
  hourCycle: 'h23',
});
const istTime = (at: string | null) =>
  at === null ? 'Not known' : IST.format(new Date(at)).replace(', ', ' ');

/** What the workbook has no column for, in one line, so nobody has to look for it. */
function notes(s: TimingSummary): string {
  const hours = (ms: number) => timingHours(ms).toFixed(2);
  const of = (by: 'tatva' | 'customer') =>
    s.cells.filter((c) => c.by === by).reduce((n, c) => n + c.ms, 0);
  const measured = s.cells.reduce((n, c) => n + c.measured_ms, 0);
  return [
    of('tatva') > 0 ? `${hours(of('tatva'))} h of this is work by Tatva people.` : null,
    of('customer') > 0 ? `${hours(of('customer'))} h of this is the customer's time.` : null,
    s.unknown_ms > 0 ? `${hours(s.unknown_ms)} h is not known and is not counted.` : null,
    s.break_ms > 0 ? `Breaks of ${hours(s.break_ms)} h are not counted.` : null,
    s.amended.length > 0
      ? `Corrected by hand, measured ${hours(measured)} h: ${s.amended.map((r) => W.reason[r]).join(', ')}.`
      : null,
    s.not_known > 0 ? `Items left as not known: ${s.not_known}.` : null,
  ]
    .filter((n) => n !== null)
    .join(' ');
}

export function timingSheets(runs: readonly TimedRun[]): FirmTimingExport {
  const day = (r: TimedRun) => {
    const first = r.events.find((e) => e.at !== null)?.at;
    return first ? istTime(first).slice(0, 10) : null;
  };
  const ready = runs.filter((r) => r.summary.state === 'finished' && r.summary.confirmed);
  const hours = (r: TimedRun, a: TimingActivity) => {
    const cells = r.summary.cells.filter((c) => c.activity === a);
    return cells.length > 0 ? timingHours(cells.reduce((n, c) => n + c.ms, 0)) : null;
  };
  return {
    sheets: [
      {
        name: 'Read me',
        rows: [
          ['Times for a private copy of the time and money test workbook'],
          [
            'Paste columns A to M of "Timed runs" and O to R into the sheet of the same name. Total hours and Check are formulas there.',
          ],
          [
            `${ready.length} of ${runs.length} runs are here. The others are not finished, or no named person has said their times are right.`,
          ],
          [
            'Hours come only from taps on a timer. A stretch nobody could answer for is left out and named in the notes.',
          ],
          ['These rows alone do not prove a saving. Use the limits of the test plan.'],
        ],
      },
      {
        name: 'Timed runs',
        rows: [
          [
            'Run',
            'Job',
            'Method',
            'Task',
            'Person (code)',
            'Date',
            'Tatva version',
            'Doing the work (hours)',
            'Blocked, waiting (hours)',
            'Checking and correcting (hours)',
            'Owner review (hours)',
            'Retries and failures (hours)',
            'Done again by hand (hours)',
            'Total hours',
            'Result',
            'Corrections (number)',
            'Repeat run by same person?',
            'How timed',
            'Check',
            'Notes',
          ],
          ...ready.map((r) => [
            r.run,
            r.job,
            r.method,
            r.task,
            r.person,
            day(r),
            r.release,
            ...TimingActivity.options.map((a) => hours(r, a)),
            timingHours(r.summary.total_ms),
            W.result[r.summary.result!],
            r.summary.mistakes.reduce((n, m) => n + m.times, 0),
            r.repeat ? 'Yes' : 'No',
            'Timer app',
            null,
            notes(r.summary),
          ]),
        ],
      },
      {
        name: 'Tatva AI cost',
        rows: [
          [
            'Job',
            'Task',
            'Tries (including failed)',
            'Model cost, all tries (Rs)',
            'Storage and computing (Rs)',
            'Human checking (hours)',
            'Accepted with no serious error?',
            'Total cost (Rs)',
            'Price list date',
            'Notes',
          ],
          ...ready
            .filter((r) => r.method === 'B' || r.method === 'C')
            .map((r) => [
              r.job,
              r.task,
              r.ai.tries,
              r.ai.paise / 100,
              null,
              hours(r, 'check') ?? 0,
              null,
              null,
              null,
              `${r.run}. Requests of the people on this timer while it ran.`,
            ]),
        ],
      },
      {
        name: 'Every tap',
        rows: [
          ['Run', 'Order', 'Time (India)', 'Tap', 'Kind of work', 'Whose time', 'Detail', 'Person'],
          ...runs.flatMap((r) =>
            r.events.map(({ at, act, person }, i) => [
              r.run,
              i + 1,
              istTime(at),
              act.kind,
              'activity' in act ? W.activity[act.activity] : null,
              'by' in act ? W.by[act.by] : null,
              detail(act),
              person,
            ]),
          ),
        ],
      },
    ],
  };
}

function detail(act: TimingEvent['act']): string | null {
  switch (act.kind) {
    case 'mistake':
      return W.mistake[act.reason];
    case 'finish':
      return `${W.result[act.result]}. Items left as not known: ${act.not_known}`;
    case 'amend':
      return `${act.minutes} minutes. ${W.reason[act.reason]}`;
    default:
      return null;
  }
}

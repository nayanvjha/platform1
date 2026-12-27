import {
  Firm,
  FIRM_PRIVACY_WORDING,
  FirmActuals,
  FirmClient,
  FirmJob,
  FirmMember,
  FirmTiming,
  FirmTimingExport,
  FirmTimingList,
  QuoteCheckList,
  type FirmTimingTap,
} from '@tatva/contracts';
import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { conversationKit } from './conversations';
import { createHarness, type Harness } from './harness';
import { bearer } from './member';

/**
 * Timing a task. The check of a quote and what a job cost. Every name, time, rate and
 * amount is made up.
 */
let h: Harness;
let k: ReturnType<typeof conversationKit>;
type Person = { token: string; userId: string };
type Method = 'get' | 'post' | 'put';
let owner: Person;
let estimator: Person;
let viewer: Person;
let rival: Person;
let firm: string;
let job: string;
let at: string;
const MIN = 60_000;
const MARKS = ['SECRET-CLIENT', 'SECRET-JOB', 'SECRET-NOTE'];

const send = (p: Person, m: Method, path: string, body?: object) => {
  const r = request(h.app.getHttpServer())[m](`/api/v1${path}`).set(bearer(p.token));
  return body ? r.send(body) : r;
};
const setFlag = (key: string, enabled: boolean) =>
  h.db.sql`UPDATE settings SET value = ${JSON.stringify({ enabled })}::jsonb WHERE key = ${key}`;
const reason = (res: request.Response) =>
  (res.body as { error: { details?: { reason?: string } } }).error.details?.reason;
const allow = (allowed: boolean) =>
  send(owner, 'put', `/firms/${firm}/privacy/measure`, {
    allowed,
    wording_version: FIRM_PRIVACY_WORDING,
  });

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 13, serviceLogin: true });
  k = conversationKit(h, '9788');
  for (const f of [
    'project_record',
    'quotation_studio',
    'plan_studio',
    'lab_firms',
    'lab_firm_privacy',
    'lab_firm_exports',
  ])
    await setFlag(`features.${f}`, true);
  await h.db.sql`UPDATE settings SET value = value || '{"project_export_per_day":1000}'::jsonb
                  WHERE key = 'limits.rate'`;
  owner = await k.homeowner('Asha Owner', 'homeowner');
  estimator = await k.homeowner('Esha Estimator', 'homeowner');
  viewer = await k.homeowner('Vik Viewer', 'homeowner');
  rival = await k.homeowner('Ravi Rival', 'homeowner');
  const start = async (p: Person, business_name: string) =>
    Firm.parse((await send(p, 'post', '/firms', { business_name }).expect(201)).body).id;
  firm = await start(owner, 'Neem Interiors');
  await start(rival, 'Other Interiors');
  await send(owner, 'put', `/firms/${firm}/details`, {
    business_name: 'Neem Interiors',
    address: '12 Made-up Road, Gurugram',
    state_code: null,
    gstin: '06ABCDE1234F1Z5',
    phone: null,
    email: null,
    number_prefix: 'NEEM',
    default_terms: '',
    payment_instructions: '',
  }).expect(200);
  for (const [p, role] of [
    [estimator, 'estimator'],
    [viewer, 'viewer'],
  ] as const) {
    const [u] = await h.db.sql<{ phone: string }[]>`SELECT phone FROM users WHERE id = ${p.userId}`;
    const m = FirmMember.parse(
      (await send(owner, 'post', `/firms/${firm}/members`, { phone: u!.phone, role }).expect(201))
        .body,
    );
    await send(p, 'post', `/firm-invites/${m.id}/accept`).expect(200);
  }
  const c = FirmClient.parse(
    (
      await send(owner, 'post', `/firms/${firm}/clients`, {
        name: MARKS[0],
        contact: null,
        note: MARKS[2],
      }).expect(201)
    ).body,
  );
  job = FirmJob.parse(
    (
      await send(owner, 'post', `/firms/${firm}/jobs`, { title: MARKS[1], client_id: c.id }).expect(
        201,
      )
    ).body,
  ).id;
  at = `/firms/${firm}/jobs/${job}`;
}, 120_000);
afterAll(async () => {
  await h?.close();
});
beforeEach(() => h.valkey.flushdb());

const body = (over: object = {}) => ({
  id: randomUUID(),
  job_code: 'J01',
  method: 'C',
  task: 'quotation',
  first: { id: randomUUID(), ago_ms: 0, activity: 'work', by: 'firm' },
  ...over,
});
const tap = (ago: number | null, act: FirmTimingTap['act']): FirmTimingTap => ({
  id: randomUUID(),
  ago_ms: ago === null ? null : ago * MIN,
  act,
});
const add = (p: Person, id: string, ...taps: FirmTimingTap[]) =>
  send(p, 'post', `${at}/timings/${id}/taps`, { taps });

describe('timing a task', () => {
  it('is off by default, and keeps nothing before the firm allows it', async () => {
    await send(owner, 'get', `${at}/timings`).expect(404);
    await allow(true).expect(404);
    await setFlag('features.lab_pilot_measure', true);
    expect(FirmTimingList.parse((await send(viewer, 'get', `${at}/timings`)).body)).toEqual({
      allowed: false,
      data: [],
    });
    expect(reason(await send(owner, 'post', `${at}/timings`, body()).expect(409))).toBe(
      'not_allowed',
    );
    await expect(
      h.db.sql`INSERT INTO firm_timings (id, firm_id, project_id, job_code, method, task)
               VALUES (gen_random_uuid(), ${firm}, ${job}, 'J01', 'A', 'brief')`,
    ).rejects.toThrow('firm_measure_not_allowed');
    await allow(true).expect(200);
  });

  it('works out a day of taps that came late, once each', async () => {
    const first = body({
      first: { id: randomUUID(), ago_ms: 100 * MIN, activity: 'work', by: 'firm' },
    });
    await send(estimator, 'post', `${at}/timings`, first).expect(201);
    await send(estimator, 'post', `${at}/timings`, first).expect(201);
    const later = [
      tap(80, { kind: 'mistake', reason: 'quantity' }),
      tap(70, { kind: 'switch', activity: 'check', by: 'tatva' }),
      tap(60, { kind: 'pause' }),
      tap(20, { kind: 'resume', activity: 'work', by: 'firm' }),
      tap(10, { kind: 'finish', result: 'after_correction', not_known: 1 }),
    ];
    await add(estimator, first.id, ...later.slice(0, 2)).expect(200);
    // The answer was lost, so the page sends them again with the rest.
    const done = FirmTiming.parse((await add(estimator, first.id, ...later).expect(200)).body);
    const min = (ms: number) => Math.round(ms / MIN);
    expect(done.summary.cells.map((c) => [c.activity, c.by, min(c.ms)])).toEqual([
      ['work', 'firm', 40],
      ['check', 'tatva', 10],
    ]);
    expect([min(done.summary.break_ms), done.summary.unknown_ms]).toEqual([40, 0]);
    const [n] = await h.db.sql<{ n: number }[]>`
      SELECT count(*)::int AS n FROM firm_timing_events WHERE timing_id = ${first.id}`;
    expect(n!.n).toBe(6);
    expect(done).toMatchObject({ started_by: 'Esha', confirmed_by: null });
  });

  it('lets an owner, not the estimator, say that the times are right', async () => {
    const id = FirmTimingList.parse((await send(owner, 'get', `${at}/timings`)).body).data[0]!.id;
    await add(estimator, id, tap(0, { kind: 'confirm' })).expect(403);
    const amend = { kind: 'amend', activity: 'work', by: 'firm', minutes: 30 } as const;
    await add(estimator, id, tap(0, { ...amend, reason: 'other_work' })).expect(200);
    const res = FirmTiming.parse(
      (await add(owner, id, tap(0, { kind: 'confirm' })).expect(200)).body,
    );
    expect(res).toMatchObject({ confirmed_by: 'Asha', summary: { confirmed: true } });
    expect(res.summary.cells[0]).toMatchObject({ ms: 30 * MIN });
    expect(Math.round(res.summary.cells[0]!.measured_ms / MIN)).toBe(40);
  });

  it('refuses a tap that does not fit, a row that is changed and a stranger', async () => {
    const mine = body({ job_code: 'J02', method: 'A' });
    await send(owner, 'post', `${at}/timings`, mine).expect(201);
    const resume = { kind: 'resume', activity: 'work', by: 'firm' } as const;
    expect(reason(await add(owner, mine.id, tap(0, resume)).expect(409))).toBe('timing_state');
    await add(rival, mine.id, tap(0, { kind: 'pause' })).expect(404);
    await add(viewer, mine.id, tap(0, { kind: 'pause' })).expect(403);
    await send(owner, 'post', `${at}/timings/${mine.id}/taps`, {
      taps: [{ ...tap(0, { kind: 'pause' }), note: 'the client is upset' }],
    }).expect(400);
    await expect(
      h.db.sql`UPDATE firm_timing_events SET at = now() WHERE timing_id = ${mine.id}`,
    ).rejects.toThrow('firm_record_frozen');
    await add(owner, mine.id, tap(null, { kind: 'finish', result: 'failed', not_known: 0 })).expect(
      200,
    );
    await add(owner, mine.id, tap(0, { kind: 'confirm' })).expect(200);
  });

  it('exports the rows of the workbook with codes, and nothing about the client', async () => {
    await send(estimator, 'get', `/firms/${firm}/timing-export`).expect(403);
    const res = await send(owner, 'get', `/firms/${firm}/timing-export`).expect(200);
    const { sheets } = FirmTimingExport.parse(res.body);
    const runs = sheets.find((s) => s.name === 'Timed runs')!.rows;
    expect(runs[1]!.slice(0, 5)).toEqual(['R001', 'J01', 'C', 'Quotation', 'P2']);
    expect(runs[2]!.slice(0, 5)).toEqual(['R002', 'J02', 'A', 'Quotation', 'P1']);
    expect(runs[1]![13]).toBeCloseTo(40 / 60, 2);
    expect(runs[1]!.at(-1)).toContain('work by Tatva people');
    expect(runs[2]![14]).toBe('Failed');
    for (const word of [...MARKS, 'Asha', 'Esha', 'Neem']) expect(res.text).not.toContain(word);
    if (process.env.FIRM_FILE_OUT)
      writeFileSync(`${process.env.FIRM_FILE_OUT}/timings.json`, JSON.stringify(sheets));
  });

  it('stops at once when the firm takes its yes back, and the job goes on', async () => {
    const open = body({ job_code: 'J03' });
    await send(owner, 'post', `${at}/timings`, open).expect(201);
    await allow(false).expect(200);
    expect(reason(await add(owner, open.id, tap(0, { kind: 'pause' })).expect(409))).toBe(
      'not_allowed',
    );
    await send(owner, 'get', at).expect(200);
  });
});

const LINE = [randomUUID(), randomUUID(), randomUUID()] as const;
const line = (i: 0 | 1 | 2, quantity: number, rate_paise: number) => ({
  line_key: LINE[i],
  room: 'Bedroom',
  kind: 'item',
  label: `Made-up item ${i + 1}`,
  unit: 'sq_ft',
  rate_paise,
  spec: null,
  source: null,
  description: null,
  pricing_method: 'unit',
  quantity,
  length: null,
  width: null,
  discount: null,
  tax_treatment: 'taxable',
  tax_rate_percent: 18,
});
const cost = (over: object) => ({
  id: randomUUID(),
  line_id: LINE[0],
  label: null,
  quantity: 100,
  amount_paise: 900_000,
  source: 'supplier_bill',
  source_ref: 'Bill 12',
  dated_on: '2026-12-01',
  reason: null,
  replaces: null,
  ...over,
});

describe("a person's check and what a job cost", () => {
  let total: number;
  const v1 = () => `${at}/estimates/1`;
  const checks = (p: Person, faults: object[], total_paise = total) =>
    send(p, 'post', `${v1()}/checks`, { total_paise, faults });
  const costs = async (...rows: object[]) => {
    let body: unknown;
    for (const r of rows)
      ({ body } = await send(owner, 'post', `${at}/actuals`, cost(r)).expect(201));
    return FirmActuals.parse(body);
  };

  it('is off by default, and then keeps an unchecked quote from the client', async () => {
    await send(owner, 'get', `${v1()}/checks`).expect(404);
    await send(owner, 'get', `${at}/actuals`).expect(404);
    await setFlag('features.lab_actuals', true);
    await send(owner, 'put', `${at}/estimates/draft/priced`, {
      lines: [line(0, 100, 10_000), line(1, 50, 20_000), line(2, 10, 5_000)],
      payment_terms: '',
      gst_mode: 'exclusive',
      place_of_supply_state_code: '06',
      document_discount: { kind: 'fixed', amount_paise: 50_000 },
      round_to_rupee: false,
      valid_until: null,
    }).expect(200);
    const draft = await send(owner, 'post', `${v1()}/checks`, { total_paise: 1, faults: [] });
    expect(reason(draft)).toBe('not_final');
    const doc = await send(owner, 'post', `${at}/estimates/draft/finalise`, {}).expect(200);
    total = (doc.body as { totals: { total: { paise: number } } }).totals.total.paise;
    for (const [path, b] of [
      ['shares', {}],
      ['exports', undefined],
      ['client-copy', { format: 'pdf' }],
    ] as const)
      expect(reason(await send(owner, 'post', `${v1()}/${path}`, b).expect(409)), path).toBe(
        'not_checked',
      );
    await send(owner, 'post', `${v1()}/internal-copy`).expect(202);
  });

  it('opens it with a named yes to the total they read, and shuts it when a fault is found', async () => {
    await checks(estimator, []).expect(403);
    expect(reason(await checks(owner, [], total + 1).expect(409))).toBe('total_changed');
    await checks(owner, [{ line_id: randomUUID(), reason: 'size' }]).expect(400);
    const yes = QuoteCheckList.parse((await checks(owner, []).expect(201)).body);
    expect(yes).toMatchObject({ may_send: true, data: [{ checked_by: 'Asha', right: true }] });
    await send(owner, 'post', `${v1()}/shares`, {}).expect(201);
    await send(owner, 'post', `${v1()}/client-copy`, { format: 'pdf' }).expect(202);
    const no = await checks(owner, [{ line_id: LINE[1], reason: 'rate' }]).expect(201);
    expect(QuoteCheckList.parse(no.body)).toMatchObject({ may_send: false });
    const links = await send(owner, 'get', `${v1()}/shares`).expect(200);
    expect((links.body as { items: { revoked: boolean }[] }).items.map((s) => s.revoked)).toEqual([
      true,
    ]);
    await send(owner, 'post', `${v1()}/shares`, {}).expect(409);
    await checks(owner, []).expect(201);
  });

  it('puts costs beside the agreed quote, and asks why only where it matters', async () => {
    expect(reason(await send(owner, 'get', `${at}/actuals`).expect(409))).toBe('no_approval');
    await send(owner, 'post', `${v1()}/approval`, {
      total_paise: total,
      approved_on: new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(
        new Date(),
      ),
      proof_kind: 'phone',
      proof_note: '',
    }).expect((r) => expect(r.status).toBeLessThan(300));
    const before = await h.db.sql`SELECT * FROM project_estimate_lines WHERE project_id = ${job}`;
    const a = await costs(
      {},
      { line_id: LINE[1], quantity: 56, amount_paise: 1_100_000 },
      {
        line_id: null,
        label: 'Extra shelf',
        quantity: 1,
        amount_paise: 70_000,
        reason: 'missed_item',
      },
    );
    expect(a.rows.map((r) => [r.left?.paise ?? null, r.needs_reason])).toEqual([
      [100_000, false],
      [-100_000, true],
      [null, false],
    ]);
    expect(a).toMatchObject({
      state: 'job_open',
      totals: {
        discount: { paise: 50_000 },
        quoted: { paise: 2_000_000 },
        actual: { paise: 2_070_000 },
        left: { paise: -70_000 },
        lines_without_cost: 1,
        without_reason: 1,
      },
    });
    // Nothing in the quote moved.
    expect(await h.db.sql`SELECT * FROM project_estimate_lines WHERE project_id = ${job}`).toEqual(
      before,
    );
  });

  it('corrects a cost with a new row, and keeps the old one', async () => {
    const again = {
      line_id: LINE[1],
      quantity: 56,
      amount_paise: 1_050_000,
      reason: 'site_condition',
    };
    expect(reason(await send(owner, 'post', `${at}/actuals`, cost(again)).expect(409))).toBe(
      'already_there',
    );
    const [old] = await h.db.sql<{ id: string }[]>`
      SELECT id FROM firm_actuals WHERE line_key = ${LINE[1]}`;
    const a = await costs({ ...again, replaces: old!.id });
    expect(a.rows[1]!.actual).toMatchObject({ corrections: 1, reason: 'site_condition' });
    expect(a.totals).toMatchObject({ actual: { paise: 2_020_000 }, without_reason: 0 });
    await expect(h.db.sql`UPDATE firm_actuals SET amount_paise = 1`).rejects.toThrow(
      'firm_record_frozen',
    );
    await send(viewer, 'get', `${at}/actuals`).expect(403);
    await send(rival, 'get', `${at}/actuals`).expect(404);
    await send(owner, 'post', `${at}/actuals`, cost({ dated_on: '2999-01-01' })).expect(400);
  });

  it('is final only for a job that is done, with a cost on every line', async () => {
    await send(owner, 'post', `${at}/close`, { outcome: 'done' }).expect(200);
    const read = async () =>
      FirmActuals.parse((await send(owner, 'get', `${at}/actuals`).expect(200)).body);
    expect((await read()).state).toBe('incomplete');
    const a = await costs({ line_id: LINE[2], quantity: null, amount_paise: 40_000 });
    expect(a).toMatchObject({ state: 'final', totals: { left: { paise: -60_000 } } });
  });
});

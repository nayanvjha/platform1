import {
  Firm,
  FirmClient,
  FirmJob,
  FirmQuoteRates,
  FirmRateBook,
  FirmRateBookList,
  FirmRateExport,
  FirmRepriced,
  QuoteDocument,
  QuoteDraft,
  RateFileCheck,
  RateLibrary,
} from '@tatva/contracts';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { conversationKit } from './conversations';
import { createHarness, type Harness } from './harness';
import { bearer } from './member';

/**
 * Against the real database: a rate file is checked, confirmed as a dated version, used in a
 * firm's quotes, replaced, exported and withdrawn. Every rate and name is made up for the test.
 */
let h: Harness;
let k: ReturnType<typeof conversationKit>;
type Person = { token: string; userId: string };
let owner: Person;
let other: Person;
let firm: string;
let theirs: string;
let job: string;

const send = (p: Person, method: 'get' | 'post' | 'put', path: string, body?: object) => {
  const r = request(k.server())[method](`/api/v1${path}`).set(bearer(p.token));
  return body === undefined ? r : r.send(body);
};
const setFlag = (key: string, enabled: boolean) =>
  h.db.sql`UPDATE settings SET value = ${JSON.stringify({ enabled })}::jsonb WHERE key = ${key}`;
const reason = (body: unknown) =>
  (body as { error: { details: { reason?: string } } }).error.details.reason;
const day = (n: number) =>
  new Date(Date.now() + 5.5 * 3_600_000 + n * 86_400_000).toISOString().slice(0, 10);

const HEAD = 'Item,Group,Unit,Rate,GST %,GST included';
const FIRST = [
  HEAD,
  'Hinged wardrobe,Wardrobe,sq ft,"1,450.00",18,no',
  'Loft over wardrobe,Wardrobe,sq ft,826,18,yes',
  'Site fitting,Work,lot,5000,18,no',
  'Drawer unit,Wardrobe,nos,on request,18,no',
  'Handle,Wardrobe,dozen,120,18,no',
].join('\r\n');
const file = (csv: string, extra: object = {}) => ({
  file_name: 'rates.csv',
  file_base64: Buffer.from(csv).toString('base64'),
  ...extra,
});
const check = async (csv: string, extra: object = {}, by = owner, of = firm) =>
  RateFileCheck.parse(
    (await send(by, 'post', `/firms/${of}/rate-books/check`, file(csv, extra)).expect(200)).body,
  );
const yes = (csv: string, c: RateFileCheck, extra: object = {}) => ({
  ...file(csv),
  header_row: c.header_row,
  columns: c.columns,
  defaults: c.defaults,
  name: 'City rates',
  city: 'Gurugram',
  starts_on: day(0),
  ends_on: day(60),
  expect: {
    sha256: c.sha256,
    latest_version: c.latest_version,
    ready: c.counts.ready,
    out: c.counts.choice + c.counts.refused + c.counts.left_out,
  },
  ...extra,
});
async function keep(csv: string, extra: object = {}) {
  const c = await check(csv);
  const res = await send(owner, 'post', `/firms/${firm}/rate-books`, yes(csv, c, extra));
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return FirmRateBook.parse(res.body);
}
const versions = async () =>
  FirmRateBookList.parse((await send(owner, 'get', `/firms/${firm}/rate-books`).expect(200)).body)
    .data;
const at = () => `/firms/${firm}/jobs/${job}/estimates`;
/** Puts lines of the firm's own rate file into the open draft. */
const fromFile = async (...names: string[]) => {
  const lib = RateLibrary.parse(
    (await send(owner, 'get', `/firms/${firm}/rate-library`).expect(200)).body,
  );
  const all = lib.project_types[0]!.rooms.flatMap((r) => r.items);
  const items = names.map((n) => ({ item_id: all.find((i) => i.name === n)!.id }));
  await send(owner, 'post', `${at()}/draft/add-library-items`, { items }).expect(200);
};
const draft = async () =>
  QuoteDraft.parse((await send(owner, 'get', `${at()}/draft/priced`).expect(200)).body);
const document = async (v: number) =>
  QuoteDocument.parse((await send(owner, 'get', `${at()}/${v}/document`).expect(200)).body);
const from = async (v: number) =>
  FirmQuoteRates.parse((await send(owner, 'get', `${at()}/${v}/rates`).expect(200)).body);
async function start(p: Person, name: string) {
  const f = Firm.parse(
    (await send(p, 'post', '/firms', { business_name: name }).expect(201)).body,
  ).id;
  await send(p, 'put', `/firms/${f}/details`, {
    business_name: name,
    address: 'Fixture street, Gurugram',
    state_code: null,
    gstin: '06ABCDE1234F1Z5',
    phone: null,
    email: null,
    number_prefix: 'RT',
    default_terms: '',
    payment_instructions: '',
  }).expect(200);
  const client = FirmClient.parse(
    (
      await send(p, 'post', `/firms/${f}/clients`, {
        name: 'Fixture client',
        contact: { kind: 'phone', value: '+919810012345' },
        note: '',
      }).expect(201)
    ).body,
  );
  const j = FirmJob.parse(
    (
      await send(p, 'post', `/firms/${f}/jobs`, { title: 'Bedroom', client_id: client.id }).expect(
        201,
      )
    ).body,
  ).id;
  return { f, j };
}

beforeAll(async () => {
  h = await createHarness({ rooms: 'firm-rates', valkeyDb: 13 });
  k = conversationKit(h, '9786');
  for (const f of [
    'project_record',
    'quotation_studio',
    'plan_studio',
    'plan_modules',
    'lab_firms',
  ])
    await setFlag(`features.${f}`, true);
  owner = await k.homeowner('Asha Owner', 'homeowner');
  other = await k.homeowner('Asha Rival', 'homeowner');
  ({ f: firm, j: job } = await start(owner, 'Rate Interiors'));
  ({ f: theirs } = await start(other, 'Rate Interiors Two'));
}, 180_000);
afterAll(async () => {
  await h?.close();
});
beforeEach(() => h.valkey.flushdb());

describe("a firm's own rate file", () => {
  it('is off by default', async () => {
    await send(owner, 'get', `/firms/${firm}/rate-books`).expect(404);
    await send(owner, 'post', `/firms/${firm}/rate-books/check`, file(FIRST)).expect(404);
    await send(owner, 'post', `${at()}/draft/reprice`).expect(404);
    await setFlag('features.lab_firm_rates', true);
  });

  it('shows every row with its doubts and stores nothing', async () => {
    const c = await check(FIRST);
    expect(c.counts).toEqual({ ready: 3, choice: 1, refused: 1, left_out: 0 });
    expect(c.rows.map((r) => [r.row, r.state, r.issues.map((i) => i.code)])).toEqual([
      [2, 'ready', []],
      [3, 'ready', []],
      [4, 'ready', []],
      [5, 'refused', ['rate_text']],
      [6, 'choice', ['unit_unknown']],
    ]);
    // The loft's rate has GST in it: 826 is 700 before 18 percent.
    expect(c.rows[1]).toMatchObject({ stated_paise: 82_600, rate_paise: 70_000 });
    expect(c).toMatchObject({ latest_version: null, same_file_version: null });
    expect(await versions()).toEqual([]);
  });

  it('refuses a file it cannot read, and one that is too large', async () => {
    const url = `/firms/${firm}/rate-books/check`;
    const no = await send(owner, 'post', url, {
      file_name: 'rates.xlsx',
      file_base64: Buffer.from('PK\u0003\u0004 not a sheet').toString('base64'),
    }).expect(422);
    expect(reason(no.body)).toBe('unreadable');
    await send(owner, 'post', url, {
      file_name: 'rates.pdf',
      file_base64: Buffer.from('%PDF-1.4').toString('base64'),
    }).expect(422);
    await send(owner, 'post', url, {
      file_name: 'rates.csv',
      file_base64: 'A'.repeat(2_300_000),
    }).expect(413);
    // A phone number never gets as far as a quote.
    const c = await check(`${HEAD}\nCall 98100 12345,,nos,10,18,no`);
    expect(c.rows[0]!.issues.map((i) => i.code)).toEqual(['name_contact']);
  });

  it('keeps only what was seen: another answer, file or version means looking again', async () => {
    const c = await check(FIRST);
    const url = `/firms/${firm}/rate-books`;
    const wrong = [
      yes(FIRST, c, { expect: { ...yes(FIRST, c).expect, ready: 4, out: 1 } }),
      yes(FIRST, c, {
        defaults: { unit: 'nos', gst_percent: null, gst_included: null },
        decisions: [{ row: 6, unit: 'nos' }],
      }),
      { ...yes(FIRST, c), ...file(FIRST.replace('1,450', '4,150')) },
      yes(FIRST, c, { expect: { ...yes(FIRST, c).expect, latest_version: 3 } }),
    ];
    for (const body of wrong) {
      const res = await send(owner, 'post', url, body).expect(409);
      expect(reason(res.body)).toBe('check_again');
    }
    await send(owner, 'post', url, yes(FIRST, c, { ends_on: day(-1), starts_on: day(-9) })).expect(
      400,
    );
    await send(owner, 'post', url, yes(FIRST, c, { ends_on: day(1), starts_on: day(2) })).expect(
      400,
    );
    expect(await versions()).toEqual([]);

    const made = await keep(FIRST);
    expect(made).toMatchObject({ version: 1, state: 'in_use', rates: 3, left_out: 2 });
    expect(made.rows.map((r) => [r.name, r.rate_paise, r.stated_paise])).toEqual([
      ['Hinged wardrobe', 145_000, 145_000],
      ['Loft over wardrobe', 70_000, 82_600],
      ['Site fitting', 500_000, 500_000],
    ]);
    // The same yes a second time finds a version it was not shown.
    await send(owner, 'post', url, yes(FIRST, c)).expect(409);
  });

  it('puts lines of the file into a draft at its rates', async () => {
    await fromFile('Hinged wardrobe', 'Loft over wardrobe');
    const lines = (await draft()).body.lines;
    expect(lines[0]).toMatchObject({ rate_paise: 145_000, unit: 'sq_ft', tax_rate_percent: 18 });
    expect(await from(1)).toMatchObject({
      books: [{ version: 1, ends_on: day(60), ended: false, lines: lines.length }],
      needed: 0,
      typed: 0,
    });
  });

  it('adds a library line, and keeps where a rate came from while the rate stays', async () => {
    const lib = RateLibrary.parse(
      (await send(owner, 'get', `/firms/${firm}/rate-library`).expect(200)).body,
    );
    expect(lib.project_types.map((t) => t.name)).toEqual(['Your rate file, version 1']);
    const item = lib.project_types[0]!.rooms.flatMap((r) => r.items).find(
      (i) => i.name === 'Site fitting',
    )!;
    await send(owner, 'post', `${at()}/draft/add-library-items`, {
      items: [{ item_id: item.id }],
    }).expect(200);
    const d = await draft();
    const n = d.body.lines.length;
    expect(d.body.lines.at(-1)).toMatchObject({ label: 'Site fitting', room: null });
    await send(owner, 'put', `${at()}/draft/priced`, d.body).expect(200);
    expect((await from(1)).books[0]!.lines).toBe(n);
    // A rate typed over is the firm's own word, no longer the file's.
    const typed = d.body.lines.map((l, i) => (i === n - 1 ? { ...l, rate_paise: 450_000 } : l));
    await send(owner, 'put', `${at()}/draft/priced`, { ...d.body, lines: typed }).expect(200);
    expect(await from(1)).toMatchObject({ books: [{ lines: n - 1 }], typed: 1 });
    await send(owner, 'put', `${at()}/draft/priced`, {
      ...d.body,
      place_of_supply_state_code: '06',
    }).expect(200);
    await send(owner, 'post', `${at()}/draft/finalise`, {}).expect(200);
  });

  it('leaves final quotes and open drafts at their rates when a new version comes', async () => {
    const before = await document(1);
    const d = await draft();
    await send(owner, 'put', `${at()}/draft/priced`, d.body).expect(200);
    const openBefore = await document(2);

    const next = FIRST.replace('1,450.00', '1,600.00').replace(/^Loft.*\r\n/m, '');
    const c = await check(next);
    expect(c.rows[0]).toMatchObject({ was_paise: 145_000, rate_paise: 160_000 });
    const made = await keep(next, { name: 'New city rates' });
    expect(made.version).toBe(2);
    expect((await versions()).map((v) => [v.version, v.state])).toEqual([
      [2, 'in_use'],
      [1, 'replaced'],
    ]);
    expect(await document(1)).toEqual(before);
    expect(await document(2)).toEqual(openBefore);
    expect(await from(1)).toMatchObject({ books: [{ version: 1 }], in_use: 2 });
  });

  it('takes the new rates into a draft only when asked', async () => {
    const sent = await document(1);
    const had = (await draft()).body.lines;
    const done = FirmRepriced.parse(
      (await send(owner, 'post', `${at()}/draft/reprice`).expect(200)).body,
    );
    const lofts = had.filter((l) => l.rate_paise === 70_000).length;
    expect(done).toMatchObject({ version: 2, book_version: 2, same: 1 });
    expect(done.kept).toHaveLength(lofts);
    expect(done.changed.every((x) => x.was_paise === 145_000 && x.now_paise === 160_000)).toBe(
      true,
    );
    expect(done.changed.length).toBeGreaterThan(0);
    const now = (await draft()).body.lines;
    expect(now.map((l) => l.quantity)).toEqual(had.map((l) => l.quantity));
    expect(now[0]!.rate_paise).toBe(160_000);
    expect(await document(1)).toEqual(sent);
  });

  it('writes the rate with GST in it when the prices of the quote include GST', async () => {
    const d = await draft();
    await send(owner, 'put', `${at()}/draft/priced`, { ...d.body, gst_mode: 'inclusive' }).expect(
      200,
    );
    await send(owner, 'post', `${at()}/draft/reprice`).expect(200);
    expect((await draft()).body.lines[0]!.rate_paise).toBe(188_800);
    await send(owner, 'put', `${at()}/draft/priced`, {
      ...(await draft()).body,
      gst_mode: 'exclusive',
    }).expect(200);
    await send(owner, 'post', `${at()}/draft/reprice`).expect(200);
    expect((await draft()).body.lines[0]!.rate_paise).toBe(160_000);
  });

  it('gives back the version as a file that reads the same', async () => {
    const out = FirmRateExport.parse(
      (await send(owner, 'get', `/firms/${firm}/rate-books/1/export`).expect(200)).body,
    );
    const c = await check(out.csv);
    expect(c.counts).toEqual({ ready: 3, choice: 0, refused: 0, left_out: 0 });
    expect(c.rows.map((r) => r.rate_paise)).toEqual([145_000, 70_000, 500_000]);
  });

  it('says "Rate needed" when the last day has passed, and never uses an older version', async () => {
    await h.db.sql.begin(async (tx) => {
      await tx`ALTER TABLE firm_rate_books DISABLE TRIGGER firm_rate_books_frozen`;
      await tx`UPDATE firm_rate_books SET starts_on = ${day(-30)}, ends_on = ${day(-1)}
                WHERE firm_id = ${firm} AND version = 2`;
      await tx`ALTER TABLE firm_rate_books ENABLE TRIGGER firm_rate_books_frozen`;
    });
    expect((await versions()).map((v) => v.state)).toEqual(['ended', 'replaced']);
    expect((await from(2)).in_use).toBeNull();
    const res = await send(owner, 'post', `${at()}/draft/reprice`).expect(409);
    expect(reason(res.body)).toBe('rates_ended');
    const lib = RateLibrary.parse((await send(owner, 'get', `/firms/${firm}/rate-library`)).body);
    expect(lib.project_types).toEqual([]);
  });

  it('goes back to the version before when the newest is withdrawn, and changes no quote', async () => {
    const sent = await document(1);
    const list = FirmRateBookList.parse(
      (await send(owner, 'post', `/firms/${firm}/rate-books/2/withdraw`).expect(200)).body,
    ).data;
    expect(list.map((v) => v.state)).toEqual(['withdrawn', 'in_use']);
    await send(owner, 'post', `/firms/${firm}/rate-books/2/withdraw`).expect(200);
    await send(owner, 'post', `/firms/${firm}/rate-books/1/withdraw`).expect(200);
    expect((await versions()).map((v) => v.state)).toEqual(['withdrawn', 'withdrawn']);
    expect(await document(1)).toEqual(sent);
    expect((await from(1)).books[0]).toMatchObject({ version: 1, withdrawn: true });
    const res = await send(owner, 'post', `${at()}/draft/reprice`).expect(409);
    expect(reason(res.body)).toBe('no_rates');
  });

  it('starts a later version on its day', async () => {
    await keep(FIRST, { starts_on: day(5) });
    expect((await versions())[0]!.state).toBe('not_started');
    expect((await from(1)).in_use).toBeNull();
  });

  it('shows another firm nothing, and takes no rate of another firm', async () => {
    for (const path of ['', '/1', '/1/export'])
      await send(other, 'get', `/firms/${firm}/rate-books${path}`).expect(404);
    await send(other, 'get', `/firms/${theirs}/rate-books/1`).expect(404);
    expect((await check(FIRST, {}, other, theirs)).same_file_version).toBeNull();
    const own = await check(FIRST, {}, other, theirs);
    await send(other, 'post', `/firms/${theirs}/rate-books`, yes(FIRST, own)).expect(201);
  });

  it('writes no rate and no file name into the audit trail', async () => {
    const rows = await h.db.sql<{ action: string; after: unknown }[]>`
      SELECT action, after FROM audit_log WHERE action LIKE 'firm.rates_%'`;
    expect(new Set(rows.map((r) => r.action))).toEqual(
      new Set(['firm.rates_added', 'firm.rates_exported', 'firm.rates_withdrawn']),
    );
    expect(JSON.stringify(rows)).not.toMatch(/rates\.csv|1450|145000|wardrobe/i);
  });
});

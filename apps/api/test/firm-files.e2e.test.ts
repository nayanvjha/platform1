import {
  Firm,
  FirmClient,
  FirmFile,
  FirmFileExport,
  FirmJob,
  FirmMember,
  QuoteDocument,
} from '@tatva/contracts';
import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { conversationKit } from './conversations';
import { createHarness, type Harness } from './harness';
import { bearer } from './member';

/**
 * The one document behind a firm's PDF, its Excel file and the preview. Every name, rate and
 * amount is a made-up fixture. The markers stand where a firm keeps what its client must not see.
 */
let h: Harness;
let k: ReturnType<typeof conversationKit>;
type Person = { token: string; userId: string };
type Method = 'get' | 'post' | 'put';
let owner: Person;
let viewer: Person;
let designer: Person;
let rival: Person;
let firm: string;
let rivalFirm: string;
let job: string;
let at: string;
const PRIVATE = ['PRIVATE-CLIENT-NOTE', 'PRIVATE-LINE-NOTE', 'PRIVATE-REASON', 'PRIVATE-RATE-LIST'];

const send = (p: Person, m: Method, path: string, body?: object) => {
  const r = request(h.app.getHttpServer())[m](`/api/v1${path}`).set(bearer(p.token));
  return body ? r.send(body) : r;
};
const setFlag = (key: string, enabled: boolean) =>
  h.db.sql`UPDATE settings SET value = ${JSON.stringify({ enabled })}::jsonb WHERE key = ${key}`;
const client = async (v: number, by = owner) =>
  FirmFile.parse((await send(by, 'get', `${at}/${v}/client-copy`).expect(200)).body);

const HINDI = 'अलमारी के दरवाज़े, सागौन';
const LONG =
  'Wardrobe shutters in 18 mm boiling water proof plywood with matt laminate outside, off-white inside';
const line = (i: number) => ({
  line_key: randomUUID(),
  room: i < 60 ? 'Main bedroom' : i < 90 ? 'बच्चों का कमरा' : null,
  kind: 'item',
  label: i === 0 ? '=SUM(A1:A9)*2' : i === 1 ? HINDI : i === 2 ? LONG : `Made-up item ${i + 1}`,
  unit: i % 3 === 0 ? 'sq_ft' : 'nos',
  rate_paise: 10_050 + i * 1_337,
  spec: i === 3 ? { note: PRIVATE[1] } : null,
  source: null,
  description: i % 7 === 0 ? 'With fittings, as shown on the drawing' : null,
  pricing_method: 'unit',
  quantity: i % 3 === 0 ? Math.round((12.35 + i) * 100) / 100 : 1 + (i % 4),
  length: null,
  width: null,
  discount: i === 5 ? { kind: 'percent', percent: 7.5 } : null,
  tax_treatment: i === 6 ? 'exempt' : 'taxable',
  tax_rate_percent: i === 6 ? null : i % 5 === 0 ? 5 : 18,
});
const body = (lines: object[]) => ({
  lines,
  payment_terms: 'Half at the start, the rest when the work is handed over.',
  gst_mode: 'exclusive',
  place_of_supply_state_code: '06',
  document_discount: { kind: 'fixed', amount_paise: 150_055 },
  round_to_rupee: false,
  valid_until: null,
});
const lines = Array.from({ length: 100 }, (_, i) => line(i));
const save = (name: string, file: FirmFile) => {
  if (process.env.FIRM_FILE_OUT)
    writeFileSync(`${process.env.FIRM_FILE_OUT}/${name}.json`, JSON.stringify(file, null, 1));
};

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 13, serviceLogin: true });
  k = conversationKit(h, '9789');
  for (const f of ['project_record', 'quotation_studio', 'plan_studio', 'lab_firms'])
    await setFlag(`features.${f}`, true);
  await h.db.sql`UPDATE settings SET value = value || '{"project_export_per_day":1000}'::jsonb
                  WHERE key = 'limits.rate'`;
  owner = await k.homeowner('Asha Owner', 'homeowner');
  viewer = await k.homeowner('Vik Viewer', 'homeowner');
  designer = await k.homeowner('Dev Designer', 'homeowner');
  rival = await k.homeowner('Ravi Rival', 'homeowner');
  const start = async (p: Person, business_name: string) =>
    Firm.parse((await send(p, 'post', '/firms', { business_name }).expect(201)).body).id;
  firm = await start(owner, 'Neem Interiors');
  rivalFirm = await start(rival, 'Other Interiors');
  await send(owner, 'put', `/firms/${firm}/details`, {
    business_name: 'Neem Interiors',
    address: '12 Made-up Road, Gurugram',
    state_code: null,
    gstin: '06ABCDE1234F1Z5',
    phone: '+91 90000 00000',
    email: null,
    number_prefix: 'NEEM',
    default_terms: 'Colours can differ a little from the sample.',
    payment_instructions: 'By bank transfer to the firm.',
  }).expect(200);
  for (const [p, role] of [
    [viewer, 'viewer'],
    [designer, 'designer'],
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
        name: 'रवि कुमार',
        contact: null,
        note: PRIVATE[0],
      }).expect(201)
    ).body,
  );
  job = FirmJob.parse(
    (
      await send(owner, 'post', `/firms/${firm}/jobs`, {
        title: 'Two bedrooms, Sector 57',
        client_id: c.id,
      }).expect(201)
    ).body,
  ).id;
  at = `/firms/${firm}/jobs/${job}/estimates`;
}, 120_000);
afterAll(async () => {
  await h?.close();
});
beforeEach(() => h.valkey.flushdb());

describe('a file of a firm', () => {
  it('is off by default', async () => {
    await send(owner, 'put', `${at}/draft/priced`, body(lines)).expect(200);
    await send(owner, 'get', `${at}/1/client-copy`).expect(404);
    await send(owner, 'post', `${at}/1/internal-copy`).expect(404);
    await setFlag('features.lab_firm_exports', true);
  });

  it('marks a draft without a rate Incomplete, lets it be read and refuses to make it final', async () => {
    const without = lines.map((l, i) => (i === 4 || i === 9 ? { ...l, rate_paise: 0 } : l));
    await send(owner, 'put', `${at}/draft/priced`, body(without)).expect(200);
    const file = await client(1);
    expect(file.draft).toBe(true);
    expect(file.missing).toContain('Rate needed on 2 lines.');
    expect(file.marks.filter((m) => m.marks.includes('rate_needed'))).toHaveLength(2);
    save('incomplete', file);
    await send(owner, 'post', `${at}/1/client-copy`, { format: 'pdf' }).expect(202);
    await send(owner, 'post', `${at}/draft/finalise`, {}).expect((r) =>
      expect(r.status).toBeGreaterThanOrEqual(400),
    );
    await send(owner, 'post', `${at}/1/shares`, {}).expect(409);
  });

  it('says what is included, left out and by others, in the words of the firm', async () => {
    await send(owner, 'put', `${at}/draft/priced`, body(lines)).expect(200);
    const rows = [
      { category: 'cabinets', state: 'included', note: null },
      { category: 'electrical', state: 'by_others', note: 'By the electrician you choose' },
    ];
    const scope = { rows, front_area: null };
    expect((await client(1)).scope).toEqual([]);
    const res = await send(owner, 'put', `${at}/draft/scope`, scope).expect(200);
    expect(FirmFile.parse(res.body).scope.map((s) => s.state)).toEqual(['included', 'by_others']);
    await send(viewer, 'put', `${at}/draft/scope`, scope).expect(403);
  });

  it('has the total the version was kept with, to the paisa', async () => {
    const final = QuoteDocument.parse(
      (await send(owner, 'post', `${at}/draft/finalise`, {}).expect(200)).body,
    );
    const [kept] = await h.db.sql<{ total: string }[]>`
      SELECT total_paise AS total FROM project_estimates WHERE project_id = ${job} AND version = 1`;
    const file = await client(1);
    expect(file.quote.totals.total.paise).toBe(Number(kept!.total));
    expect(file.quote.totals).toEqual(final.totals);
    expect(file.quote.rooms.flatMap((r) => r.lines)).toHaveLength(100);
    expect(file).toMatchObject({ draft: false, missing: [], change: null, internal: null });
    save('client-1', file);
    // The same version has the same check each time it is asked for.
    expect((await client(1)).content_hash).toBe(file.content_hash);
    await send(owner, 'put', `${at}/draft/scope`, { rows: [], front_area: null }).expect(409);
  });

  it('says what changed since the last final version, and the parts add up', async () => {
    const next = lines
      .filter((_, i) => i !== 20)
      .map((l, i) => (i === 10 ? { ...l, quantity: 9 } : l));
    const added = { ...line(200), line_key: randomUUID(), label: 'A loft above the wardrobe' };
    await send(owner, 'put', `${at}/draft/priced`, body([...next, added])).expect(200);
    await h.db.sql`UPDATE project_estimate_lines SET source = ${JSON.stringify({
      kind: 'plan',
      plan_id: randomUUID(),
      plan_version: 3,
      boq_line_id: 'x',
      caution: true,
    })}::jsonb WHERE project_id = ${job} AND version = 2 AND line_no = 8`;
    await send(owner, 'post', `${at}/draft/finalise`, { change_reason: PRIVATE[2] }).expect(200);
    const file = await client(2);
    const c = file.change!;
    expect(c.from_version).toBe(1);
    expect(c.lines.map((l) => l.kind).sort()).toEqual(['added', 'changed', 'removed']);
    expect(c.lines.reduce((a, l) => a + l.difference.paise, 0) + c.rest.paise).toBe(
      c.difference.paise,
    );
    expect(c.from_total.paise + c.difference.paise).toBe(file.quote.totals.total.paise);
    expect(file.marks).toEqual([{ line_id: expect.any(String), marks: ['estimated'] }]);
    save('client-2', file);
  });

  it('never gives a client copy what only the firm may know', async () => {
    const [book] = await h.db.sql<{ id: string }[]>`
      INSERT INTO firm_rate_books (firm_id, version, name, starts_on, ends_on, file_name, file_sha256, left_out)
      VALUES (${firm}, 1, ${PRIVATE[3]!}, '2026-01-01', '2026-06-30', 'r.csv', ${'a'.repeat(64)}, 0)
      RETURNING id`;
    const [row] = await h.db.sql<{ id: string }[]>`
      INSERT INTO firm_rate_rows (book_id, firm_id, row_no, item_key, name, unit, stated_paise, gst_included,
                                  rate_paise, tax_treatment, tax_rate_percent)
      VALUES (${book!.id}, ${firm}, 1, 'k', 'Shutter', 'nos', 100, false, 100, 'taxable', 18) RETURNING id`;
    await send(owner, 'put', `${at}/draft/priced`, body(lines)).expect(200);
    await h.db.sql`UPDATE project_estimate_lines SET rate_item_id = ${row!.id}
                    WHERE project_id = ${job} AND version = 3 AND line_no = 2`;
    await send(owner, 'post', `${at}/draft/finalise`, { change_reason: PRIVATE[2] }).expect(200);
    const made = FirmFileExport.parse(
      (await send(owner, 'post', `${at}/3/internal-copy`).expect(202)).body,
    );
    const [kept] = await h.db.sql<{ document: unknown; kind: string }[]>`
      SELECT document, kind FROM project_estimate_exports WHERE id = ${made.id}`;
    expect(kept!.kind).toBe('internal_xlsx');
    const inside = FirmFile.parse(kept!.document);
    const text = JSON.stringify(inside);
    for (const p of PRIVATE.slice(1)) expect(text, p).toContain(p);
    expect(text).toContain('ended on 30 Jun 2026, before this quote');
    save('internal-3', inside);
    const outside = await client(3);
    for (const p of [...PRIVATE, book!.id, row!.id])
      expect(JSON.stringify(outside), p).not.toContain(p);
    // Both say the same of the quote.
    expect(inside.quote).toEqual(outside.quote);
    expect(inside.content_hash).toBe(outside.content_hash);
  });

  it('gives each person what their work needs, and a link for five minutes', async () => {
    const open = async (p: Person, id: string, path = at) =>
      (await send(p, 'get', `${path}/3/files/${id}`)).status;
    const [internal] = await h.db.sql<{ id: string }[]>`
      SELECT id FROM project_estimate_exports WHERE kind = 'internal_xlsx'`;
    const pdf = FirmFileExport.parse(
      (await send(viewer, 'post', `${at}/3/client-copy`, { format: 'pdf' })).body,
    );
    const xlsx = FirmFileExport.parse(
      (await send(viewer, 'post', `${at}/3/client-copy`, { format: 'xlsx' }).expect(202)).body,
    );
    expect(xlsx.id).not.toBe(pdf.id);
    expect(xlsx.file_name).toBe('quote-v3.xlsx');
    expect(await open(viewer, pdf.id)).toBe(200);
    await send(viewer, 'post', `${at}/3/internal-copy`).expect(403);
    expect(await open(viewer, internal!.id)).toBe(403);
    // The older PDF route never finds it either, whoever asks.
    await send(viewer, 'get', `${at}/3/exports/${internal!.id}`).expect(404);
    await send(owner, 'get', `${at}/3/exports/${internal!.id}`).expect(404);
    expect(await open(rival, pdf.id)).toBe(404);
    expect(await open(rival, pdf.id, `/firms/${rivalFirm}/jobs/${job}/estimates`)).toBe(404);
    await send(rival, 'get', `${at}/3/client-copy`).expect(404);

    const key = `exports/estimates/firms/${firm}/${pdf.id}.pdf`;
    const [file] = await h.db.sql<{ id: string }[]>`
      INSERT INTO files (owner_user_id, firm_id, purpose, storage_key, mime, size_bytes, scan_status,
                         exif_stripped, moderation_status)
      VALUES (${viewer.userId}, ${firm}, 'project_export', ${key}, 'application/pdf', 5, 'clean', true, 'approved')
      RETURNING id`;
    await h.db.sql`UPDATE project_estimate_exports SET status = 'ready', file_id = ${file!.id},
                          document = NULL WHERE id = ${pdf.id}`;
    const ready = FirmFileExport.parse(
      (await send(viewer, 'get', `${at}/3/files/${pdf.id}`).expect(200)).body,
    );
    const left = Date.parse(ready.url_expires_at!) - Date.now();
    expect(left).toBeGreaterThan(200_000);
    expect(left).toBeLessThanOrEqual(300_000);
    expect(new URL(ready.url!).searchParams.get('X-Amz-Expires')).toBe('300');
  });

  it('is not for staff who do not see prices', async () => {
    const res = await send(designer, 'get', `${at}/3/client-copy`);
    expect(res.status).toBe(403);
  });
});

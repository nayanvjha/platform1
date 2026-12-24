import { randomUUID } from 'node:crypto';
import { JobQuoteCompare, QuoteDocument, quoteDifference } from '@tatva/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { conversationKit } from './conversations';
import { createHarness, type Harness } from './harness';
import { bearer } from './member';

/**
 * INT-04 AC-6 and AC-8: the priced draft is quick with twenty lines, and three quotes for one home
 * line up room by room with the same money as each quote's own document. TEST FIXTURES only.
 */
let h: Harness;
let k: ReturnType<typeof conversationKit>;
type Pro = Awaited<ReturnType<ReturnType<typeof conversationKit>['verifiedPro']>>;
let client: { token: string; userId: string };
let homeId: string;
const quotes: { pro: Pro; job: string }[] = [];
const server = () => h.app.getHttpServer();
const API = '/api/v1';
const as = (token: string) => ({
  get: (p: string) => request(server()).get(`${API}${p}`).set(bearer(token)),
  put: (p: string, b: object) => request(server()).put(`${API}${p}`).set(bearer(token)).send(b),
  post: (p: string, b: object = {}) =>
    request(server()).post(`${API}${p}`).set(bearer(token)).send(b),
});

const line = (room: string | null, i: number, more: object = {}) => ({
  room,
  kind: 'item',
  label: `Fixture line ${i}`,
  unit: 'nos',
  rate_paise: 10_000 + i * 333,
  spec: null,
  source: null,
  description: null,
  pricing_method: 'unit',
  quantity: 1 + (i % 4),
  length: null,
  width: null,
  discount: null,
  tax_treatment: 'taxable',
  tax_rate_percent: i % 3 ? 18 : 5,
  ...more,
});
const draft = (lines: object[], more: object = {}) => ({
  lines,
  payment_terms: 'As agreed',
  gst_mode: 'exclusive',
  place_of_supply_state_code: '06',
  document_discount: null,
  round_to_rupee: false,
  valid_until: null,
  ...more,
});

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 9 });
  k = conversationKit(h, '9886');
  for (const f of ['project_record', 'quotation_studio'])
    await h.db.sql`UPDATE settings SET value = '{"enabled":true}'::jsonb
                    WHERE key = ${`features.${f}`}`;
  client = await k.homeowner('Asha Rao', 'homeowner');
  const [home] = await h.db.sql<{ id: string }[]>`
    INSERT INTO home_projects (owner_user_id, name) VALUES (${client.userId}, 'Flat') RETURNING id`;
  homeId = home!.id;
  for (const name of ['Meera Shah', 'Kabir Works', 'Third Studio']) {
    const pro = await k.verifiedPro(name);
    const chat = (await k.enquire(client.token, pro.proId)).conversation.id;
    await as(pro.token)
      .post(`/conversations/${chat}/messages`, { body: 'Hello.', client_msg_id: randomUUID() })
      .expect(201);
    const job = (
      await as(pro.token).post(`/conversations/${chat}/projects`, { title: 'Flat' }).expect(201)
    ).body as { id: string };
    await h.db.sql`UPDATE projects SET home_project_id = ${homeId} WHERE id = ${job.id}`;
    await as(pro.token)
      .put('/pro/quote-profile', {
        business_name: name,
        address: 'Fixture street, Gurugram',
        state_code: null,
        gstin: '06ABCDE1234F1Z5',
        phone: null,
        email: null,
        logo_file_id: null,
        number_prefix: 'QT',
        default_terms: 'Fixture terms',
        payment_instructions: '',
      })
      .expect(200);
    quotes.push({ pro, job: job.id });
  }
  await h.db.sql`UPDATE users SET active_role = 'homeowner' WHERE id = ${client.userId}`;
}, 120_000);
afterAll(async () => {
  await h?.close();
});

describe('quotes for one home', () => {
  it('prices a draft of twenty lines within 400 ms at the median of twenty saves (AC-6)', async () => {
    const { pro, job } = quotes[0]!;
    const rooms = ['Kitchen', 'Living room', 'Bedroom', 'Bathroom'];
    const times: number[] = [];
    for (let run = 0; run < 20; run += 1) {
      const body = draft(
        Array.from({ length: 20 }, (_, i) =>
          line(rooms[i % 4]!, i, { rate_paise: 10_000 + i * 333 + run }),
        ),
      );
      const at = performance.now();
      const res = await as(pro.token).put(`/projects/${job}/estimates/draft/priced`, body);
      times.push(performance.now() - at);
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      const doc = QuoteDocument.parse(res.body);
      expect(doc.rooms.flatMap((r) => r.lines)).toHaveLength(20);
    }
    times.sort((a, b) => a - b);
    expect((times[9]! + times[10]!) / 2).toBeLessThanOrEqual(400);
  });

  it('lines up three quotes by room with no difference from their documents (AC-8)', async () => {
    // Room names in different cases and spacing, a room only one quote has, lines with no room,
    // discounts, mixed tax rates, rounding: the ways three real quotes differ.
    const bodies = [
      draft([
        line('Kitchen', 1),
        line('Kitchen', 2, { discount: { kind: 'percent', percent: 7.5 } }),
        line('Living room', 3),
        line(null, 4),
      ]),
      draft([line(' kitchen ', 5), line('LIVING ROOM', 6), line('Pooja', 7)], {
        round_to_rupee: true,
      }),
      draft([line('Living Room', 8), line('Kitchen', 9), line('kitchen', 10), line(null, 11)], {
        document_discount: { kind: 'percent', percent: 3 },
      }),
    ];
    const docs: QuoteDocument[] = [];
    for (const [i, { pro, job }] of quotes.entries()) {
      const est = `/projects/${job}/estimates`;
      await as(pro.token).put(`${est}/draft/priced`, bodies[i]!).expect(200);
      await as(pro.token).post(`${est}/draft/send`).expect(200);
      docs.push(
        QuoteDocument.parse((await as(client.token).get(`${est}/1/document`).expect(200)).body),
      );
    }
    const seen = JobQuoteCompare.parse(
      (
        await as(client.token)
          .get(
            `/home-projects/${homeId}/quotes/compare?job_ids=${quotes.map((q) => q.job).join(',')}`,
          )
          .expect(200)
      ).body,
    );
    const paise = (n: { paise: number } | null) => n && n.paise;
    expect(seen.jobs.map((j) => [j.total.paise, j.tax.paise, j.discount.paise])).toEqual(
      docs.map((d) => [d.totals.total.paise, d.totals.tax.paise, d.totals.discount.paise]),
    );
    const key = (r: string | null) => r && r.trim().toLowerCase();
    expect(seen.rooms.map((r) => key(r.room))).toEqual(['kitchen', 'living room', null, 'pooja']);
    for (const row of seen.rooms) {
      const own = docs.map((d) => {
        const same = d.rooms.filter((r) => key(r.room) === key(row.room));
        return same.length ? same.reduce((n, r) => n + r.total.paise, 0) : null;
      });
      expect(row.totals.map(paise), row.room ?? 'no room').toEqual(own);
      expect(row.differences, row.room ?? 'no room').toEqual(
        own.map((t, n) =>
          n === 0 || t === null || own[0] == null ? null : quoteDifference(t, own[0]),
        ),
      );
    }
  });
});

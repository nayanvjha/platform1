import { randomUUID } from 'node:crypto';
import { JobQuoteCompare, QuoteDocument, QuoteShareCreated, RateLibrary } from '@tatva/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { conversationKit } from './conversations';
import { createHarness, type Harness } from './harness';
import { bearer } from './member';

/**
 * INT-04: rate library ownership, the priced draft, numbering, acceptance with a fee option, share
 * links that never accept and name no client, and the switch. TEST FIXTURES only.
 */
let h: Harness;
let k: ReturnType<typeof conversationKit>;
let pro: Awaited<ReturnType<ReturnType<typeof conversationKit>['verifiedPro']>>;
let rival: typeof pro;
let client: { token: string; userId: string };
const jobs: string[] = [];
const server = () => h.app.getHttpServer();
const API = '/api/v1';
const setFlag = (key: string, enabled: boolean) =>
  h.db.sql`UPDATE settings SET value = ${JSON.stringify({ enabled })}::jsonb WHERE key = ${key}`;
const as = (token: string) => ({
  get: (p: string) => request(server()).get(`${API}${p}`).set(bearer(token)),
  put: (p: string, b: object) => request(server()).put(`${API}${p}`).set(bearer(token)).send(b),
  post: (p: string, b: object = {}) =>
    request(server()).post(`${API}${p}`).set(bearer(token)).send(b),
  del: (p: string) => request(server()).delete(`${API}${p}`).set(bearer(token)),
});

const profile = {
  business_name: 'Shah Interiors',
  address: 'Fixture street, Gurugram',
  state_code: null,
  gstin: '06ABCDE1234F1Z5',
  phone: null,
  email: null,
  logo_file_id: null,
  number_prefix: 'QT',
  default_terms: 'Fixture terms',
  payment_instructions: '',
};
const draft = {
  lines: [
    {
      room: 'Kitchen',
      kind: 'item',
      label: 'Base cabinets',
      unit: 'nos',
      rate_paise: 100_000,
      spec: null,
      source: null,
      description: null,
      pricing_method: 'unit',
      quantity: 2,
      length: null,
      width: null,
      discount: null,
      tax_treatment: 'taxable',
      tax_rate_percent: 18,
      amount_paise: 1,
    },
  ],
  total_paise: 1,
  payment_terms: 'As agreed',
  gst_mode: 'exclusive',
  place_of_supply_state_code: '06',
  document_discount: null,
  round_to_rupee: false,
  valid_until: null,
};

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 9 });
  k = conversationKit(h, '9884');
  await setFlag('features.project_record', true);
  await setFlag('features.quotation_studio', true);
  await h.db.sql`UPDATE settings SET value = value || '{"project_create_per_day":1000}'::jsonb
                  WHERE key = 'limits.rate'`;
  pro = await k.verifiedPro('Meera Shah');
  rival = await k.verifiedPro('Rival Pro');
  client = await k.homeowner('Asha Rao', 'homeowner');
  const chat = (await k.enquire(client.token, pro.proId)).conversation.id;
  await as(pro.token)
    .post(`/conversations/${chat}/messages`, {
      body: 'Happy to help.',
      client_msg_id: randomUUID(),
    })
    .expect(201);
  const made = await as(pro.token)
    .post(`/conversations/${chat}/projects`, { title: 'Kitchen' })
    .expect(201);
  jobs.push((made.body as { id: string }).id);
});
afterAll(async () => {
  await h?.close();
});

describe('quotation studio', () => {
  it('keeps each professional to their own library', async () => {
    const mine = RateLibrary.parse((await as(pro.token).get('/pro/rate-library').expect(200)).body);
    expect(mine.project_types.length).toBeGreaterThan(0);
    const room = mine.project_types[0]!.rooms[0]!;
    expect(room.items).toEqual([]);
    const item = {
      room_id: room.id,
      category: '',
      name: 'Loft',
      description: '',
      pricing_method: 'unit',
      unit: 'nos',
      rate_paise: 50_000,
      tax_treatment: 'taxable',
      tax_rate_percent: 18,
      material_spec: '',
      labour_spec: '',
      sort_order: 0,
    };
    await as(rival.token).post('/pro/rate-library/items', item).expect(404);
    const made = (await as(pro.token).post('/pro/rate-library/items', item).expect(201)).body;
    await request(server())
      .patch(`${API}/pro/rate-library/items/${(made as { id: string }).id}`)
      .set(bearer(rival.token))
      .send({ rate_paise: 1 })
      .expect(404);
    const theirs = RateLibrary.parse((await as(rival.token).get('/pro/rate-library')).body);
    expect(JSON.stringify(theirs)).not.toContain('Loft');
  });

  it('computes the draft itself and ignores figures a client sends', async () => {
    await as(pro.token).put('/pro/quote-profile', profile).expect(200);
    const res = await as(pro.token)
      .put(`/projects/${jobs[0]}/estimates/draft/priced`, draft)
      .expect(200);
    const doc = QuoteDocument.parse(res.body);
    expect(doc.totals.total.paise).toBe(236_000);
    expect(doc.tax_rows[0]).toMatchObject({ cgst: { paise: 18_000 }, sgst: { paise: 18_000 } });
    expect(doc.rooms[0]!.lines[0]!.amount.paise).toBe(200_000);
  });

  it('numbers on send, then accepts only from the signed-in client with the chosen fee', async () => {
    const job = jobs[0]!;
    const fees = await as(pro.token)
      .put(`/projects/${job}/estimates/draft/fee-options`, {
        options: [
          {
            title: 'Fixed design fee',
            basis: { method: 'fixed', amount_paise: 1_000_000 },
            tax: { treatment: 'taxable', rate_percent: 18 },
            scope: '',
            deliverables: '',
            exclusions: '',
          },
        ],
      })
      .expect(200);
    const option = QuoteDocument.parse(fees.body).fee_options[0]!;
    expect(option.total.paise).toBe(1_180_000);
    await as(pro.token).post(`/projects/${job}/estimates/draft/send`).expect(200);
    const doc = QuoteDocument.parse(
      (await as(client.token).get(`/projects/${job}/estimates/1/document`).expect(200)).body,
    );
    expect(doc.quote_number).toMatch(/^QT\/\d{4}-\d{2}\/0001$/);

    const made = QuoteShareCreated.parse(
      (await as(pro.token).post(`/projects/${job}/estimates/1/shares`).expect(201)).body,
    );
    const link = `${API}/quote-links/${made.token}`;
    const open = await request(server()).get(link).expect(200);
    const text = JSON.stringify(open.body);
    expect(text).not.toContain('Asha');
    expect(text).not.toMatch(/\+91\d{10}/);
    await request(server())
      .post(`${link}/indicate`)
      .send({ fee_option_id: option.fee_option_id })
      .expect(200);
    const [still] = await h.db.sql<{ status: string }[]>`
      SELECT status FROM project_estimates WHERE project_id = ${job} AND version = 1`;
    expect(still!.status).toBe('sent');
    await as(pro.token).del(`/projects/${job}/estimates/1/shares/${made.share.id}`).expect(204);
    await request(server()).get(link).expect(404);

    const answer = { version: 1, total_paise: 236_000, fee_option_id: option.fee_option_id };
    await as(pro.token).post(`/projects/${job}/estimates/1/accept`, answer).expect(403);
    await h.db.sql`UPDATE users SET active_role = 'homeowner' WHERE id = ${client.userId}`;
    await as(client.token).post(`/projects/${job}/estimates/1/accept`, answer).expect(200);
    const choices = await h.db.sql<{ kind: string }[]>`
      SELECT kind FROM project_estimate_fee_choices WHERE project_id = ${job} ORDER BY at`;
    expect(choices.map((c) => c.kind)).toEqual(['indicated', 'accepted']);
  });

  it('keeps a sent version as it was, takes two-decimal sizes and copies library items', async () => {
    const job = jobs[0]!;
    const path = `/projects/${job}/estimates`;
    const two = {
      ...draft,
      lines: [
        { ...draft.lines[0]!, quantity: 1.15, rate_paise: 10_000, tax_rate_percent: 0 },
        {
          ...draft.lines[0]!,
          label: 'Wall panel',
          unit: 'sq_ft',
          pricing_method: 'area',
          quantity: null,
          length: 12.55,
          width: 2.4,
          rate_paise: 100,
          tax_rate_percent: 0,
        },
      ],
    };
    const before = (await as(pro.token).get(`${path}/1/document`).expect(200)).body as unknown;
    const second = QuoteDocument.parse(
      (await as(pro.token).put(`${path}/draft/priced`, two).expect(200)).body,
    );
    // 1.15 x 100.00 = 115.00; 12.55 x 2.4 = 30.12 sq ft x 1.00 = 30.12.
    expect([second.version, second.totals.total.paise]).toEqual([2, 14_512]);
    const lib = RateLibrary.parse((await as(pro.token).get('/pro/rate-library')).body);
    const loft = lib.project_types
      .flatMap((t) => t.rooms)
      .flatMap((r) => r.items)
      .find((i) => i.name === 'Loft')!;
    const added = QuoteDocument.parse(
      (
        await as(pro.token)
          .post(`${path}/draft/add-library-items`, { items: [{ item_id: loft.id }] })
          .expect(200)
      ).body,
    );
    expect(added.totals.total.paise).toBe(14_512 + 59_000);
    const after = (await as(pro.token).get(`${path}/1/document`).expect(200)).body as unknown;
    expect({ ...(after as object), status: null }).toEqual({ ...(before as object), status: null });
  });

  it('shows a job to its two people only, and compares only the owner’s jobs', async () => {
    const job = jobs[0]!;
    const path = `/projects/${job}/estimates/1`;
    const other = await k.homeowner('Other Client', 'homeowner');
    for (const who of [rival.token, other.token]) {
      await as(who).get(`${path}/document`).expect(404);
    }
    await as(rival.token).get(`${path}/shares`).expect(404);
    await as(rival.token).post(`${path}/shares`).expect(404);
    await as(client.token).get(`${path}/shares`).expect(403);
    await as(pro.token).get(`${path}/shares`).expect(200);

    const [home] = await h.db.sql<{ id: string }[]>`
      INSERT INTO home_projects (owner_user_id, name) VALUES (${client.userId}, 'Flat') RETURNING id`;
    await h.db.sql`UPDATE projects SET home_project_id = ${home!.id} WHERE id = ${job}`;
    const compare = `/home-projects/${home!.id}/quotes/compare?job_ids=${job}`;
    const seen = JobQuoteCompare.parse((await as(client.token).get(compare).expect(200)).body);
    expect(seen.jobs.map((j) => j.total.paise)).toEqual([236_000]);
    expect(seen.rooms).toEqual([
      { room: 'kitchen', totals: [expect.objectContaining({ paise: 200_000 })] },
    ]);
    await h.db.sql`UPDATE users SET active_role = 'homeowner' WHERE id = ${other.userId}`;
    await as(other.token).get(compare).expect(404);
  });

  it('refuses acceptance after the last day', async () => {
    const chat = (await k.enquire(client.token, rival.proId)).conversation.id;
    await as(rival.token)
      .post(`/conversations/${chat}/messages`, { body: 'Hello.', client_msg_id: randomUUID() })
      .expect(201);
    const job = (
      (await as(rival.token).post(`/conversations/${chat}/projects`, { title: 'Bath' }).expect(201))
        .body as { id: string }
    ).id;
    const path = `/projects/${job}/estimates`;
    await as(rival.token).put('/pro/quote-profile', profile).expect(200);
    await as(rival.token).put(`${path}/draft/priced`, draft).expect(200);
    await as(rival.token).post(`${path}/draft/send`).expect(200);
    // A sent version is frozen for everyone, so the clock is moved by lifting the trigger.
    await h.db.sql`ALTER TABLE project_estimates DISABLE TRIGGER USER`;
    await h.db
      .sql`UPDATE project_estimates SET valid_until = current_date - 2 WHERE project_id = ${job}`;
    await h.db.sql`ALTER TABLE project_estimates ENABLE TRIGGER USER`;
    const res = await as(client.token)
      .post(`${path}/1/accept`, { version: 1, total_paise: 236_000 })
      .expect(409);
    expect(JSON.stringify(res.body)).toContain('expired');
  });

  it('gives sends made at the same moment their own numbers, in order', async () => {
    const ids: string[] = [];
    for (let n = 0; n < 20; n++) {
      const c = await k.homeowner(`Client ${String.fromCharCode(65 + n)}`, 'homeowner');
      const chat = (await k.enquire(c.token, pro.proId)).conversation.id;
      await as(pro.token)
        .post(`/conversations/${chat}/messages`, { body: 'Hello.', client_msg_id: randomUUID() })
        .expect(201);
      const made = await as(pro.token)
        .post(`/conversations/${chat}/projects`, { title: 'Kitchen' })
        .expect(201);
      const id = (made.body as { id: string }).id;
      await as(pro.token).put(`/projects/${id}/estimates/draft/priced`, draft).expect(200);
      ids.push(id);
    }
    await Promise.all(
      ids.map((id) => as(pro.token).post(`/projects/${id}/estimates/draft/send`).expect(200)),
    );
    const rows = await h.db.sql<{ quote_number: string }[]>`
      SELECT quote_number FROM project_estimates
       WHERE project_id = ANY (${ids}::uuid[]) ORDER BY quote_number`;
    expect(rows.map((r) => Number(r.quote_number.split('/')[2]))).toEqual(
      Array.from({ length: 20 }, (_, i) => i + 2),
    );
  }, 300_000);

  it('answers 404 everywhere while the switch is off', async () => {
    await setFlag('features.quotation_studio', false);
    await as(pro.token).get('/pro/rate-library').expect(404);
    await as(pro.token).get(`/projects/${jobs[0]}/estimates/1/document`).expect(404);
    await as(pro.token).put(`/projects/${jobs[0]}/estimates/draft/priced`, draft).expect(404);
    await request(server())
      .get(`${API}/quote-links/${'a'.repeat(43)}`)
      .expect(404);
  });
});

import { connectAs } from '@tatva/db/testing';
import { randomUUID } from 'node:crypto';
import {
  Estimate,
  EstimateExport,
  JobQuoteCompare,
  Project,
  ProQuoteList,
  QuoteDocument,
  QuoteDraft,
  QuoteShareCreated,
  RateLibrary,
} from '@tatva/contracts';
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

/** A job of `who` with a client of its own. */
async function newJob(who: { token: string; proId: string }, name: string) {
  const c = await k.homeowner(name, 'homeowner');
  const chat = (await k.enquire(c.token, who.proId)).conversation.id;
  await as(who.token)
    .post(`/conversations/${chat}/messages`, { body: 'Hello.', client_msg_id: randomUUID() })
    .expect(201);
  const made = await as(who.token)
    .post(`/conversations/${chat}/projects`, { title: 'Kitchen' })
    .expect(201);
  await h.db.sql`UPDATE users SET active_role = 'homeowner' WHERE id = ${c.userId}`;
  return { id: (made.body as { id: string }).id, client: c };
}
const override = (overrides: object) =>
  h.db.sql`UPDATE settings SET value = ${JSON.stringify({ overrides })}::jsonb
            WHERE key = 'features.flags'`;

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
    // QA-08: a price type and a room are as private as an item, to add to and to rename.
    const type = mine.project_types[0]!;
    await as(rival.token)
      .post('/pro/rate-library/rooms', { project_type_id: type.id, name: 'Taken over' })
      .expect(404);
    for (const path of [`types/${type.id}`, `rooms/${room.id}`]) {
      await request(server())
        .patch(`${API}/pro/rate-library/${path}`)
        .set(bearer(rival.token))
        .send({ name: 'Taken over' })
        .expect(404);
    }
    const after = RateLibrary.parse((await as(pro.token).get('/pro/rate-library')).body);
    expect(JSON.stringify(after)).not.toContain('Taken over');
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
    // AC-2: 10 of 10 tampered bodies come back with the server's own figures.
    for (let i = 1; i <= 10; i++) {
      const forged = {
        ...draft,
        total_paise: i * 7_777,
        lines: draft.lines.map((l) => ({ ...l, amount_paise: i * 999 })),
      };
      const r = await as(pro.token)
        .put(`/projects/${jobs[0]}/estimates/draft/priced`, forged)
        .expect(200);
      expect(QuoteDocument.parse(r.body).totals).toEqual(doc.totals);
    }
  });

  it('opens the builder on what is stored, and reading it makes no draft', async () => {
    const job = await newJob(pro, 'Builder Client');
    const path = `/projects/${job.id}/estimates/draft/priced`;
    const open = async () => QuoteDraft.parse((await as(pro.token).get(path).expect(200)).body);
    const count = () => h.db.sql<{ n: number }[]>`
      SELECT count(*)::int AS n FROM project_estimates WHERE project_id = ${job.id}`;
    const before = (await count())[0]!.n;
    const blank = await open();
    expect(blank).toMatchObject({ version: 1, needs_reason: false, business_ready: true });
    expect(blank.body.lines).toEqual([]);
    expect((await count())[0]!.n).toBe(before);
    const starts = ProQuoteList.parse((await as(pro.token).get('/pro/quotes')).body).to_start;
    expect(starts.map((x) => x.job_id)).toContain(job.id);

    const percent = { basis: 'percent', percent: 40 };
    await as(pro.token)
      .put(path, {
        ...draft,
        milestones: [{ title: 'Start', planned_date: '2027-06-01', amount: percent }],
      })
      .expect(200);
    const kept = await open();
    expect(kept.saved).toBe(true);
    expect(kept.body.lines[0]).toMatchObject({ label: 'Base cabinets', quantity: 2 });
    expect(kept.body.milestones[0]).toMatchObject({ title: 'Start', amount: percent });
    // What was read can be saved again as it is, to the same figures.
    const again = await as(pro.token).put(path, kept.body).expect(200);
    expect(QuoteDocument.parse(again.body).totals).toEqual(kept.document!.totals);

    await as(rival.token).get(path).expect(404);
    await as(job.client.token)
      .get(path)
      .expect((r) => expect([403, 404]).toContain(r.status));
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
    // AC-4: a stopped link is gone in 5 of 5 tries, and one past its date in 5 of 5.
    for (let i = 0; i < 5; i++) await request(server()).get(link).expect(404);
    const second = QuoteShareCreated.parse(
      (await as(pro.token).post(`/projects/${job}/estimates/1/shares`).expect(201)).body,
    );
    const late = `${API}/quote-links/${second.token}`;
    await request(server()).get(late).expect(200);
    await h.db.sql`UPDATE project_estimate_shares
                      SET created_at = now() - interval '31 days', expires_at = now() - interval '1 minute'
                    WHERE id = ${second.share.id}`;
    for (let i = 0; i < 5; i++) await request(server()).get(late).expect(404);

    const answer = { version: 1, total_paise: 236_000, fee_option_id: option.fee_option_id };
    // AC-5: only the signed-in client accepts: 5 tries signed out, 5 by the professional.
    for (let i = 0; i < 5; i++) {
      await request(server())
        .post(`${API}/projects/${job}/estimates/1/accept`)
        .send(answer)
        .expect(401);
      await as(pro.token).post(`/projects/${job}/estimates/1/accept`, answer).expect(403);
    }
    await h.db.sql`UPDATE users SET active_role = 'homeowner' WHERE id = ${client.userId}`;
    // Installed apps read these strictly: a priced version must still parse on the plain routes.
    Estimate.parse((await as(client.token).get(`/projects/${job}/estimates/1`).expect(200)).body);
    const accepted = await as(client.token)
      .post(`/projects/${job}/estimates/1/accept`, answer)
      .expect(200);
    Project.parse(accepted.body);
    const choices = await h.db.sql<{ kind: string }[]>`
      SELECT kind FROM project_estimate_fee_choices WHERE project_id = ${job} ORDER BY at`;
    expect(choices.map((c) => c.kind)).toEqual(['indicated', 'accepted']);
  });

  it('carries nothing about the homeowner in ten shared quotes (AC-4)', async () => {
    await as(rival.token).put('/pro/quote-profile', profile).expect(200);
    const names = ['Zubaida Quraishi', 'Yamini Venkat', 'Xerxes Daruwala', 'Wahida Bano'];
    names.push('Vikrant Solanki', 'Urvashi Phukan', 'Tejaswini Kulkarni', 'Shyamala Pillai');
    names.push('Raghunath Bhosle', 'Qamar Siddiqui');
    let scanned = 0;
    for (const name of names) {
      await h.valkey.flushdb();
      const job = await newJob(rival, name);
      const est = `/projects/${job.id}/estimates`;
      await as(rival.token).put(`${est}/draft/priced`, draft).expect(200);
      await as(rival.token).post(`${est}/draft/send`).expect(200);
      const made = QuoteShareCreated.parse(
        (await as(rival.token).post(`${est}/1/shares`).expect(201)).body,
      );
      const seen = await request(server()).get(`${API}/quote-links/${made.token}`).expect(200);
      const text = JSON.stringify(seen.body);
      const [person] = await h.db.sql<{ phone: string }[]>`
        SELECT phone FROM users WHERE id = ${job.client.userId}`;
      for (const part of [...name.split(' '), person!.phone.slice(-10), job.client.userId])
        expect(text).not.toContain(part);
      expect(text).not.toMatch(/\+91\d{10}/);
      scanned += 1;
    }
    expect(scanned).toBe(10);
  }, 60_000);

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
    // QA-08: another professional adds nothing to this quote.
    await as(rival.token)
      .post(`${path}/draft/add-library-items`, { items: [{ item_id: loft.id }] })
      .expect(404);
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
    // This quote was accepted with a fee option of 11,800: what was agreed is what is compared.
    expect(seen.jobs.map((j) => j.total.paise)).toEqual([236_000 + 1_180_000]);
    expect(seen.rooms).toEqual([
      {
        room: 'Kitchen',
        totals: [expect.objectContaining({ paise: 200_000 })],
        differences: [null],
      },
    ]);
    await h.db.sql`UPDATE users SET active_role = 'homeowner' WHERE id = ${other.userId}`;
    await as(other.token).get(compare).expect(404);
  });

  it('keeps a fee within its total when rounding to the rupee goes down', async () => {
    const job = jobs[0]!;
    await as(pro.token)
      .put('/pro/quote-profile', { ...profile, gstin: null })
      .expect(200);
    await as(pro.token)
      .put(`/projects/${job}/estimates/draft/priced`, {
        ...draft,
        lines: [{ ...draft.lines[0]!, tax_rate_percent: null }],
        gst_mode: null,
        round_to_rupee: true,
      })
      .expect(200);
    const res = await as(pro.token)
      .put(`/projects/${job}/estimates/draft/fee-options`, {
        options: [
          {
            title: 'Small fee',
            basis: { method: 'fixed', amount_paise: 100_030 },
            tax: { treatment: 'non_taxable', rate_percent: null },
            scope: '',
            deliverables: '',
            exclusions: '',
          },
        ],
      })
      .expect(200);
    const fee = QuoteDocument.parse(res.body).fee_options[0]!;
    expect([fee.fee.paise, fee.total.paise]).toEqual([100_000, 100_000]);
    await as(pro.token).put('/pro/quote-profile', profile).expect(200);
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

  it('gives sends made at the same moment, with settings unread, their own numbers in order', async () => {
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

  it('follows a feature override over the stored row', async () => {
    const made = QuoteShareCreated.parse(
      (await as(pro.token).post(`/projects/${jobs[0]}/estimates/1/shares`).expect(201)).body,
    );
    const link = `${API}/quote-links/${made.token}`;
    await request(server()).get(link).expect(200);
    await override({ quotation_studio: false });
    await as(pro.token).get('/pro/rate-library').expect(404);
    await request(server()).get(link).expect(404);
    await as(pro.token).get(`/projects/${jobs[0]}/estimates/1/document`).expect(404);
    await override({});
    await as(pro.token).get('/pro/rate-library').expect(200);
  });

  it('opens on an override alone, and send asks the registry too, not the stored row', async () => {
    const numberOf = async (id: string) => {
      const [row] = await h.db.sql<{ quote_number: string | null }[]>`
        SELECT quote_number FROM project_estimates WHERE project_id = ${id} AND version = 1`;
      return row!.quote_number;
    };
    const [on, off] = [await newJob(pro, 'Override Onward'), await newJob(pro, 'Override Offward')];
    for (const j of [on, off])
      await as(pro.token).put(`/projects/${j.id}/estimates/draft/priced`, draft).expect(200);
    // Stored off, override on: open, and the sent version gets its number.
    await setFlag('features.quotation_studio', false);
    await as(pro.token).get('/pro/rate-library').expect(404);
    await override({ quotation_studio: true });
    await as(pro.token).get('/pro/rate-library').expect(200);
    await as(pro.token).post(`/projects/${on.id}/estimates/draft/send`).expect(200);
    expect(await numberOf(on.id)).toMatch(/^QT\//);
    // Stored on, override off: an ordinary send, with no number.
    await setFlag('features.quotation_studio', true);
    await override({ quotation_studio: false });
    await as(pro.token).post(`/projects/${off.id}/estimates/draft/send`).expect(200);
    expect(await numberOf(off.id)).toBeNull();
    await override({});
  });

  describe('stages', () => {
    const later = (days: number) =>
      new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
    const percent = (title: string, value: number, days: number) => ({
      title,
      planned_date: later(days),
      amount: { basis: 'percent', percent: value },
    });
    const untaxed = (rate_paise: number) => ({
      ...draft,
      lines: [{ ...draft.lines[0]!, quantity: 1, rate_paise, tax_rate_percent: 0 }],
    });
    const thirds = [
      percent('Advance', 33.33, 10),
      percent('Carcass', 33.33, 20),
      percent('Finish', 33.34, 30),
    ];
    const amounts = (body: unknown) =>
      QuoteDocument.parse(body).milestones.map((m) => m.amount.paise);

    it('sum to an odd total exactly, follow the draft, and stay as sent', async () => {
      const { id, client: owner } = await newJob(pro, 'Stage Client');
      const path = `/projects/${id}/estimates`;
      const first = (
        await as(pro.token)
          .put(`${path}/draft/priced`, { ...untaxed(100_001), milestones: thirds })
          .expect(200)
      ).body as unknown;
      expect(amounts(first)).toEqual([33_330, 33_330, 33_341]);
      expect(QuoteDocument.parse(first).milestones[0]!.percent).toBe(33.33);
      // A new total, with the stages not sent again: the shares follow it.
      const second = (await as(pro.token).put(`${path}/draft/priced`, untaxed(200_003)).expect(200))
        .body as unknown;
      expect(amounts(second)).toEqual([66_661, 66_661, 66_681]);
      await as(pro.token).post(`${path}/draft/send`).expect(200);
      const read = async () =>
        (await as(owner.token).get(`${path}/1/document`).expect(200)).body as object;
      const sent = await read();
      expect(amounts(sent)).toEqual([66_661, 66_661, 66_681]);
      await as(owner.token)
        .post(`${path}/1/accept`, { version: 1, total_paise: 200_003 })
        .expect(200);
      const agreed = () =>
        h.db.sql<{ paise: string }[]>`
          SELECT agreed_amount_paise AS paise FROM project_milestones
           WHERE project_id = ${id} ORDER BY seq`;
      expect((await agreed()).map((m) => Number(m.paise))).toEqual([66_661, 66_661, 66_681]);
      // A change draft starts from the same shares; the accepted version does not move with it.
      const change = (await as(pro.token).put(`${path}/draft/priced`, untaxed(300_000)).expect(200))
        .body as unknown;
      expect(amounts(change)).toEqual([99_990, 99_990, 100_020]);
      expect({ ...(await read()), status: null }).toEqual({ ...sent, status: null });
      expect((await agreed()).map((m) => Number(m.paise))).toEqual([66_661, 66_661, 66_681]);
      // A stage both people have confirmed keeps its amount in a later draft.
      await h.db.sql`DELETE FROM project_estimates WHERE project_id = ${id} AND version = 2`;
      await h.db.sql`UPDATE project_milestones SET status = 'confirmed', started_at = now(),
                            submitted_at = now(), confirmed_at = now()
                      WHERE project_id = ${id} AND seq = 1`;
      const kept = (await as(pro.token).put(`${path}/draft/priced`, untaxed(300_000)).expect(200))
        .body as unknown;
      expect(amounts(kept)).toEqual([66_661, 99_990, 100_020]);
      // The builder opens it as that amount, and saving the old share again does not change it.
      await h.db.sql`DELETE FROM project_estimates WHERE project_id = ${id} AND version = 2`;
      const opened = QuoteDraft.parse(
        (await as(pro.token).get(`${path}/draft/priced`).expect(200)).body,
      ).body.milestones;
      expect(opened.map((m) => m.amount)).toEqual([
        { basis: 'fixed', amount_paise: 66_661 },
        { basis: 'percent', percent: 33.33 },
        { basis: 'percent', percent: 33.34 },
      ]);
      const shares = opened.map((m, i) => (i === 0 ? { ...m, amount: thirds[0]!.amount } : m));
      const again = (
        await as(pro.token)
          .put(`${path}/draft/priced`, { ...untaxed(300_000), milestones: shares })
          .expect(200)
      ).body as unknown;
      expect(amounts(again)).toEqual([66_661, 99_990, 100_020]);
    });

    it('leave an amount typed as a figure alone, and refuse more than the total', async () => {
      const { id } = await newJob(pro, 'Figure Client');
      const path = `/projects/${id}/estimates`;
      const put = (paise: number, milestones?: object[]) =>
        as(pro.token).put(`${path}/draft/priced`, {
          ...untaxed(paise),
          ...(milestones ? { milestones } : {}),
        });
      const fixed = {
        title: 'Site visit',
        planned_date: later(5),
        amount: { basis: 'fixed', amount_paise: 30_000 },
      };
      const mixed = await put(100_000, [fixed, percent('Work', 50, 10)]).expect(200);
      expect(amounts(mixed.body)).toEqual([30_000, 50_000]);
      const over = await put(100_000, [percent('A', 60, 5), percent('B', 60, 10)]).expect(400);
      expect(JSON.stringify(over.body)).toContain('percent_over_100');
      const sum = await put(100_000, [fixed, percent('Work', 80, 10)]).expect(400);
      expect(JSON.stringify(sum.body)).toContain('sum_over_payable');
      await put(100_000, [percent('None', 0, 5)]).expect(400);
      // The refused bodies changed nothing; a total the figure no longer fits is refused at send.
      expect(amounts((await put(50_000).expect(200)).body)).toEqual([30_000, 25_000]);
      await as(pro.token).post(`${path}/draft/send`).expect(400);
      // The plain estimate route stores figures; pricing the draft again leaves them as typed.
      await as(pro.token)
        .put(`${path}/draft`, {
          lines: [
            {
              room: 'Kitchen',
              kind: 'item',
              label: 'Work',
              quantity: 1,
              unit: 'nos',
              rate_paise: 90_000,
              spec: null,
              source: null,
            },
          ],
          payment_terms: '',
          gst_mode: null,
          gst_rate_percent: null,
          milestones: [{ title: 'Half', planned_date: later(5), agreed_amount_paise: 45_000 }],
        })
        .expect(200);
      const plain = QuoteDocument.parse((await put(120_000).expect(200)).body);
      expect(plain.milestones).toEqual([
        {
          title: 'Half',
          planned_date: later(5),
          amount: expect.objectContaining({ paise: 45_000 }) as unknown,
        },
      ]);
    });
  });

  it('empties the printed details of the erased professional only', async () => {
    const [mine, theirs] = [await newJob(pro, 'Kept Client'), await newJob(rival, 'Gone Client')];
    for (const [who, job] of [
      [pro, mine],
      [rival, theirs],
    ] as const) {
      await as(who.token).put(`/projects/${job.id}/estimates/draft/priced`, draft).expect(200);
      await as(who.token).post(`/projects/${job.id}/estimates/draft/send`).expect(200);
    }
    const worker = connectAs(h.db.url, 'tatva_worker');
    const clear = (id: string) =>
      worker`UPDATE project_estimates SET business_snapshot = NULL WHERE project_id = ${id}`;
    const held = async (id: string) => {
      const [row] = await h.db.sql<{ held: boolean }[]>`
        SELECT business_snapshot IS NOT NULL AS held FROM project_estimates WHERE project_id = ${id}`;
      return row!.held;
    };
    try {
      await h.db.sql`UPDATE professionals SET deleted_at = now() WHERE id = ${rival.proId}`;
      await expect(clear(mine.id)).rejects.toThrow(/project_estimates_frozen/);
      await clear(theirs.id);
      expect([await held(mine.id), await held(theirs.id)]).toEqual([true, false]);
    } finally {
      await h.db.sql`UPDATE professionals SET deleted_at = NULL WHERE id = ${rival.proId}`;
      await worker.end();
    }
  });

  it('never refills or rewrites printed details, even for an erased professional', async () => {
    const job = await newJob(rival, 'Refill Client');
    await as(rival.token).put(`/projects/${job.id}/estimates/draft/priced`, draft).expect(200);
    await as(rival.token).post(`/projects/${job.id}/estimates/draft/send`).expect(200);
    const worker = connectAs(h.db.url, 'tatva_worker');
    const write = (value: object) =>
      worker`UPDATE project_estimates SET business_snapshot = ${JSON.stringify(value)}::jsonb
              WHERE project_id = ${job.id}`;
    try {
      await h.db.sql`UPDATE professionals SET deleted_at = now() WHERE id = ${rival.proId}`;
      await expect(write({ business_name: 'Other' })).rejects.toThrow(/project_estimates_frozen/);
      await worker`UPDATE project_estimates SET business_snapshot = NULL WHERE project_id = ${job.id}`;
      await expect(write({ business_name: 'Other' })).rejects.toThrow(/project_estimates_frozen/);
      const [row] = await h.db.sql<{ snapshot: unknown }[]>`
        SELECT business_snapshot AS snapshot FROM project_estimates WHERE project_id = ${job.id}`;
      expect(row!.snapshot).toBeNull();
    } finally {
      await h.db.sql`UPDATE professionals SET deleted_at = NULL WHERE id = ${rival.proId}`;
      await worker.end();
    }
  });

  it('keeps the logo chosen at send for the PDF, and out of what is read or shared', async () => {
    const file = async (userId: string, purpose: string) => {
      const [f] = await h.db.sql<{ id: string }[]>`
        INSERT INTO files (owner_user_id, purpose, storage_key, mime, size_bytes, scan_status,
                           exif_stripped, moderation_status)
        VALUES (${userId}, ${purpose}::file_purpose, ${randomUUID()}, 'image/png', 10, 'clean', true,
                'approved') RETURNING id`;
      return f!.id;
    };
    const put = (logo_file_id: string) =>
      as(pro.token).put('/pro/quote-profile', { ...profile, logo_file_id });
    await put(await file(rival.userId, 'cover')).expect(400);
    await put(await file(pro.userId, 'message')).expect(400);
    const logo = await file(pro.userId, 'cover');
    await put(logo).expect(200);
    const job = await newJob(pro, 'Logo Client');
    await as(pro.token).put(`/projects/${job.id}/estimates/draft/priced`, draft).expect(200);
    await as(pro.token).post(`/projects/${job.id}/estimates/draft/send`).expect(200);
    const [row] = await h.db.sql<{ logo: string }[]>`
      SELECT business_snapshot->>'logo_file_id' AS logo FROM project_estimates
       WHERE project_id = ${job.id}`;
    expect(row!.logo).toBe(logo);
    const read = await as(job.client.token)
      .get(`/projects/${job.id}/estimates/1/document`)
      .expect(200);
    expect(JSON.stringify(read.body)).not.toContain(logo);
    await as(pro.token).put('/pro/quote-profile', profile).expect(200);
  });

  it('lets only the deletion role empty an erased professional\u2019s printed details', async () => {
    const job = jobs[0]!;
    const where = h.db.sql`project_id = ${job} AND version = 1`;
    const kept = () =>
      h.db.sql`SELECT status, total_paise, gst_paise, valid_until, sent_at, decided_at, quote_number
                 FROM project_estimates WHERE ${where}`;
    const lines = () =>
      h.db.sql`SELECT * FROM project_estimate_lines WHERE ${where} ORDER BY line_no`;
    const before = [await kept(), await lines()];
    const clear = (sql: ReturnType<typeof connectAs>) =>
      sql`UPDATE project_estimates SET business_snapshot = NULL
           WHERE project_id = ${job} AND version = 1`;
    const roles = {
      app: connectAs(h.db.url, 'tatva_app'),
      admin: connectAs(h.db.url, 'tatva_admin'),
      worker: connectAs(h.db.url, 'tatva_worker'),
    };
    const frozen = /project_estimates_frozen|permission denied/;
    try {
      // Not yet erased: nobody, the deletion role included.
      for (const sql of Object.values(roles)) await expect(clear(sql)).rejects.toThrow(frozen);
      await h.db.sql`UPDATE professionals SET deleted_at = now() WHERE id = ${pro.proId}`;
      await expect(clear(roles.app)).rejects.toThrow(frozen);
      await expect(clear(roles.admin)).rejects.toThrow(frozen);
      await expect(roles.worker`UPDATE project_estimates SET total_paise = 1,
        business_snapshot = NULL WHERE project_id = ${job} AND version = 1`).rejects.toThrow(
        frozen,
      );
      await clear(roles.worker);
      await expect(roles.worker`UPDATE project_estimates SET business_snapshot = '{}'
        WHERE project_id = ${job} AND version = 1`).rejects.toThrow(frozen);
    } finally {
      for (const sql of Object.values(roles)) await sql.end();
    }
    expect([await kept(), await lines()]).toEqual(before);
    const doc = QuoteDocument.parse(
      (await as(client.token).get(`/projects/${job}/estimates/1/document`).expect(200)).body,
    );
    expect([doc.business, doc.business_note]).toEqual([null, 'Business details removed']);
    expect(doc.totals.total.paise).toBe(236_000);
    await h.db.sql`UPDATE professionals SET deleted_at = NULL WHERE id = ${pro.proId}`;
  });

  it('queues a PDF for either of the two people and for no one else', async () => {
    const path = `/projects/${jobs[0]}/estimates/1/exports`;
    await as(rival.token).post(path).expect(404);
    await as(pro.token).post(`/projects/${jobs[0]}/estimates/2/exports`).expect(409);
    const made = EstimateExport.parse((await as(client.token).post(path).expect(202)).body);
    expect([made.status, made.url]).toEqual(['queued', null]);
    // A second request while one is waiting returns it.
    expect((await as(pro.token).post(path).expect(202)).body).toMatchObject({ id: made.id });
    const [stored] = await h.db.sql<{ document: unknown }[]>`
      SELECT document FROM project_estimate_exports WHERE id = ${made.id}`;
    expect(QuoteDocument.parse(stored!.document).title).toBe('Quote');
    await as(pro.token).get(`${path}/${made.id}`).expect(200);
    await as(rival.token).get(`${path}/${made.id}`).expect(404);
    await h.db.sql`DELETE FROM project_estimate_exports`;
  });

  it('answers 404 everywhere while the switch is off', async () => {
    await setFlag('features.quotation_studio', false);
    await as(pro.token).get('/pro/rate-library').expect(404);
    await as(pro.token).get(`/projects/${jobs[0]}/estimates/1/document`).expect(404);
    await as(pro.token).get('/pro/quotes').expect(404);
    await as(pro.token).get(`/projects/${jobs[0]}/estimates/draft/priced`).expect(404);
    await as(pro.token).put(`/projects/${jobs[0]}/estimates/draft/priced`, draft).expect(404);
    await request(server())
      .get(`${API}/quote-links/${'a'.repeat(43)}`)
      .expect(404);
  });

  it('shuts all 23 routes with the switch off, each of which answers with it on (AC-7)', async () => {
    const job = jobs[0]!;
    await setFlag('features.quotation_studio', true);
    const lib = RateLibrary.parse((await as(pro.token).get('/pro/rate-library').expect(200)).body);
    const type = lib.project_types[0]!;
    const room = type.rooms[0]!;
    const item = {
      room_id: room.id,
      category: '',
      name: 'Shelf',
      description: '',
      pricing_method: 'unit',
      unit: 'nos',
      rate_paise: 50_000,
      tax_treatment: 'taxable',
      tax_rate_percent: 18,
      material_spec: '',
      labour_spec: '',
      sort_order: 1,
    };
    const { id: itemId } = (await as(pro.token).post('/pro/rate-library/items', item).expect(201))
      .body as { id: string };
    const share = QuoteShareCreated.parse(
      (await as(pro.token).post(`/projects/${job}/estimates/1/shares`).expect(201)).body,
    );
    const pdf = EstimateExport.parse(
      (await as(pro.token).post(`/projects/${job}/estimates/1/exports`).expect(202)).body,
    );
    const [home] = await h.db.sql<{ id: string }[]>`
      SELECT home_project_id AS id FROM projects WHERE id = ${job}`;
    const est = `/projects/${job}/estimates`;
    const fee = QuoteDocument.parse(
      (await as(client.token).get(`${est}/1/document`).expect(200)).body,
    ).fee_options[0]!.fee_option_id;
    type Method = 'get' | 'put' | 'post' | 'patch' | 'delete';
    const routes: [Method, string, object?, string?][] = [
      ['get', '/pro/quote-profile'],
      ['put', '/pro/quote-profile', profile],
      ['get', '/pro/quotes'],
      ['get', '/pro/rate-library'],
      ['post', '/pro/rate-library/types', { name: 'Office' }],
      ['patch', `/pro/rate-library/types/${type.id}`, { name: 'Home' }],
      ['post', '/pro/rate-library/rooms', { project_type_id: type.id, name: 'Study' }],
      ['patch', `/pro/rate-library/rooms/${room.id}`, { name: 'Kitchen' }],
      ['post', '/pro/rate-library/items', { ...item, name: 'Rail' }],
      ['patch', `/pro/rate-library/items/${itemId}`, { name: 'Shelf two' }],
      ['put', `${est}/draft/priced`, draft],
      ['get', `${est}/draft/priced`],
      ['post', `${est}/draft/add-library-items`, { items: [{ item_id: itemId }] }],
      ['put', `${est}/draft/fee-options`, { options: [] }],
      ['post', `${est}/1/exports`, {}],
      ['get', `${est}/1/exports/${pdf.id}`],
      ['get', `${est}/1/document`],
      ['get', `${est}/1/shares`],
      ['post', `${est}/1/shares`, {}],
      ['get', `/quote-links/${share.token}`],
      ['post', `/quote-links/${share.token}/indicate`, { fee_option_id: fee }],
      ['get', `/home-projects/${home!.id}/quotes/compare?job_ids=${job}`, undefined, client.token],
      ['delete', `${est}/1/shares/${share.share.id}`],
    ];
    expect(routes).toHaveLength(23);
    const statuses = async () => {
      const out: string[] = [];
      for (const [m, path, body, token] of routes) {
        const agent = request(server());
        const r = agent[m](`${API}${path}`).set(bearer(token ?? pro.token));
        const { status } = await (body ? r.send(body) : r);
        out.push(`${m} ${path.replace(/[0-9a-f-]{36}|[\w-]{43}/g, ':id')} ${status}`);
      }
      return out;
    };
    await setFlag('features.quotation_studio', false);
    expect((await statuses()).filter((s) => !s.endsWith(' 404'))).toEqual([]);
    await setFlag('features.quotation_studio', true);
    // Version 1 is accepted by now, so its link takes no more choices; the test above shows the same
    // route answering 200 while the quote was open.
    expect((await statuses()).filter((s) => / (404|5\d\d)$/.test(s))).toEqual([
      'post /quote-links/:id/indicate 404',
    ]);
    await setFlag('features.quotation_studio', false);
  });
});

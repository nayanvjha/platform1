import { randomUUID } from 'node:crypto';
import {
  HandoverSummary,
  HEADER,
  JobQuoteCompare,
  ProfessionalList,
  ProjectClosure,
  ProjectStatus,
  QuoteDocument,
} from '@tatva/contracts';
import { MILESTONE_CONFIRM_WORDING_VERSION } from '@tatva/core';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SettingsService } from '../src/modules/settings/settings.service';
import { conversationKit } from './conversations';
import { createHarness, type Harness } from './harness';
import { bearer } from './member';

/**
 * QA-04 and QA-05 at server level (journeys J4 to J6): find a professional, enquire, receive a
 * 20-line quote, compare two, accept one, then take the job through its stages to handover, closure
 * and a review. Every step is a real route. Phone taps and timings stay with the device runs. Every
 * name and figure is a test fixture.
 */
let h: Harness;
let k: ReturnType<typeof conversationKit>;
type Pro = Awaited<ReturnType<ReturnType<typeof conversationKit>['verifiedPro']>>;
type Member = { token: string; userId: string };
let first: Pro;
let second: Pro;
const API = '/api/v1';
const as = (token: string) => {
  const start = (r: request.Test) => r.set(HEADER.messageKinds, 'project_event').set(bearer(token));
  const s = () => request(h.app.getHttpServer());
  return {
    get: (p: string) => start(s().get(`${API}${p}`)),
    put: (p: string, b: object) => start(s().put(`${API}${p}`)).send(b),
    post: (p: string, b: object = {}) => start(s().post(`${API}${p}`)).send(b),
  };
};
const later = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

const line = (n: number, extra: object) => ({
  room: 'Kitchen',
  kind: 'item',
  label: `Fixture line ${n}`,
  unit: 'nos',
  spec: null,
  source: null,
  description: null,
  pricing_method: 'unit',
  quantity: 2,
  length: null,
  width: null,
  discount: null,
  tax_treatment: 'taxable',
  ...extra,
});

/**
 * The QX-2 fixture, checked by hand, in paise:
 * lines 1 to 10: 2 x 50,000 = 100,000 each, GST 18%            -> 1,000,000
 * lines 11 to 20: 2 x 50,000 less 10% = 90,000 each, GST 5%    ->   900,000
 * 5% off the whole quote: 950,000 and 855,000                  -> 1,805,000
 * GST 18% of 950,000 = 171,000; 5% of 855,000 = 42,750         ->   213,750
 * total                                                           2,018,750
 */
const TWENTY_LINES = {
  lines: Array.from({ length: 20 }, (_, i) =>
    line(i + 1, {
      rate_paise: 50_000,
      tax_rate_percent: i < 10 ? 18 : 5,
      discount: i < 10 ? null : { kind: 'percent', percent: 10 },
    }),
  ),
  payment_terms: 'Fixture terms',
  gst_mode: 'exclusive',
  place_of_supply_state_code: '06',
  document_discount: { kind: 'percent', percent: 5 },
  round_to_rupee: false,
  valid_until: null,
  milestones: [1, 2].map((n) => ({
    title: `Stage ${n}`,
    planned_date: later(30 * n),
    amount: { basis: 'percent', percent: 50 },
  })),
};
const TOTAL = 2_018_750;

const setFlag = (key: string, enabled: boolean) =>
  h.db.sql`UPDATE settings SET value = ${JSON.stringify({ enabled })}::jsonb
            WHERE key = ${`features.${key}`}`;

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 9 });
  k = conversationKit(h, '9886');
  for (const f of [
    'project_record',
    'quotation_studio',
    'mvx_job_start',
    'mvx_reviews',
    'project_spine',
  ])
    await setFlag(f, true);
  await h.db.sql`UPDATE settings SET value = value || '{"project_create_per_day":1000}'::jsonb
                  WHERE key = 'limits.rate'`;
  first = await k.verifiedPro('Meera Shah');
  second = await k.verifiedPro('Second Studio');
  for (const [who, name] of [
    [first, 'Shah Interiors'],
    [second, 'Second Studio'],
  ] as const)
    await as(who.token)
      .put('/pro/quote-profile', {
        business_name: name,
        address: 'Fixture street',
        state_code: null,
        gstin: '06ABCDE1234F1Z5',
        phone: null,
        email: null,
        logo_file_id: null,
        number_prefix: 'QT',
        default_terms: '',
        payment_instructions: '',
      })
      .expect(200);
});
afterAll(async () => {
  await h?.close();
});

/** Enquiry to a sent quote, on the homeowner's home project. */
async function quoted(owner: Member, who: Pro, homeId: string, quote: object): Promise<string> {
  const chat = (await k.enquire(owner.token, who.proId)).conversation.id;
  // MK-7: the professional is told as the enquiry is stored, not by a later job.
  const [told] = await h.db.sql<{ n: number }[]>`
    SELECT count(*)::int AS n FROM notifications
     WHERE event_code = 'NTF-16' AND entity_id = ${chat}`;
  expect(told!.n).toBe(1);
  await as(who.token)
    .post(`/conversations/${chat}/messages`, { body: 'Hello.', client_msg_id: randomUUID() })
    .expect(201);
  const made = await as(who.token)
    .post(`/conversations/${chat}/projects`, { title: 'Kitchen' })
    .expect(201);
  const id = (made.body as { id: string }).id;
  await h.db.sql`UPDATE users SET active_role = 'homeowner' WHERE id = ${owner.userId}`;
  await h.db.sql`UPDATE projects SET home_project_id = ${homeId} WHERE id = ${id}`;
  const priced = await as(who.token).put(`/projects/${id}/estimates/draft/priced`, quote);
  expect(priced.status, JSON.stringify(priced.body)).toBe(200);
  await as(who.token).post(`/projects/${id}/estimates/draft/send`).expect(200);
  return id;
}

async function homeownerWithProject(name: string) {
  const owner = await k.homeowner(name, 'homeowner');
  const [home] = await h.db.sql<{ id: string }[]>`
    INSERT INTO home_projects (owner_user_id, name) VALUES (${owner.userId}, 'Flat') RETURNING id`;
  return { owner, homeId: home!.id };
}

/** Waits until the server itself answers as the switches now stand, so neither half runs on the other's. */
async function settled(on: boolean) {
  h.app.get(SettingsService).invalidate();
  const { owner, homeId } = await homeownerWithProject('Fixture Switches');
  await expect
    .poll(
      async () => {
        const nav = (
          (
            await request(h.app.getHttpServer())
              .get(`${API}/app/features`)
              .set('x-tatva-client-features', 'open_flags')
              .expect(200)
          ).body as { flags: Record<string, { state: string }> }
        ).flags.smc_nav_v3?.state;
        return [(await as(owner.token).get(`/home-projects/${homeId}/progress`)).status, nav];
      },
      { timeout: 10_000, interval: 200 },
    )
    .toEqual([on ? 200 : 404, on ? 'on' : 'off']);
}

const document = async (who: Member, id: string) =>
  QuoteDocument.parse(
    (await as(who.token).get(`/projects/${id}/estimates/1/document`).expect(200)).body,
  );
const statusOf = async (id: string) =>
  (await h.db.sql<{ status: string }[]>`SELECT status FROM projects WHERE id = ${id}`)[0]!.status;
const stagesOf = (id: string) =>
  h.db.sql<{ id: string; paise: string }[]>`
    SELECT id, agreed_amount_paise AS paise FROM project_milestones
     WHERE project_id = ${id} AND status <> 'withdrawn' ORDER BY seq`;

describe('J4 to J6: find a professional, accept a quote, finish the job', () => {
  let owner: Member;
  let job: string;

  it('J4: finds two professionals in the public directory and opens a profile', async () => {
    const list = ProfessionalList.parse(
      (
        await request(h.app.getHttpServer())
          .get(`${API}/professionals?category=carpenters`)
          .expect(200)
      ).body,
    );
    const slugs = list.data.map((p) => p.slug);
    const rows = await h.db.sql<{ slug: string }[]>`
      SELECT slug FROM professionals WHERE id IN (${first.proId}, ${second.proId})`;
    expect(rows).toHaveLength(2);
    for (const { slug } of rows) {
      expect(slugs).toContain(slug);
      await request(h.app.getHttpServer()).get(`${API}/professionals/${slug}`).expect(200);
    }
  });

  // QA-05 FR-9: the money path answers the same whichever way the two journey switches stand.
  it.each([
    ['off', false],
    ['on', true],
  ])(
    'J5: compares two quotes and accepts one, which starts exactly one job (5 of 5), journey switches %s',
    async (_, on) => {
      for (const f of ['smc_journey', 'smc_nav_v3']) await setFlag(f, on);
      await settled(on);
      for (let run = 1; run <= 5; run++) {
        const home = await homeownerWithProject(`Fixture Homeowner ${'ABCDE'[run - 1]}`);
        const chosen = await quoted(home.owner, first, home.homeId, TWENTY_LINES);
        const other = await quoted(home.owner, second, home.homeId, {
          ...TWENTY_LINES,
          lines: TWENTY_LINES.lines.slice(0, 10),
          document_discount: null,
        });

        // QX-2: 0 paise of difference from the hand-checked fixture.
        const doc = await document(home.owner, chosen);
        expect(doc.rooms.flatMap((r) => r.lines)).toHaveLength(20);
        expect(doc.totals).toMatchObject({
          // The figure the screen calls "Before GST": both discounts are already taken off.
          subtotal: { paise: 1_805_000 },
          discount: { paise: 195_000 },
          tax: { paise: 213_750 },
          total: { paise: TOTAL },
        });
        expect(
          doc.tax_rows.map((t) => [t.rate_percent, t.taxable.paise, t.cgst?.paise, t.sgst?.paise]),
        ).toEqual([
          [5, 855_000, 21_375, 21_375],
          [18, 950_000, 85_500, 85_500],
        ]);

        // QX-3: the two totals side by side, as the server worked them out.
        const compare = JobQuoteCompare.parse(
          (
            await as(home.owner.token)
              .get(`/home-projects/${home.homeId}/quotes/compare?job_ids=${chosen},${other}`)
              .expect(200)
          ).body,
        );
        expect(compare.jobs.map((j) => j.total.paise)).toEqual([TOTAL, 1_180_000]);

        // QX-4: a double tap, then the same answer again after a lost reply.
        const accept = () =>
          as(home.owner.token).post(`/projects/${chosen}/estimates/1/accept`, {
            version: 1,
            total_paise: TOTAL,
          });
        const taps = await Promise.all([accept(), accept()]);
        expect(taps.map((t) => t.status)).toContain(200);
        await accept();
        const [jobs] = await h.db.sql<{ active: number; approvals: number }[]>`
        SELECT count(*) FILTER (WHERE p.status = 'active')::int AS active,
               (SELECT count(*)::int FROM approvals a
                 WHERE a.subject_id = ${chosen} AND a.decision = 'approved') AS approvals
          FROM projects p WHERE p.home_project_id = ${home.homeId}`;
        expect(jobs).toEqual({ active: 1, approvals: 1 });
        expect((await stagesOf(chosen)).map((s) => Number(s.paise))).toEqual([
          TOTAL / 2,
          TOTAL / 2,
        ]);
        expect(await statusOf(other)).toBe('proposed');
        owner = home.owner;
        job = chosen;
      }
    },
  );

  it('J6: comes back to the job, confirms every stage, takes handover, closes and reviews', async () => {
    const pro = as(first.token);
    const home = as(owner.token);
    for (const stage of await stagesOf(job)) {
      await pro.post(`/projects/${job}/milestones/${stage.id}/start`).expect(200);
      await pro.post(`/projects/${job}/milestones/${stage.id}/submit`).expect(200);
      await home
        .post(`/projects/${job}/milestones/${stage.id}/confirm`, {
          wording_version: MILESTONE_CONFIRM_WORDING_VERSION,
        })
        .expect(200);
    }

    const asked = HandoverSummary.parse(
      (await pro.post(`/projects/${job}/handover/request`).expect(200)).body,
    );
    const lines = asked.rooms.flatMap((r) => r.lines);
    expect(lines).toHaveLength(20);
    for (const l of lines)
      await pro
        .put(`/projects/${job}/handover/lines/${l.line_key}`, { result: 'as_agreed' })
        .expect(200);

    const closure = ProjectClosure.parse(
      (await home.get(`/projects/${job}/closure`).expect(200)).body,
    );
    expect(closure).toMatchObject({ ready: true, missing_count: 0 });
    const close = {
      accepted_estimate_version: 1,
      wording_version: closure.wording_version,
    };
    // Only the homeowner can accept the handover.
    expect((await pro.post(`/projects/${job}/close`, close)).status).toBeGreaterThanOrEqual(400);
    await home.post(`/projects/${job}/close`, close).expect(200);
    expect(ProjectStatus.parse(await statusOf(job))).toBe('closed');

    await home
      .post(`/projects/${job}/review`, {
        rating: 5,
        body: 'Test review: the work matched what we agreed.',
      })
      .expect(201);
  });
});

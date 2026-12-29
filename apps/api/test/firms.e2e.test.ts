import {
  FIRM_ROLE_CAN,
  Firm,
  FirmClient,
  FirmClientList,
  FirmFilled,
  FirmJob,
  FirmJobList,
  FirmJobPlanMade,
  FirmList,
  FirmMember,
  FirmMemberList,
  FirmRole,
  PlanDetail,
  ProQuoteList,
  QuoteDocument,
  QuoteDraft,
  QuoteShareCreated,
  RateLibrary,
  FIRM_PRIVACY_WORDING,
  RECORDED_BY_FIRM,
  type FirmNeed,
  type PlanScene,
} from '@tatva/contracts';
import { applyPlanCommand, createBlankPlan } from '@tatva/design';
import { newProject } from './room-service';
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RouteCatalogue } from '../src/common/access/route-catalogue';
import { FIRM_ROUTE_NEEDS } from '../src/modules/firms/firm-access';
import { conversationKit } from './conversations';
import { createHarness, type Harness } from './harness';
import { bearer } from './member';

/**
 * A firm, its staff by role, its private clients and a whole quote for a client who is not
 * on Tatva. Every name and number here is a made-up fixture.
 */
let h: Harness;
let k: ReturnType<typeof conversationKit>;
type Person = { token: string; userId: string };
const API = '/api/v1';
const server = () => h.app.getHttpServer();
const send = (p: Person, method: string, path: string, body?: object) => {
  const r = request(server())[method.toLowerCase() as 'get'](`${API}${path}`).set(bearer(p.token));
  return body === undefined ? r : r.send(body);
};
const get = (p: Person, path: string) => send(p, 'GET', path);
const post = (p: Person, path: string, body: object = {}) => send(p, 'POST', path, body);
const put = (p: Person, path: string, body: object) => send(p, 'PUT', path, body);
const setFlag = (key: string, enabled: boolean) =>
  h.db.sql`UPDATE settings SET value = ${JSON.stringify({ enabled })}::jsonb WHERE key = ${key}`;
const reason = (body: unknown) =>
  (body as { error: { details?: { reason?: string } } }).error.details?.reason;

const SECRET = { name: 'Zubin Marker', phone: '+91 90000 12345', note: 'marker-note-7731' };
const clientBody = {
  name: SECRET.name,
  contact: { kind: 'phone', value: SECRET.phone },
  note: SECRET.note,
};
const details = {
  business_name: 'Marker Interiors',
  address: 'Fixture street, Gurugram',
  state_code: null,
  gstin: '06ABCDE1234F1Z5',
  phone: null,
  email: null,
  number_prefix: 'MK',
  default_terms: 'Fixture terms',
  payment_instructions: 'Fixture bank line',
};
const line = {
  room: 'Bedroom',
  kind: 'item',
  label: 'Wardrobe',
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
};
const draft = {
  lines: [line],
  payment_terms: 'As agreed',
  gst_mode: 'exclusive',
  place_of_supply_state_code: '06',
  document_discount: null,
  round_to_rupee: false,
  valid_until: null,
};
const today = () => new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);

function scene(name: string, width = 3_600): PlanScene {
  return applyPlanCommand(createBlankPlan(name), {
    type: 'add_rect_room',
    x_mm: 0,
    y_mm: 0,
    w_mm: width,
    h_mm: 4_200,
    name: 'Bedroom',
    room_type: 'bedroom',
  });
}

const staff = {} as Record<FirmRole, Person & { phone: string; memberId: string }>;
let other: Person;
let stranger: Person;
let firmId: string;
let otherFirm: string;

const phoneOf = async (p: Person) =>
  (await h.db.sql<{ phone: string }[]>`SELECT phone FROM users WHERE id = ${p.userId}`)[0]!.phone;

/** Invites `p` with `role` and lets them accept. */
async function join_(firm: string, by: Person, p: Person, role: FirmRole) {
  const made = FirmMember.parse(
    (await post(by, `/firms/${firm}/members`, { phone: await phoneOf(p), role }).expect(201)).body,
  );
  await post(p, `/firm-invites/${made.id}/accept`).expect(200);
  return made.id;
}
async function newJob(by: Person = staff.owner, title = 'Bedroom work') {
  const c = FirmClient.parse(
    (await post(by, `/firms/${firmId}/clients`, clientBody).expect(201)).body,
  );
  const job = FirmJob.parse(
    (await post(by, `/firms/${firmId}/jobs`, { title, client_id: c.id }).expect(201)).body,
  );
  return { id: job.id, clientId: c.id, path: `/firms/${firmId}/jobs/${job.id}` };
}
async function finalQuote(path: string, by: Person = staff.owner) {
  await put(by, `${path}/estimates/draft/priced`, draft).expect(200);
  return QuoteDocument.parse((await post(by, `${path}/estimates/draft/finalise`).expect(200)).body);
}
const approval = (total: number, extra: object = {}) => ({
  total_paise: total,
  approved_on: today(),
  proof_kind: 'phone',
  proof_note: 'Said yes on a call',
  ...extra,
});

beforeAll(async () => {
  h = await createHarness({ rooms: 'firms', valkeyDb: 9 });
  k = conversationKit(h, '9771');
  for (const f of [
    'project_record',
    'quotation_studio',
    'plan_studio',
    'lab_firms',
    'lab_firm_rates',
    'lab_cost_sheet',
    'lab_proposal',
    'lab_client_rooms',
    'lab_firm_today',
    'lab_firm_site',
    'lab_firm_privacy',
    'lab_firm_exports',
    'lab_pilot_measure',
    'lab_actuals',
  ])
    await setFlag(`features.${f}`, true);
  await h.db.sql`UPDATE settings SET value = value || '{"project_create_per_day":1000}'::jsonb
                  WHERE key = 'limits.rate'`;
  const founder = await k.verifiedPro('Meera Founder');
  await put(founder, '/pro/quote-profile', { ...details, logo_file_id: null }).expect(200);
  firmId = Firm.parse(
    (await post(founder, '/firms', { business_name: 'Marker Interiors' }).expect(201)).body,
  ).id;
  staff.owner = { ...founder, phone: '', memberId: '' };
  for (const role of FirmRole.options.filter((r) => r !== 'owner')) {
    const p = await k.homeowner(`${role} Person`, 'homeowner');
    staff[role] = { ...p, phone: '', memberId: await join_(firmId, founder, p, role) };
  }
  other = await k.homeowner('Other Owner', 'homeowner');
  stranger = await k.homeowner('Stranger Person', 'homeowner');
  otherFirm = Firm.parse(
    (await post(other, '/firms', { business_name: 'Other Firm' }).expect(201)).body,
  ).id;
}, 180_000);
afterAll(async () => {
  await h?.close();
});

describe('the one access rule', () => {
  it('has a need for every firm route, and no other row', () => {
    const routes = h.app
      .get(RouteCatalogue)
      .routes()
      .filter((r) => /^\/api\/v1\/firm/.test(r.path))
      .map((r) => `${r.method} ${r.path.replace('/api/v1', '')}`)
      .sort();
    expect(routes).toEqual(Object.keys(FIRM_ROUTE_NEEDS).sort());
  });

  const rateFile = {
    file_name: 'rates.csv',
    file_base64: Buffer.from('Item,Unit,Rate\nA,nos,1').toString('base64'),
  };
  /** A body each route accepts, so the answer is about permission and never about the shape. */
  const BODY: Record<string, object> = {
    'PUT /firms/:firmId/details': details,
    'PUT /firms/:firmId/privacy/:purpose': {
      allowed: false,
      wording_version: FIRM_PRIVACY_WORDING,
    },
    'POST /firms/:firmId/deletion': { firm_name: 'Not its name' },
    'POST /firms/:firmId/rate-books/check': rateFile,
    'POST /firms/:firmId/rate-books': {
      ...rateFile,
      columns: {},
      defaults: { unit: null, gst_percent: null, gst_included: null },
      name: 'Matrix',
      city: null,
      starts_on: today(),
      ends_on: today(),
      expect: { sha256: '0'.repeat(64), latest_version: null, ready: 1, out: 0 },
    },
    'PUT /firms/:firmId/intelligence/rates': { book: null, revision: null },
    'PUT /firms/:firmId/intelligence/projects/:projectId': {
      project: { ...newProject(randomUUID()), concepts: [] },
      revision: null,
    },
    'PUT /firms/:firmId/intelligence/projects/:projectId/cost/rate': {
      version: 1,
      rate_key: 'board|sq_ft',
      scope: 'project',
      rate_paise: 100,
      was_paise: null,
    },
    'POST /firms/:firmId/intelligence/projects/:projectId/cost/try': {
      version: 1,
      swap: { kind: 'board', id: 'mr_ply' },
    },
    'POST /firms/:firmId/intelligence/projects/:projectId/cost/swap': {
      version: 1,
      swap: { kind: 'board', id: 'mr_ply' },
      total_paise: null,
    },
    'POST /firms/:firmId/intelligence/projects/:projectId/proposal': {
      design_version: 1,
      total_paise: 100,
      job_id: randomUUID(),
      valid_until: today(),
      payment_terms: '',
      place_of_supply_state_code: '06',
    },
    'POST /firms/:firmId/members': { phone: '9771099999', role: 'viewer' },
    'PATCH /firms/:firmId/members/:memberId': { role: 'viewer' },
    'POST /firms/:firmId/clients': clientBody,
    'PUT /firms/:firmId/clients/:clientId': clientBody,
    'POST /firms/:firmId/jobs': { title: 'Job', client_id: randomUUID() },
    'PATCH /firms/:firmId/jobs/:jobId': { title: 'Renamed' },
    'POST /firms/:firmId/jobs/:jobId/close': { outcome: 'done' },
    'POST /firms/:firmId/jobs/:jobId/plans': { scene: scene('Matrix plan') },
    'PUT /firms/:firmId/jobs/:jobId/estimates/draft/priced': draft,
    'POST /firms/:firmId/jobs/:jobId/estimates/draft/add-library-items': {
      items: [{ item_id: randomUUID() }],
    },
    'PUT /firms/:firmId/jobs/:jobId/estimates/draft/fee-options': { options: [] },
    'POST /firms/:firmId/jobs/:jobId/estimates/draft/fill-from-plan': { plan_id: randomUUID() },
    'POST /firms/:firmId/jobs/:jobId/estimates/draft/finalise': {},
    'POST /firms/:firmId/jobs/:jobId/estimates/:version/client-copy': { format: 'xlsx' },
    'PUT /firms/:firmId/jobs/:jobId/estimates/draft/scope': { rows: [], front_area: null },
    'PUT /firms/:firmId/jobs/:jobId/site/stages/:stage': { done: true },
    'POST /firms/:firmId/jobs/:jobId/site/questions': { question: 'Made up?', due: null },
    'PUT /firms/:firmId/jobs/:jobId/site/questions/:questionId': { answer: 'Made up.' },
    'POST /firms/:firmId/jobs/:jobId/site/photos': { file_id: randomUUID(), stage: 'measured' },
    'POST /firms/:firmId/jobs/:jobId/timings': {
      id: randomUUID(),
      job_code: 'J01',
      method: 'A',
      task: 'brief',
      first: { id: randomUUID(), ago_ms: 0, activity: 'work', by: 'firm' },
    },
    'POST /firms/:firmId/jobs/:jobId/timings/:timingId/taps': {
      taps: [{ id: randomUUID(), ago_ms: 0, act: { kind: 'pause' } }],
    },
    'POST /firms/:firmId/jobs/:jobId/estimates/:version/checks': { total_paise: 1, faults: [] },
    'POST /firms/:firmId/jobs/:jobId/actuals': {
      id: randomUUID(),
      line_id: null,
      label: 'Made up',
      quantity: null,
      amount_paise: 1,
      source: 'supplier_bill',
      source_ref: 'Made up',
      dated_on: '2026-12-01',
      reason: null,
      replaces: null,
    },
    'POST /firms/:firmId/jobs/:jobId/estimates/:version/shares': {},
    'POST /firms/:firmId/jobs/:jobId/estimates/:version/approval': approval(1),
  };
  const guarded = Object.entries(FIRM_ROUTE_NEEDS).filter(([, n]) => n !== 'signed_in');
  const url = (route: string, firm: string, job: string, clientId: string, memberId: string) =>
    route
      .split(' ')[1]!
      .replace(':firmId', firm)
      .replace(':jobId', job)
      .replace(':projectId', randomUUID())
      .replace(':clientId', clientId)
      .replace(':memberId', memberId)
      .replace(':version', '1')
      .replace(':exportId', randomUUID())
      .replace(':shareId', randomUUID())
      .replace(':timingId', randomUUID())
      .replace(':questionId', randomUUID())
      .replace(':stage', 'measured')
      .replace(':purpose', 'ai');

  it('gives each role exactly what the role table says, on every route', async () => {
    const wrong: string[] = [];
    for (const role of FirmRole.options) {
      const job = await newJob();
      await finalQuote(job.path);
      for (const [route, need] of guarded) {
        const own = need === 'self_or_staff';
        // Nobody below an owner may take the owner out.
        const target = own ? await ownerMember() : staff.viewer.memberId;
        if (own && role === 'owner') continue;
        const may = !own && FIRM_ROLE_CAN[role].includes(need as FirmNeed);
        await h.valkey.flushdb();
        const res = await send(
          staff[role],
          route.split(' ')[0]!,
          url(route, firmId, job.id, job.clientId, target),
          BODY[route],
        );
        // A role that may use a route is never told FORBIDDEN; one that may not always is.
        if ((res.status === 403) === may) wrong.push(`${role} ${route}: ${res.status}`);
        if (res.status >= 500) wrong.push(`${role} ${route}: ${res.status}`);
      }
    }
    expect(wrong).toEqual([]);
    expect(guarded.length).toBeGreaterThan(25);
  }, 180_000);

  it('answers 404 to a stranger, and to another firm that names a real id', async () => {
    const job = await newJob();
    await finalQuote(job.path);
    const wrong: string[] = [];
    for (const [route] of guarded) {
      const m = route.split(' ')[0]!;
      await h.valkey.flushdb();
      const real = url(route, firmId, job.id, job.clientId, staff.viewer.memberId);
      for (const p of [stranger, other]) {
        const res = await send(p, m, real, BODY[route]);
        if (res.status !== 404) wrong.push(`outsider ${route}: ${res.status}`);
      }
      // The right firm's owner, with an id that belongs to someone else.
      if (!/:(jobId|clientId|memberId)/.test(route)) continue;
      const mixed = url(route, otherFirm, job.id, job.clientId, staff.viewer.memberId);
      const res = await send(other, m, mixed, BODY[route]);
      if (res.status !== 404) wrong.push(`mixed ${route}: ${res.status}`);
    }
    expect(wrong).toEqual([]);
  }, 120_000);

  it('takes a client of another firm for no job', async () => {
    const theirs = FirmClient.parse(
      (await post(other, `/firms/${otherFirm}/clients`, { ...clientBody, name: 'Theirs' })).body,
    );
    await post(staff.owner, `/firms/${firmId}/jobs`, { title: 'X', client_id: theirs.id }).expect(
      404,
    );
  });

  it('is off with its switch', async () => {
    await setFlag('features.lab_firms', false);
    await get(staff.owner, '/firms').expect(404);
    await get(staff.owner, `/firms/${firmId}`).expect(404);
    await setFlag('features.lab_firms', true);
  });
});

const ownerMember = async () =>
  FirmMemberList.parse((await get(staff.owner, `/firms/${firmId}/members`)).body).data.find(
    (m) => m.is_you,
  )!.id;

describe('staff', () => {
  it('a person who blocked the inviter reads as any other number and is not asked', async () => {
    const away = await k.homeowner('Away Person', 'homeowner');
    await h.db.sql`INSERT INTO blocks (blocker_user_id, blocked_user_id)
                    VALUES (${away.userId}, ${staff.owner.userId})`;
    const r = await post(staff.owner, `/firms/${firmId}/members`, {
      phone: await phoneOf(away),
      role: 'designer',
    }).expect(201);
    const m = FirmMember.parse(r.body);
    expect(m).toMatchObject({ name: null, status: 'invited' });
    expect(FirmList.parse((await get(away, '/firms').expect(200)).body).invites).toEqual([]);
    await post(away, `/firm-invites/${m.id}/accept`).expect(404);
    await h.db.sql`DELETE FROM firm_members WHERE id = ${m.id}`;
  });

  it('never says whether an invited number has an account, or whose it is', async () => {
    const known = await k.homeowner('Known Invitee', 'homeowner');
    const a = await post(staff.owner, `/firms/${firmId}/members`, {
      phone: await phoneOf(known),
      role: 'designer',
    }).expect(201);
    const b = await post(staff.owner, `/firms/${firmId}/members`, {
      phone: '9771088888',
      role: 'designer',
    }).expect(201);
    for (const r of [a, b])
      expect(FirmMember.parse(r.body)).toMatchObject({ name: null, status: 'invited' });
    const [stored] = await h.db.sql<{ user_id: string | null; hash: string }[]>`
      SELECT user_id, invited_phone_hash AS hash FROM firm_members WHERE id = ${(a.body as { id: string }).id}`;
    expect(stored).toMatchObject({ user_id: null });
    expect(stored!.hash).toMatch(/^[0-9a-f]{64}$/);
    // Nobody else can answer it, and the viewer does not see who is waiting.
    await post(stranger, `/firm-invites/${(a.body as { id: string }).id}/accept`).expect(404);
    const seen = FirmMemberList.parse(
      (await get(staff.viewer, `/firms/${firmId}/members`).expect(200)).body,
    );
    expect(seen.data.every((m) => m.status === 'active' && m.phone_last4 === null)).toBe(true);
    const mine = FirmList.parse((await get(known, '/firms').expect(200)).body);
    expect(mine.invites).toMatchObject([{ firm_name: 'Marker Interiors', role: 'designer' }]);
    await post(known, `/firm-invites/${mine.invites[0]!.id}/decline`).expect(200);
    await get(known, `/firms/${firmId}`).expect(404);
    await post(staff.owner, `/firms/${firmId}/members`, {
      phone: '9771088888',
      role: 'viewer',
    }).expect(409);
  });

  it('lets a manager manage only the roles below theirs', async () => {
    const m = staff.manager;
    const owner = await ownerMember();
    await post(m, `/firms/${firmId}/members`, { phone: '9771077777', role: 'manager' }).expect(403);
    await send(m, 'PATCH', `/firms/${firmId}/members/${owner}`, { role: 'viewer' }).expect(403);
    await send(m, 'PATCH', `/firms/${firmId}/members/${m.memberId}`, { role: 'owner' }).expect(403);
    await send(m, 'PATCH', `/firms/${firmId}/members/${staff.designer.memberId}`, {
      role: 'manager',
    }).expect(403);
  });

  it('keeps an owner, also when two owners leave at the same moment', async () => {
    const owner = await ownerMember();
    const last = await send(staff.owner, 'DELETE', `/firms/${firmId}/members/${owner}`).expect(409);
    expect(reason(last.body)).toBe('last_owner');
    const a = await k.homeowner('Twin A', 'homeowner');
    const b = await k.homeowner('Twin B', 'homeowner');
    const firm = Firm.parse((await post(a, '/firms', { business_name: 'Twins' })).body).id;
    const bId = await join_(firm, a, b, 'owner');
    const aId = FirmMemberList.parse((await get(a, `/firms/${firm}/members`)).body).data.find(
      (m) => m.is_you,
    )!.id;
    const both = await Promise.all([
      send(a, 'DELETE', `/firms/${firm}/members/${aId}`),
      send(b, 'DELETE', `/firms/${firm}/members/${bId}`),
    ]);
    expect(both.map((r) => r.status).sort()).toEqual([204, 409]);
  });

  it('takes away all access when a person leaves, and keeps what they made', async () => {
    const p = await k.homeowner('Leaver Person', 'homeowner');
    const memberId = await join_(firmId, staff.owner, p, 'manager');
    const job = await newJob(p, 'Made by the leaver');
    const doc = await finalQuote(job.path, p);
    const plan = FirmJobPlanMade.parse(
      (await post(p, `${job.path}/plans`, { scene: scene('Leaver plan') }).expect(201)).body,
    );
    await get(p, `/plans/${plan.plan_id}`).expect(200);
    await send(p, 'DELETE', `/firms/${firmId}/members/${memberId}`).expect(204);
    for (const path of [
      `/firms/${firmId}`,
      `/firms/${firmId}/clients`,
      job.path,
      `${job.path}/estimates/1/document`,
      `/plans/${plan.plan_id}`,
      `/projects/${job.id}`,
    ])
      await get(p, path).expect(404);
    expect(FirmList.parse((await get(p, '/firms')).body).firms).toEqual([]);
    const kept = FirmJob.parse((await get(staff.owner, job.path).expect(200)).body);
    expect(kept.quotes![0]).toMatchObject({ quote_number: doc.quote_number, state: 'final' });
    expect(kept.plans.map((x) => x.id)).toEqual([plan.plan_id]);
    await get(staff.owner, `/plans/${plan.plan_id}`).expect(200);
  });

  it('gives a linked professional their rates back when they leave', async () => {
    const pro = await k.verifiedPro('Rates Person');
    const lib = RateLibrary.parse((await get(pro, '/pro/rate-library').expect(200)).body);
    expect(lib.project_types.length).toBeGreaterThan(0);
    const firm = Firm.parse((await post(pro, '/firms', { business_name: 'Rates Firm' })).body);
    expect(firm.has_rates).toBe(true);
    const next = await k.homeowner('Next Owner', 'homeowner');
    await join_(firm.id, pro, next, 'owner');
    const shared = RateLibrary.parse((await get(next, `/firms/${firm.id}/rate-library`)).body);
    expect(shared).toEqual(lib);
    const me = FirmMemberList.parse((await get(pro, `/firms/${firm.id}/members`)).body).data.find(
      (m) => m.is_you,
    )!.id;
    await send(next, 'DELETE', `/firms/${firm.id}/members/${me}`).expect(204);
    expect(
      RateLibrary.parse((await get(next, `/firms/${firm.id}/rate-library`)).body).project_types,
    ).toEqual([]);
  });
});

describe('private clients', () => {
  it('shows a contact and note only to the roles that may use them', async () => {
    const c = FirmClient.parse(
      (await post(staff.estimator, `/firms/${firmId}/clients`, clientBody).expect(201)).body,
    );
    expect(c).toMatchObject({ contact: { value: SECRET.phone }, note: SECRET.note });
    for (const role of ['designer', 'viewer'] as const) {
      const res = await get(staff[role], `/firms/${firmId}/clients`).expect(200);
      const text = JSON.stringify(res.body);
      expect(FirmClientList.parse(res.body).data.length).toBeGreaterThan(0);
      expect(text).not.toContain(SECRET.phone);
      expect(text).not.toContain(SECRET.note);
    }
  });

  it('erases a client for good and keeps the job', async () => {
    const job = await newJob();
    await send(staff.owner, 'DELETE', `/firms/${firmId}/clients/${job.clientId}`).expect(204);
    const [row] = await h.db.sql`
      SELECT name, contact_kind, contact_value, note, erased_at IS NOT NULL AS erased
        FROM firm_clients WHERE id = ${job.clientId}`;
    expect(row).toEqual({
      name: 'Removed client',
      contact_kind: null,
      contact_value: null,
      note: '',
      erased: true,
    });
    const kept = FirmJob.parse((await get(staff.owner, job.path).expect(200)).body);
    expect(kept.client.name).toBe('Removed client');
    await put(staff.owner, `/firms/${firmId}/clients/${job.clientId}`, clientBody).expect(404);
  });

  it('never puts a client in the audit log, an event, a notice or an AI module', async () => {
    const job = await newJob();
    await finalQuote(job.path);
    for (const table of ['audit_log', 'project_events', 'notifications', 'analytics_events']) {
      const [n] = await h.db.sql.unsafe<{ n: number }[]>(
        // Random ids, times and hashes are taken out first: their digits held 12345 once.
        `SELECT count(*)::int AS n FROM ${table} t,
                regexp_replace(t::text,
                  '[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}|:[0-9]{2}[.][0-9]{1,6}|[0-9a-f]{16,}',
                  '', 'g') AS words
          WHERE t::text LIKE '%Zubin%' OR t::text LIKE '%marker-note%'
             OR t::text ~ '90000 ?12345' OR words LIKE '%12345%'`,
      );
      expect({ table, n: n!.n }).toEqual({ table, n: 0 });
    }
    const dir = join(__dirname, '..', 'src', 'modules', 'firms');
    for (const f of readdirSync(dir))
      expect(readFileSync(join(dir, f), 'utf8')).not.toMatch(/from '.*\/ai\/|AiGateway|anthropic/i);
    // The tables themselves are read by the firms module only.
    const root = join(__dirname, '..', 'src');
    const readers = readdirSync(root, { recursive: true, encoding: 'utf8' })
      .filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'))
      .filter((f) => /\bfirm_clients\b/.test(readFileSync(join(root, f), 'utf8')));
    expect(readers.every((f) => f.replaceAll('\\', '/').includes('modules/firms/'))).toBe(true);
  });
});

describe('a whole job for an outside client', () => {
  it('goes from plan to a recorded agreement and tells nobody', async () => {
    const before = await counts();
    const job = await newJob(staff.owner, 'Whole bedroom');
    const planPath = `${job.path}/plans`;
    const plan = FirmJobPlanMade.parse(
      (await post(staff.designer, planPath, { scene: scene('Bedroom plan') }).expect(201)).body,
    ).plan_id;
    // The plan is the firm's: drawn by a designer, read by a viewer, owned by nobody.
    const opened = PlanDetail.parse((await get(staff.designer, `/plans/${plan}`).expect(200)).body);
    await put(staff.viewer, `/plans/${plan}`, {
      base_version: 1,
      scene: opened.scene,
    }).expect(404);
    for (const p of Object.values(staff)) {
      await send(p, 'DELETE', `/plans/${plan}`).expect(404);
      await post(p, `/plans/${plan}/shares`, {}).expect(404);
      const lib = await get(p, '/plans').expect(200);
      expect(JSON.stringify(lib.body)).not.toContain(plan);
    }

    const fill = `${job.path}/estimates/draft/fill-from-plan`;
    const draftPath = `${job.path}/estimates/draft/priced`;
    const first = FirmFilled.parse(
      (await post(staff.estimator, fill, { plan_id: plan }).expect(200)).body,
    );
    expect(first.added).toBeGreaterThan(0);
    const open = async () =>
      QuoteDraft.parse((await get(staff.estimator, draftPath).expect(200)).body);
    const filled = await open();
    expect(filled.client_name).toBe(SECRET.name);
    expect(filled.body.lines.every((l) => l.rate_paise === 0)).toBe(true);
    // A line with no rate cannot become a final quote.
    const early = await post(staff.estimator, `${job.path}/estimates/draft/finalise`).expect(422);
    expect(JSON.stringify(early.body)).toContain('unpriced');
    const priced = {
      ...filled.body,
      place_of_supply_state_code: '06',
      lines: filled.body.lines.map((l, i) => ({
        ...l,
        rate_paise: 10_000 + i,
        tax_rate_percent: 18,
        description: `Words ${i}`,
        discount: i === 0 ? { kind: 'percent', percent: 5 } : null,
      })),
    };
    await put(staff.estimator, draftPath, priced).expect(200);

    // The room grows: the lines follow, and keep the rate, tax, discount and words given to them.
    await put(staff.designer, `/plans/${plan}`, {
      base_version: 1,
      scene: scene('Bedroom plan', 4_800),
    }).expect(200);
    const again = FirmFilled.parse(
      (await post(staff.estimator, fill, { plan_id: plan }).expect(200)).body,
    );
    expect(again.plan_version).toBe(2);
    const grown = await open();
    const old = new Map(priced.lines.map((l) => [l.line_key, l]));
    let bigger = 0;
    for (const l of grown.body.lines) {
      const was = old.get(l.line_key);
      if (!was) continue;
      expect(l).toMatchObject({
        rate_paise: was.rate_paise,
        tax_rate_percent: 18,
        description: was.description,
        discount: was.discount,
      });
      if (l.quantity! > was.quantity!) bigger++;
    }
    expect(bigger).toBeGreaterThan(0);
    await put(staff.estimator, draftPath, {
      ...grown.body,
      lines: grown.body.lines.map((l) => ({
        ...l,
        rate_paise: l.rate_paise || 20_000,
        tax_rate_percent: 18,
      })),
    }).expect(200);

    const doc = QuoteDocument.parse(
      (await post(staff.estimator, `${job.path}/estimates/draft/finalise`).expect(200)).body,
    );
    expect(doc).toMatchObject({ status: 'sent', outside_client: true });
    expect(doc).not.toHaveProperty('professional_verified');
    expect(doc.quote_number).toMatch(/^MK\//);
    expect(doc.business!.business_name).toBe('Marker Interiors');

    // Nothing goes out before a person has checked it.
    await post(staff.owner, `${job.path}/estimates/1/shares`, {}).expect(409);
    await post(staff.owner, `${job.path}/estimates/1/checks`, {
      total_paise: doc.totals.total.paise,
      faults: [],
    }).expect(201);
    // The link shows the quote and nobody on the client's side.
    const link = QuoteShareCreated.parse(
      (await post(staff.owner, `${job.path}/estimates/1/shares`, {}).expect(201)).body,
    );
    const pub = await request(server()).get(`${API}/quote-links/${link.token}`).expect(200);
    expect(QuoteDocument.parse(pub.body).outside_client).toBe(true);
    for (const marker of [SECRET.name, SECRET.phone, SECRET.note])
      expect(JSON.stringify(pub.body)).not.toContain(marker);
    await post(staff.estimator, `${job.path}/estimates/1/exports`).expect(202);

    // The agreement: the right total, a day that can be true, and by a role that may.
    const total = doc.totals.total.paise;
    const agree = `${job.path}/estimates/1/approval`;
    expect(reason((await post(staff.manager, agree, approval(total + 1)).expect(409)).body)).toBe(
      'total_changed',
    );
    await post(staff.manager, agree, approval(total, { approved_on: '2020-01-01' })).expect(400);
    await post(staff.estimator, agree, approval(total)).expect(403);
    const done = FirmJob.parse(
      (await post(staff.manager, agree, approval(total)).expect(200)).body,
    );
    expect(done.status).toBe('approved');
    expect(done.quotes![0]!.approval).toMatchObject({
      label: 'Recorded by the firm',
      recorded_by: 'manager',
      proof_kind: 'phone',
      total: { paise: total },
    });
    expect(RECORDED_BY_FIRM).toBe('Recorded by the firm');
    await post(staff.manager, agree, approval(total)).expect(409);

    // A designer sees the job and no price of it.
    const drawn = FirmJob.parse((await get(staff.designer, job.path).expect(200)).body);
    expect(drawn).not.toHaveProperty('quotes');
    expect(Firm.parse((await get(staff.designer, `/firms/${firmId}`)).body).details).toBeNull();

    await post(staff.manager, `${job.path}/close`, { outcome: 'done' }).expect(200);
    await put(staff.owner, draftPath, draft).expect(409);
    await put(staff.designer, `/plans/${plan}`, {
      base_version: 2,
      scene: opened.scene,
    }).expect(409);

    // No card, notice, approval, milestone or conversation came of any of it.
    expect(await counts()).toEqual(before);
  }, 120_000);

  it('makes a new version, and only the newest can be recorded', async () => {
    const job = await newJob();
    const v1 = await finalQuote(job.path);
    await put(staff.owner, `${job.path}/estimates/draft/priced`, {
      ...draft,
      lines: [{ ...line, rate_paise: 150_000 }],
    }).expect(200);
    const path = `${job.path}/estimates/draft/finalise`;
    expect(JSON.stringify((await post(staff.owner, path).expect(422)).body)).toContain(
      'change_reason',
    );
    const v2 = QuoteDocument.parse(
      (await post(staff.owner, path, { change_reason: 'A larger wardrobe' }).expect(200)).body,
    );
    expect(v2.version).toBe(2);
    expect(v2.quote_number).not.toBe(v1.quote_number);
    const old = await post(
      staff.owner,
      `${job.path}/estimates/1/approval`,
      approval(v1.totals.total.paise),
    ).expect(409);
    expect(reason(old.body)).toBe('not_final');
    const now = FirmJob.parse((await get(staff.owner, job.path)).body);
    expect(now.quotes!.map((q) => q.state)).toEqual(['final', 'replaced']);
  });

  it('takes fee choices, and records the one the client chose', async () => {
    const job = await newJob();
    await put(staff.owner, `${job.path}/estimates/draft/priced`, draft).expect(200);
    await put(staff.owner, `${job.path}/estimates/draft/fee-options`, {
      options: [
        {
          title: 'Design fee',
          basis: { method: 'fixed', amount_paise: 50_000 },
          tax: { treatment: 'taxable', rate_percent: 18 },
          scope: '',
          deliverables: '',
          exclusions: '',
        },
      ],
    }).expect(200);
    const doc = QuoteDocument.parse(
      (await post(staff.owner, `${job.path}/estimates/draft/finalise`).expect(200)).body,
    );
    const total = doc.totals.total.paise;
    const agree = `${job.path}/estimates/1/approval`;
    await post(staff.owner, agree, approval(total)).expect(400);
    const fee = doc.fee_options[0]!;
    const done = FirmJob.parse(
      (
        await post(
          staff.owner,
          agree,
          approval(total, { fee_option_id: fee.fee_option_id }),
        ).expect(200)
      ).body,
    );
    expect(done.quotes![0]!.approval!.total.paise).toBe(total + fee.total.paise);
  });

  it('takes a plan or a source of someone else into no quote', async () => {
    const a = await newJob();
    const b = await newJob();
    const plan = FirmJobPlanMade.parse(
      (await post(staff.owner, `${b.path}/plans`, { scene: scene('B') }).expect(201)).body,
    ).plan_id;
    await post(staff.owner, `${a.path}/estimates/draft/fill-from-plan`, { plan_id: plan }).expect(
      404,
    );
    const source = {
      kind: 'plan',
      plan_id: plan,
      plan_version: 1,
      boq_line_id: 'x',
      caution: false,
      rate_card_id: null,
      band: null,
    };
    await put(staff.owner, `${a.path}/estimates/draft/priced`, {
      ...draft,
      lines: [{ ...line, source }],
    }).expect(400);
    // A copy is taken from a plan the person owns, never from another firm's or person's.
    const mine = PlanDetail.parse(
      (await post(staff.owner, '/plans', { scene: scene('My own') }).expect(201)).body,
    );
    await post(staff.owner, `${a.path}/plans`, { copy_plan_id: mine.id }).expect(201);
    await post(staff.manager, `${a.path}/plans`, { copy_plan_id: mine.id }).expect(404);
    await post(staff.manager, `${a.path}/plans`, { copy_plan_id: plan }).expect(404);
  });

  it('stays out of every marketplace route and list', async () => {
    const job = await newJob();
    await finalQuote(job.path);
    for (const p of [staff.owner, staff.manager]) {
      await get(p, `/projects/${job.id}`).expect(404);
      await get(p, `/projects/${job.id}/estimates/1/document`).expect(404);
      expect(JSON.stringify((await get(p, '/projects')).body)).not.toContain(job.id);
    }
    const quotes = ProQuoteList.parse((await get(staff.owner, '/pro/quotes').expect(200)).body);
    expect(JSON.stringify(quotes)).not.toContain(job.id);
    expect(
      FirmJobList.parse((await get(staff.owner, `/firms/${firmId}/jobs`)).body).data.map(
        (j) => j.id,
      ),
    ).toContain(job.id);
    // And a marketplace job is no firm job, even for the same professional.
    const c = await k.homeowner('Market Client', 'homeowner');
    const chat = (await k.enquire(c.token, (staff.owner as unknown as { proId: string }).proId))
      .conversation.id;
    await post(staff.owner, `/conversations/${chat}/messages`, {
      body: 'Hello.',
      client_msg_id: randomUUID(),
    }).expect(201);
    const market = (
      (await post(staff.owner, `/conversations/${chat}/projects`, { title: 'M' }).expect(201))
        .body as { id: string }
    ).id;
    await get(staff.owner, `/firms/${firmId}/jobs/${market}`).expect(404);
    await get(staff.owner, `/firms/${firmId}/jobs/${market}/estimates/draft/priced`).expect(404);
  });
});

async function counts() {
  const [row] = await h.db.sql`
    SELECT (SELECT count(*)::int FROM messages) AS messages,
           (SELECT count(*)::int FROM notifications) AS notifications,
           (SELECT count(*)::int FROM approvals) AS approvals,
           (SELECT count(*)::int FROM project_milestones) AS milestones,
           (SELECT count(*)::int FROM conversations) AS conversations`;
  return row;
}

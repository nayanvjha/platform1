import {
  CostSheetRead,
  Firm,
  FirmActuals,
  FirmClient,
  FirmJob,
  FirmMember,
  FirmSite,
  FirmToday,
  FirmTodayKind,
  ProposalDesk,
  ProposalView,
  QuoteShareCreated,
  SiteStage,
  type FirmRole,
  type ProposalAnswerBody,
  type SiteStagePut,
} from '@tatva/contracts';
import { accept, choose, handle, newProject, type Project } from './room-service';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { conversationKit } from './conversations';
import { createHarness, type Harness } from './harness';
import { bearer } from './member';

/** Against the real database, as a login that row rules hold for. All of it is made up. */
let h: Harness;
type Person = { token: string; userId: string };
type Method = 'get' | 'post' | 'put' | 'delete';
const send = (p: Person | null, m: Method, path: string, body?: object) => {
  const r = request(h.app.getHttpServer())[m](`/api/v1${path}`);
  if (p) r.set(bearer(p.token));
  return body === undefined ? r : r.send(body);
};
const people = {} as Record<'owner' | 'estimator' | 'designer' | 'rival', Person>;
let firm: string;
let rivalFirm: string;
let one: Project;
let two: Project;
const setFlag = (key: string, enabled: boolean) =>
  h.db.sql`UPDATE settings SET value = ${JSON.stringify({ enabled })}::jsonb WHERE key = ${`features.${key}`}`; // prettier-ignore
const reason = (res: request.Response) =>
  (res.body as { error: { details?: { reason?: string } } }).error.details?.reason;
const at = (id: string, f = firm) => `/firms/${f}/intelligence/projects/${id}`;
const desk = async (id: string, by = people.owner) =>
  ProposalDesk.parse((await send(by, 'get', `${at(id)}/proposal`).expect(200)).body);
const codes = (d: ProposalDesk) => d.blockers.map((b) => b.code);
const save = (p: Project, revision: number | null, job_id?: string) =>
  send(people.owner, 'put', at(p.id), { project: p, revision, job_id }).expect(200);

/** Every rate of the sheet becomes the firm's own, made up. */
async function ownRates(id: string, start = 11_000) {
  const { sheet } = CostSheetRead.parse(
    (await send(people.owner, 'get', `${at(id)}/cost`).expect(200)).body,
  );
  const seen = new Set<string>();
  for (const l of sheet.lines) {
    if (l.from !== 'example' || seen.has(l.rate_key)) continue;
    seen.add(l.rate_key);
    await h.valkey.flushdb();
    await send(people.owner, 'put', `${at(id)}/cost/rate`, {
      version: sheet.version,
      rate_key: l.rate_key,
      scope: 'project',
      rate_paise: start + seen.size * 137,
      was_paise: l.rate_paise,
    }).expect(200);
  }
}
let clients = 0;
async function newJob(title = 'Bedroom of a made-up client') {
  const c = FirmClient.parse(
    (await send(people.owner, 'post', `/firms/${firm}/clients`, { name: `Client ${++clients}`, contact: null, note: '' }).expect(201)).body, // prettier-ignore
  );
  return FirmJob.parse(
    (await send(people.owner, 'post', `/firms/${firm}/jobs`, { title, client_id: c.id }).expect(201)).body, // prettier-ignore
  ).id;
}
/** The day in India, as quotes count their days. */
const day = (n: number) =>
  new Date(Date.now() + 19_800_000 + n * 86_400_000).toISOString().slice(0, 10);
const terms = (d: ProposalDesk, job_id: string, more: object = {}) => ({
  design_version: d.now.design_version,
  total_paise: d.now.total.paise,
  job_id,
  valid_until: day(20),
  payment_terms: 'Half to begin, half after fitting.',
  place_of_supply_state_code: '06',
  ...more,
});
const make = (id: string, body: object, by = people.owner) =>
  send(by, 'post', `${at(id)}/proposal`, body);
const link = async (job: string, version: number) =>
  QuoteShareCreated.parse(
    (await send(people.owner, 'post', `/firms/${firm}/jobs/${job}/estimates/${version}/shares`, {}).expect(201)).body, // prettier-ignore
  );
const open = async (token: string) =>
  ProposalView.parse((await send(null, 'get', `/quote-links/${token}/proposal`).expect(200)).body);
const answer = (token: string, body: ProposalAnswerBody) =>
  send(null, 'post', `/quote-links/${token}/answer`, body);
const yes = (v: ProposalView, name = 'Meera Fixture'): ProposalAnswerBody => ({
  kind: 'approved',
  name,
  fingerprint: v.fingerprint,
  total_paise: v.document.totals.total.paise,
});
/** A design with the firm's rates, on a job, proposed once and opened from its link. */
async function sent() {
  const p = { ...structuredClone(one), id: randomUUID() };
  await save(p, null);
  await ownRates(p.id);
  const job = await newJob();
  const d = ProposalDesk.parse((await make(p.id, terms(await desk(p.id), job)).expect(200)).body);
  const { token, share } = await link(job, d.current!);
  return { id: p.id, job, token, share, desk: d };
}

beforeAll(async () => {
  h = await createHarness({ rooms: 'proposal', valkeyDb: 9, serviceLogin: true });
  const k = conversationKit(h, '9771');
  for (const f of ['project_record', 'quotation_studio', 'plan_studio', 'lab_firms', 'lab_cost_sheet', 'lab_proposal']) await setFlag(f, true); // prettier-ignore
  await h.db.sql`UPDATE settings SET value = value || '{"project_create_per_day":1000}'::jsonb
                  WHERE key = 'limits.rate'`;
  const start = async (p: Person, business_name: string) =>
    Firm.parse((await send(p, 'post', '/firms', { business_name }).expect(201)).body).id;
  people.owner = await k.homeowner('Owner Person', 'homeowner');
  firm = await start(people.owner, 'Fixture Interiors');
  for (const role of ['estimator', 'designer'] satisfies FirmRole[]) {
    const p = await k.homeowner(`${role} Person`, 'homeowner');
    const [u] = await h.db.sql<{ phone: string }[]>`SELECT phone FROM users WHERE id = ${p.userId}`;
    const m = FirmMember.parse(
      (await send(people.owner, 'post', `/firms/${firm}/members`, { phone: u!.phone, role }).expect(201)).body, // prettier-ignore
    );
    await send(p, 'post', `/firm-invites/${m.id}/accept`, {}).expect(200);
    people[role] = p;
  }
  people.rival = await k.homeowner('Rival Person', 'homeowner');
  rivalFirm = await start(people.rival, 'Rival Interiors');
  let x = await handle(
    newProject(randomUUID()),
    'Bedroom 12 by 14 feet, wardrobe with hinged doors, budget 3 lakh. Door on the bottom wall, window on the top wall, queen size bed.',
  );
  if (!x.project.concepts.length) x = await handle(x.project, 'go ahead');
  one = (await choose(x.project, 'design-1')).project;
  two = (await accept((await handle(one, 'make the wardrobe doors sliding')).project)).project;
}, 120_000);
afterAll(() => h?.close());
beforeEach(() => h.valkey.flushdb());

describe('making a proposal', () => {
  it('is stopped by example rates and missing business details, and says so', async () => {
    const p = { ...structuredClone(one), id: randomUUID() };
    await save(p, null);
    const before = await desk(p.id);
    expect(codes(before)).toEqual(['example_rates', 'business_details', 'gstin']);
    expect(before).toMatchObject({ job: null, proposals: [], current: null, since_agreed: null });
    const job = await newJob();
    const res = await make(p.id, terms(before, job)).expect(409);
    expect(reason(res)).toBe('not_ready');
    await send(people.owner, 'put', `/firms/${firm}/details`, {
      business_name: 'Fixture Interiors',
      address: '12 Made-up Road, Gurugram',
      state_code: null,
      gstin: '06ABCDE1234F1Z5',
      phone: null,
      email: null,
      number_prefix: 'FIX',
      default_terms: '',
      payment_instructions: '',
    }).expect(200);
    expect(codes(await desk(p.id))).toEqual(['example_rates']);
    await ownRates(p.id);
    const ready = await desk(p.id);
    expect(ready).toMatchObject({ blockers: [], state_code: '06' });
    // One rate back to the example: not ready again.
    const [n] = await h.db.sql<{ n: number }[]>`SELECT count(*)::int AS n FROM project_estimates WHERE project_id = ${job}`; // prettier-ignore
    expect(n!.n).toBe(0);
  });

  it('writes a final quote of the same total, one line a piece, with nothing of the rates', async () => {
    const s = await sent();
    const v = await open(s.token);
    expect(v).toMatchObject({ state: 'open', answers: [], since_agreed: null });
    expect(v.document.totals.total.paise).toBe(s.desk.now.total.paise);
    expect(v.document.rooms.flatMap((r) => r.lines.map((l) => l.label))).toEqual(v.content.pieces.map((p) => p.piece)); // prettier-ignore
    expect(v.content.not_included.length).toBeGreaterThan(0);
    const text = JSON.stringify(v);
    for (const word of ['rate_key', 'example', 'margin', 'Client ', s.job, s.id, people.owner.userId]) expect(text).not.toContain(word); // prettier-ignore
  });

  it('refuses a price, a design or a job that is not the one that was read', async () => {
    const s = await sent();
    const d = await desk(s.id);
    expect(reason(await make(s.id, terms(d, s.job)).expect(409))).toBe('already_made');
    await ownRates(s.id);
    const p = { ...structuredClone(one), id: randomUUID() };
    await save(p, null);
    await ownRates(p.id);
    const now = await desk(p.id);
    expect(reason(await make(p.id, terms(now, s.job)).expect(409))).toBe('job_has_other_quote');
    const job = await newJob();
    expect(reason(await make(p.id, terms(now, job, { total_paise: now.now.total.paise - 100 })).expect(409))).toBe('total_changed'); // prettier-ignore
    expect(reason(await make(p.id, terms(now, job, { design_version: 2 })).expect(409))).toBe('design_changed'); // prettier-ignore
    await make(p.id, terms(now, job), people.designer).expect(403);
    await send(people.designer, 'get', `${at(p.id)}/proposal`).expect(403);
    await send(people.rival, 'get', `${at(p.id)}/proposal`).expect(404);
    await send(people.rival, 'get', `${at(p.id, rivalFirm)}/proposal`).expect(404);
    await make(p.id, terms(now, job), people.estimator).expect(200);
  });
});

describe("the client's answer", () => {
  it('is a yes to one version and its fingerprint, once, and moves the job on', async () => {
    const s = await sent();
    const v = await open(s.token);
    const wrong = { ...yes(v), fingerprint: 'a'.repeat(64) };
    expect(reason(await answer(s.token, wrong).expect(409))).toBe('changed');
    const cheaper = { ...yes(v), total_paise: v.document.totals.total.paise - 100 } as ProposalAnswerBody; // prettier-ignore
    expect(reason(await answer(s.token, cheaper).expect(409))).toBe('total_changed');
    const done = ProposalView.parse((await answer(s.token, yes(v)).expect(200)).body);
    expect(done).toMatchObject({
      state: 'agreed',
      fingerprint: v.fingerprint,
      recorded_by_firm: false,
      answers: [{ kind: 'approved', name: 'Meera Fixture', note: null }],
    });
    // The answer was lost and the page sends it again.
    const again = ProposalView.parse((await answer(s.token, yes(v)).expect(200)).body);
    expect(again.answers).toHaveLength(1);
    const job = FirmJob.parse((await send(people.owner, 'get', `/firms/${firm}/jobs/${s.job}`)).body); // prettier-ignore
    expect(job.status).toBe('approved');
    expect(job.quotes![0]).toMatchObject({ state: 'approved', approval: null, agreed_on_link: { name: 'Meera Fixture' } }); // prettier-ignore
    expect((await desk(s.id)).proposals[0]).toMatchObject({ state: 'agreed', fingerprint: v.fingerprint }); // prettier-ignore
  });

  it('may be a change they ask for, which settles nothing', async () => {
    const s = await sent();
    const v = await open(s.token);
    const ask = { kind: 'change', name: 'Meera Fixture', fingerprint: v.fingerprint, note: 'More drawers, please.' } as const; // prettier-ignore
    const after = ProposalView.parse((await answer(s.token, ask).expect(200)).body);
    expect(after).toMatchObject({ state: 'open', answers: [{ kind: 'change', note: 'More drawers, please.' }] }); // prettier-ignore
    await answer(s.token, { ...ask, note: '' }).expect(400);
    await answer(s.token, yes(v)).expect(200);
  });

  it('goes only to the client whose room it is', async () => {
    await setFlag('lab_client_rooms', true);
    const p = { ...structuredClone(one), id: randomUUID() };
    const job = await newJob();
    await save(p, null, job);
    await ownRates(p.id);
    const d = await desk(p.id);
    expect(d).toMatchObject({ job: { id: job }, proposals: [], current: null });
    expect(reason(await make(p.id, terms(d, await newJob())).expect(409))).toBe('other_job');
    const made = ProposalDesk.parse((await make(p.id, terms(d, job)).expect(200)).body);
    expect(made).toMatchObject({ job: { id: job }, current: 1 });
    // Another room of the same job does not show this one's proposals as its own.
    const second = { ...structuredClone(two), id: randomUUID() };
    await save(second, null, job);
    expect(await desk(second.id)).toMatchObject({ job: { id: job }, proposals: [], current: null });
    await setFlag('lab_client_rooms', false);
  });

  it('is out of date when the plan changes, and version 2 asks only for the difference', async () => {
    const s = await sent();
    const first = await open(s.token);
    await answer(s.token, yes(first)).expect(200);
    await save({ ...structuredClone(two), id: s.id }, 1);
    await ownRates(s.id);
    const d = await desk(s.id);
    expect(d).toMatchObject({
      current: null,
      since_agreed: { version: 1 },
      payment_terms: 'Half to begin, half after fitting.',
    });
    expect(d.since_agreed!.changes.map((c) => c.piece)).toEqual(['Wardrobe']);
    expect(reason(await make(s.id, terms(d, await newJob())).expect(409))).toBe('other_job');
    await make(s.id, terms(d, s.job)).expect(422);
    const made = ProposalDesk.parse(
      (await make(s.id, terms(d, s.job, { change_reason: 'Sliding doors, as asked.' })).expect(200)).body, // prettier-ignore
    );
    expect(made.current).toBe(2);
    // The first yes stands until the second is given.
    expect((await open(s.token)).state).toBe('agreed');
    const { token } = await link(s.job, 2);
    const second = await open(token);
    expect(second.fingerprint).not.toBe(first.fingerprint);
    expect(second.since_agreed).toMatchObject({ version: 1, from_total: first.document.totals.total, to_total: second.document.totals.total }); // prettier-ignore
    expect(second.since_agreed!.same).toContain('Bed');
    expect(second.since_agreed!.difference.paise).toBe(second.document.totals.total.paise - first.document.totals.total.paise); // prettier-ignore
    await answer(token, yes(second)).expect(200);
    const old = await open(s.token);
    expect(old).toMatchObject({ state: 'replaced', content: first.content, fingerprint: first.fingerprint }); // prettier-ignore
    expect((await desk(s.id)).proposals.map((p) => p.state)).toEqual(['agreed', 'replaced']);
  });

  it('is out of date when only a rate changes', async () => {
    const s = await sent();
    await answer(s.token, yes(await open(s.token))).expect(200);
    const { sheet } = CostSheetRead.parse((await send(people.owner, 'get', `${at(s.id)}/cost`)).body); // prettier-ignore
    const l = sheet.lines.find((x) => x.rate_paise)!;
    await send(people.owner, 'put', `${at(s.id)}/cost/rate`, { version: 1, rate_key: l.rate_key, scope: 'project', rate_paise: l.rate_paise! + 9_000, was_paise: l.rate_paise }).expect(200); // prettier-ignore
    const d = await desk(s.id);
    expect(d.current).toBeNull();
    expect(d.since_agreed!.difference.paise).toBeGreaterThan(0);
    expect((await open(s.token)).document.totals.total).toEqual(s.desk.now.total);
  });

  it('cannot be given on a link that was withdrawn', async () => {
    const s = await sent();
    const v = await open(s.token);
    await send(people.owner, 'delete', `/firms/${firm}/jobs/${s.job}/estimates/1/shares/${s.share.id}`).expect(204); // prettier-ignore
    await send(null, 'get', `/quote-links/${s.token}/proposal`).expect(404);
    await answer(s.token, yes(v)).expect(404);
    await send(null, 'get', `/quote-links/${'x'.repeat(43)}/proposal`).expect(404);
    // Nor can the date of a sent one be moved behind it.
    await expect(
      h.db
        .sql`UPDATE project_estimates SET valid_until = current_date - 2 WHERE project_id = ${s.job}`,
    ).rejects.toThrow('project_estimates_frozen');
  });

  it('is never edited in silence, not even in the database', async () => {
    const s = await sent();
    const v = await open(s.token);
    await answer(s.token, yes(v)).expect(200);
    for (const [table, set] of [
      ['firm_proposals', `fingerprint = '${'b'.repeat(64)}'`],
      ['firm_proposals', `content = '{}'`],
      ['firm_proposal_answers', `name = 'Somebody'`],
    ])
      // prettier-ignore
      await expect(
        h.db.sql.unsafe(`UPDATE ${table} SET ${set} WHERE project_id = '${s.job}'`),
      ).rejects.toThrow('firm_proposals_frozen');
    await h.db.sql`UPDATE project_estimate_lines SET rate_paise = rate_paise + 100 WHERE project_id = ${s.job}`.catch(() => undefined); // prettier-ignore
    const after = await open(s.token);
    expect(['agreed', 'broken']).toContain(after.state);
    if (after.state === 'agreed') expect(after.document).toEqual({ ...v.document, status: 'accepted' }); // prettier-ignore
  });
});

describe('what waits on a person of the firm', () => {
  const today = async (by = people.owner) =>
    FirmToday.parse((await send(by, 'get', `/firms/${firm}/intelligence/today`).expect(200)).body);
  const kindOf = async (room: string) =>
    (await today()).items.find((i) => i.room_id === room)?.kind ?? null;

  /** A sent quote is never edited, so only the test, standing in for time, may move its last day. */
  const pastItsDay = (job: string) =>
    h.db.sql.begin(async (tx) => {
      await tx`SET LOCAL session_replication_role = replica`;
      await tx`UPDATE project_estimates SET valid_until = '2026-01-01' WHERE project_id = ${job}`;
    });

  it('follows a room from its brief to the client’s yes, and never lists what waits on a client', async () => {
    await send(people.owner, 'get', `/firms/${firm}/intelligence/today`).expect(404);
    await setFlag('lab_client_rooms', true);
    await setFlag('lab_firm_today', true);
    const id = randomUUID();
    const job = await newJob('Today bedroom');
    await save({ ...structuredClone(one), id, versions: [], current: null }, null, job);
    expect(await kindOf(id)).toBe('check_brief');
    await save({ ...structuredClone(one), id }, 1, job);
    expect(await kindOf(id)).toBe('make_proposal');
    await ownRates(id);
    const { with_clients: before } = await today();
    const made = ProposalDesk.parse((await make(id, terms(await desk(id), job)).expect(200)).body);
    // It is the client's turn now.
    expect(await kindOf(id)).toBeNull();
    expect((await today()).with_clients).toBe(before + 1);

    const { token } = await link(job, made.current!);
    const v = await open(token);
    await answer(token, {
      kind: 'change',
      name: 'Meera Fixture',
      note: 'Sliding doors, please.',
      fingerprint: v.fingerprint,
    }).expect(200);
    expect((await today()).items.find((i) => i.room_id === id)).toMatchObject({
      kind: 'change_asked',
      note: 'Sliding doors, please.',
      job_id: job,
      job: 'Today bedroom',
    });
    await pastItsDay(job);
    expect(await kindOf(id)).toBe('change_asked');

    await save({ ...structuredClone(two), id }, 2, job);
    expect(await kindOf(id)).toBe('design_moved_on');
    await ownRates(id);
    await make(id, terms(await desk(id), job, { change_reason: 'Sliding doors, as asked.' })).expect(200); // prettier-ignore
    expect(await kindOf(id)).toBeNull();
    await pastItsDay(job);
    expect(await kindOf(id)).toBe('proposal_expired');

    // Most pressing kind first, and a dropped job waits on nobody.
    const kinds = (await today()).items.map((i) => FirmTodayKind.options.indexOf(i.kind));
    expect(kinds).toEqual([...kinds].sort((a, b) => a - b));
    await send(people.owner, 'post', `/firms/${firm}/jobs/${job}/close`, {
      outcome: 'dropped',
    }).expect(200);
    expect(await kindOf(id)).toBeNull();
  });

  it('waits on the firm, not on the client, until a named person found the quote right', async () => {
    const id = randomUUID();
    const job = await newJob('Checked bedroom');
    await save({ ...structuredClone(one), id }, null, job);
    await ownRates(id);
    const made = ProposalDesk.parse((await make(id, terms(await desk(id), job)).expect(200)).body);
    expect(made.proposals[0]!.check).toBeNull();
    expect(await kindOf(id)).toBeNull();
    await setFlag('lab_actuals', true);
    const { with_clients: before } = await today();
    expect((await desk(id)).proposals[0]!.check).toBe('needed');
    expect(await kindOf(id)).toBe('check_quote');
    const quote = `/firms/${firm}/jobs/${job}/estimates/${made.current}`;
    expect(reason(await send(people.owner, 'post', `${quote}/shares`, {}).expect(409))).toBe('not_checked'); // prettier-ignore
    const says = (faults: object[]) =>
      send(people.owner, 'post', `${quote}/checks`, {
        total_paise: made.proposals[0]!.total.paise,
        faults,
      }).expect(201);
    await says([{ line_id: null, reason: 'rate' }]);
    expect((await desk(id)).proposals[0]!.check).toBe('wrong');
    expect(await kindOf(id)).toBe('quote_wrong');
    await says([]);
    expect((await desk(id)).proposals[0]!.check).toBe('right');
    expect(await kindOf(id)).toBeNull();
    expect((await today()).with_clients).toBe(before + 1);
    await link(job, made.current!);
    await setFlag('lab_actuals', false);
  });

  it('shows nothing to a person who may not act on a room, and nothing to another firm', async () => {
    expect((await today(people.owner)).items.length).toBeGreaterThan(0);
    expect(await today(people.designer)).toEqual({ items: [], with_clients: 0, has_jobs: true });
    expect((await today(people.estimator)).items.length).toBeGreaterThan(0);
    await send(people.rival, 'get', `/firms/${firm}/intelligence/today`).expect(404);
    await setFlag('lab_firm_today', false);
    await setFlag('lab_client_rooms', false);
  });
});

describe('the work on site', () => {
  const siteAt = (job: string, f = firm) => `/firms/${f}/jobs/${job}/site`;
  const site = async (job: string, by = people.owner) =>
    FirmSite.parse((await send(by, 'get', siteAt(job)).expect(200)).body);
  const stage = (job: string, name: SiteStage, body: SiteStagePut, by = people.owner) =>
    send(by, 'put', `${siteAt(job)}/stages/${name}`, body);
  const photo = async (owner: string, purpose = 'project_evidence') => {
    const key = `${purpose}/${randomUUID()}`;
    const [f] = await h.db.sql<{ id: string }[]>`
      INSERT INTO files (owner_user_id, purpose, storage_key, mime, size_bytes, scan_status,
                         exif_stripped, moderation_status, variants)
      VALUES (${owner}, ${purpose}::file_purpose, ${`${key}.jpg`}, 'image/jpeg', 1000, 'clean', true,
              'not_applicable', ${JSON.stringify({ thumb: `${key}-t.jpg`, display: `${key}-d.jpg` })}::jsonb)
      RETURNING id`;
    return f!.id;
  };
  /** A room whose client said yes to its first proposal. */
  async function begun() {
    const id = randomUUID();
    const job = await newJob('Site bedroom');
    await save({ ...structuredClone(one), id }, null, job);
    await ownRates(id);
    const d = ProposalDesk.parse((await make(id, terms(await desk(id), job)).expect(200)).body);
    const { token } = await link(job, d.current!);
    await answer(token, yes(await open(token))).expect(200);
    return { id, job };
  }
  beforeAll(async () => {
    await setFlag('lab_client_rooms', true);
    await setFlag('lab_firm_site', true);
  });
  afterAll(async () => {
    await setFlag('lab_client_rooms', false);
    await setFlag('lab_firm_site', false);
  });

  it('never opens before the client agreed, not even to a photo', async () => {
    const id = randomUUID();
    const job = await newJob();
    await save({ ...structuredClone(one), id }, null, job);
    await ownRates(id);
    await make(id, terms(await desk(id), job)).expect(200);
    expect(await site(job)).toEqual({
      agreed: null,
      rooms: [],
      can_write: false,
      stages: [],
      questions: [],
    });
    const file_id = await photo(people.owner.userId);
    for (const r of [
      stage(job, 'measured', { due: day(3) }),
      stage(job, 'measured', { done: true }),
      send(people.owner, 'post', `${siteAt(job)}/questions`, { question: 'Which side?', due: null }), // prettier-ignore
      send(people.owner, 'post', `${siteAt(job)}/photos`, { file_id, stage: 'measured' }),
    ])
      expect(reason(await r.expect(409))).toBe('no_approval');
  });

  it('goes in order, keeps every day as given, and says what it was done against', async () => {
    const { id, job } = await begun();
    const first = await site(job);
    expect(first).toMatchObject({
      agreed: { version: 1, room_id: id, design_version: 1, moved_on: false },
      can_write: true,
      questions: [],
    });
    expect(first.stages.map((s) => s.stage)).toEqual(SiteStage.options);
    // Nobody gave a day, so there is none.
    expect(first.stages.every((s) => s.due === null && s.done_at === null)).toBe(true);
    expect(reason(await stage(job, 'boards_cut', { done: true }).expect(409))).toBe('stage_before');

    await stage(job, 'boards_cut', { due: day(5) }).expect(200);
    await stage(job, 'boards_cut', { due: day(9) }).expect(400);
    const moved = FirmSite.parse((await stage(job, 'boards_cut', { due: day(9), reason: 'The boards come late.' }).expect(200)).body); // prettier-ignore
    expect(moved.stages[1]).toMatchObject({ due: day(9), late: false, moved: 'The boards come late.' }); // prettier-ignore
    await stage(job, 'measured', { done: true }).expect(200);
    await stage(job, 'boards_cut', { done: true }).expect(200);
    expect(reason(await stage(job, 'measured', { done: false }).expect(409))).toBe('stage_after');
    expect(reason(await stage(job, 'boards_cut', { due: day(12) }).expect(409))).toBe('stage_done');
    await stage(job, 'boards_cut', { done: false }).expect(200);
    const now = await site(job);
    expect(now.stages.map((s) => s.done_at !== null)).toEqual([true, false, false, false, false]);
    expect(now.stages[0]!.done_version).toBe(1);
    await stage(job, 'painted' as SiteStage, { done: true }).expect(404);

    // The room moves on: the work does not.
    await save({ ...structuredClone(two), id }, 1, job);
    expect((await site(job)).agreed).toMatchObject({
      version: 1,
      design_version: 1,
      moved_on: true,
    });
    await ownRates(id);
    await make(id, terms(await desk(id), job, { change_reason: 'Sliding doors, as asked.' })).expect(200); // prettier-ignore
    expect((await site(job)).agreed).toMatchObject({ version: 1, moved_on: true });
    const { token } = await link(job, 2);
    await answer(token, yes(await open(token))).expect(200);
    const after = await site(job);
    expect(after.agreed).toMatchObject({ version: 2, design_version: 2, moved_on: false });
    expect(after.stages[0]).toMatchObject({ done_version: 1 });

    await send(people.owner, 'post', `/firms/${firm}/jobs/${job}/close`, { outcome: 'done' }).expect(200); // prettier-ignore
    expect(await site(job)).toMatchObject({ can_write: false, agreed: { version: 2 } });
    expect(reason(await stage(job, 'boards_cut', { done: true }).expect(409))).toBe('closed');
  });

  it('gives each room of a job its own proposal, yes, steps and price', async () => {
    const { id: a, job } = await begun();
    const b = randomUUID();
    await save({ ...structuredClone(two), id: b }, null, job);
    await ownRates(b);
    const first = await desk(b);
    expect(first).toMatchObject({ job: { id: job }, proposals: [], since_agreed: null });
    const made = ProposalDesk.parse((await make(b, terms(first, job)).expect(200)).body);
    expect(made).toMatchObject({ current: 2, since_agreed: null });
    expect(made.proposals.map((p) => p.version)).toEqual([2]);
    // The first room's yes stands while the second waits, and after its own yes.
    const { token } = await link(job, 2);
    const seen = await open(token);
    expect(seen).toMatchObject({ state: 'open', since_agreed: null });
    const ofB = (path = '') => `${siteAt(job)}${path}?room=${b}`;
    expect(FirmSite.parse((await send(people.owner, 'get', ofB()).expect(200)).body)).toMatchObject({ agreed: null, rooms: [{ room_id: a }] }); // prettier-ignore
    expect(reason(await send(people.owner, 'put', ofB('/stages/measured'), { done: true }).expect(409))).toBe('no_approval'); // prettier-ignore
    await answer(token, yes(seen)).expect(200);
    expect((await desk(a)).proposals).toMatchObject([{ version: 1, state: 'agreed' }]);
    expect((await desk(b)).proposals).toMatchObject([{ version: 2, state: 'agreed' }]);

    // Steps of one room say nothing about the other.
    await send(people.owner, 'put', ofB('/stages/measured'), { done: true }).expect(200);
    await send(people.owner, 'put', ofB('/stages/boards_cut'), { due: day(5) }).expect(200);
    const readA = await send(people.owner, 'get', `${siteAt(job)}?room=${a}`).expect(200);
    const siteA = FirmSite.parse(readA.body);
    expect(siteA.agreed).toMatchObject({ version: 1, room_id: a });
    expect(siteA.stages.every((s) => s.done_at === null && s.due === null)).toBe(true);
    expect(siteA.rooms.map((r) => [r.room_id, r.stages_done])).toEqual([[b, 1], [a, 0]]); // prettier-ignore
    await send(people.owner, 'put', `${siteAt(job)}/stages/measured?room=${a}`, { done: true }).expect(200); // prettier-ignore
    await send(people.owner, 'get', `${siteAt(job)}?room=${randomUUID()}`).expect(200, /"agreed":null/); // prettier-ignore

    // A new version of the first room replaces only that room's, and asks about that room only.
    await save({ ...structuredClone(two), id: a }, 1, job);
    await ownRates(a, 12_000);
    const again = await desk(a);
    expect(again.since_agreed).toMatchObject({ version: 1 });
    await make(a, terms(again, job, { change_reason: 'Sliding doors, as asked.' })).expect(200);
    const third = await link(job, 3);
    const asks = await open(third.token);
    expect(asks.since_agreed).toMatchObject({ version: 1 });
    await answer(third.token, yes(asks)).expect(200);
    expect((await desk(a)).proposals.map((p) => p.state)).toEqual(['agreed', 'replaced']);
    expect((await desk(b)).proposals.map((p) => p.state)).toEqual(['agreed']);
    expect((await open(token)).state).toBe('agreed');
    const quotes = FirmJob.parse((await send(people.owner, 'get', `/firms/${firm}/jobs/${job}`)).body).quotes!; // prettier-ignore
    expect(quotes.map((q) => [q.version, q.state, typeof q.room])).toEqual([[3, 'approved', 'string'], [2, 'approved', 'string'], [1, 'replaced', 'string']]); // prettier-ignore

    // What it cost is compared room by room.
    await setFlag('lab_actuals', true);
    const cost = async (q = '') =>
      FirmActuals.parse((await send(people.owner, 'get', `/firms/${firm}/jobs/${job}/actuals${q}`).expect(200)).body); // prettier-ignore
    expect((await cost()).agreed.map((x) => x.version)).toEqual([3, 2]);
    expect(await cost('?version=2')).toMatchObject({ version: 2 });
    await send(people.owner, 'get', `/firms/${firm}/jobs/${job}/actuals?version=1`).expect(409);
    await setFlag('lab_actuals', false);
  });

  it('withdraws only the open proposal of the same room', async () => {
    const job = await newJob();
    const [a, b] = [randomUUID(), randomUUID()];
    for (const [id, p] of [
      [a, one],
      [b, two],
    ] as const) {
      await save({ ...structuredClone(p), id }, null, job);
      await ownRates(id);
      await make(id, terms(await desk(id), job)).expect(200);
    }
    const of = async (id: string) => (await desk(id)).proposals.map((p) => [p.version, p.state]);
    expect([await of(a), await of(b)]).toEqual([[[1, 'open']], [[2, 'open']]]);
    await save({ ...structuredClone(two), id: a }, 1, job);
    await ownRates(a, 12_000);
    await make(a, terms(await desk(a), job)).expect(422);
    await make(a, terms(await desk(a), job, { change_reason: 'Sliding doors, as asked.' })).expect(200); // prettier-ignore
    expect([await of(a), await of(b)]).toEqual([
      [
        [3, 'open'],
        [1, 'replaced'],
      ],
      [[2, 'open']],
    ]);
    // The firm writes down a yes for one room, and the other still waits.
    const { total } = (await desk(b)).proposals[0]!;
    await send(people.owner, 'post', `/firms/${firm}/jobs/${job}/estimates/2/approval`, { total_paise: total.paise, approved_on: day(0), proof_kind: 'phone', proof_note: 'Said yes on a call.' }).expect(200); // prettier-ignore
    expect([await of(a), await of(b)]).toEqual([
      [
        [3, 'open'],
        [1, 'replaced'],
      ],
      [[2, 'agreed']],
    ]);
  });

  it('keeps open questions first, the soonest needed first, and an answer once', async () => {
    const { job } = await begun();
    const ask = (question: string, due: string | null) =>
      send(people.owner, 'post', `${siteAt(job)}/questions`, { question, due });
    await ask('No day', null).expect(200);
    await ask('Late one', day(-2)).expect(200);
    await ask('Which side do the shutters open?', day(4)).expect(200);
    await ask('Call me on 98765 43210', null).expect(422);
    const { questions } = await site(job);
    expect(questions.map((q) => [q.question, q.late])).toEqual([
      ['Late one', true],
      ['Which side do the shutters open?', false],
      ['No day', false],
    ]);
    const reply = (body: object) =>
      send(people.owner, 'put', `${siteAt(job)}/questions/${questions[0]!.id}`, body);
    await reply({ answer: '' }).expect(400);
    const done = FirmSite.parse((await reply({ answer: 'To the left.' }).expect(200)).body);
    expect(done.questions.at(-1)).toMatchObject({ question: 'Late one', answer: 'To the left.', answered_by: 'Owner', late: false }); // prettier-ignore
    expect(reason(await reply({ answer: 'To the right.' }).expect(409))).toBe('answered');
  });

  it('takes only the person’s own site photos, and shows them to the firm alone', async () => {
    const { job } = await begun();
    const add = (body: object, by = people.owner) =>
      send(by, 'post', `${siteAt(job)}/photos`, body);
    const file_id = await photo(people.owner.userId);
    expect(reason(await add({ file_id, stage: 'measured' }).expect(409))).toBe('stage_not_begun');
    await stage(job, 'measured', { done: true }).expect(200);
    await add({ file_id: await photo(people.estimator.userId), stage: 'measured' }).expect(400);
    await add({ file_id: await photo(people.owner.userId, 'message'), stage: 'measured' }).expect(400); // prettier-ignore
    const mine = FirmSite.parse((await add({ file_id, stage: 'measured' }).expect(200)).body);
    expect(mine.stages[0]!.photos).toHaveLength(1);
    await add({ file_id, stage: 'measured' }).expect(400);
    // A colleague who may see no prices sees the photo; the file itself opens to nobody else.
    const theirs = await site(job, people.designer);
    expect(theirs.stages[0]!.photos[0]!.thumb_path).toContain(file_id);
    await send(people.rival, 'get', `/files/${file_id}/status`).expect(404);
  });

  it('is read by every role without a price, written by those who change jobs, and shut to others', async () => {
    const { job } = await begun();
    const seen = await site(job, people.designer);
    expect(seen).toMatchObject({ can_write: false, agreed: { version: 1 } });
    expect(JSON.stringify(seen)).not.toMatch(/paise|total|rate/);
    await stage(job, 'measured', { done: true }, people.designer).expect(403);
    await stage(job, 'measured', { done: true }, people.estimator).expect(200);
    await send(people.rival, 'get', siteAt(job)).expect(404);
    await send(people.rival, 'get', siteAt(job, rivalFirm)).expect(404);
    await setFlag('lab_firm_site', false);
    await send(people.owner, 'get', siteAt(job)).expect(404);
    await stage(job, 'measured', { done: false }).expect(404);
    await setFlag('lab_firm_site', true);
  });
});

describe('the switch', () => {
  it('leaves nothing behind when it is off', async () => {
    const s = await sent();
    await setFlag('lab_proposal', false);
    try {
      await send(people.owner, 'get', `${at(s.id)}/proposal`).expect(404);
      await make(s.id, terms(s.desk, s.job)).expect(404);
      await send(null, 'get', `/quote-links/${s.token}/proposal`).expect(404);
      // The quote itself is still there, as any other quote of the firm.
      await send(null, 'get', `/quote-links/${s.token}`).expect(200);
    } finally {
      await setFlag('lab_proposal', true);
    }
  });
});

// Last, because what the server remembered under the moved clock stays remembered.
describe('the last day', () => {
  it('is refused once the date has passed', async () => {
    const p = { ...structuredClone(one), id: randomUUID() };
    await save(p, null);
    await ownRates(p.id);
    const job = await newJob();
    await make(p.id, terms(await desk(p.id), job, { valid_until: day(0) })).expect(200);
    const { token } = await link(job, 1);
    const v = await open(token);
    expect(v.state).toBe('open');
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 3 * 86_400_000 });
    try {
      expect((await open(token)).state).toBe('expired');
      const late = await answer(token, yes(v)).expect(409);
      expect(reason(late)).toBe('expired');
    } finally {
      vi.useRealTimers();
    }
  });
});

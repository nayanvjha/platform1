import {
  Firm,
  FirmClient,
  FirmJob,
  FirmMember,
  IntelligenceProjectList,
  IntelligenceProjectRead,
  IntelligenceProjectSaved,
  IntelligenceRates,
  type FirmRole,
  type IntelligenceRateBook,
} from '@tatva/contracts';
import {
  accept,
  choose,
  clientBrief,
  correctBrief,
  designBrief,
  handle,
  newProject,
  takeBrief,
  withRates,
  type Project,
} from './room-service';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { conversationKit } from './conversations';
import { createHarness, type Harness } from './harness';
import { bearer } from './member';

/** Tatva Intelligence work on the server: two made-up firms, made-up rates, a real database. */
let h: Harness;
type Person = { token: string; userId: string };
const send = (p: Person, method: string, path: string, body?: object) => {
  const verb = method.toLowerCase() as 'get';
  const r = request(h.app.getHttpServer())[verb](`/api/v1${path}`).set(bearer(p.token));
  return body === undefined ? r : r.send(body);
};
const people = {} as Record<'owner' | 'manager' | 'estimator' | 'designer' | 'viewer' | 'rival' | 'stranger', Person>; // prettier-ignore
let firm: string;
let rivalFirm: string;
const at = (id: string, f = firm) => `/firms/${f}/intelligence/projects/${id}`;
const ratesAt = (f = firm) => `/firms/${f}/intelligence/rates`;
const book: IntelligenceRateBook = {
  name: 'Fixture Interiors',
  front_per_sq_ft: { hinged: 1_400, sliding: 1_650, loft: 700 },
  gst_percent: 18,
};
let one: Project;
let two: Project;
const copy = (p: Project): Project => ({ ...structuredClone(p), id: randomUUID() });
const put = (p: Project, revision: number | null, by = people.owner, job_id?: string) =>
  send(by, 'PUT', at(p.id), { project: p, revision, job_id });
const saved = async (p: Project, revision: number | null = null, by = people.owner) =>
  IntelligenceProjectSaved.parse((await put(p, revision, by).expect(200)).body);
const problem = (body: unknown) =>
  (body as { error: { code: string; details: { issues?: { path: string; rule: string }[] } } })
    .error;

beforeAll(async () => {
  h = await createHarness({ rooms: 'intelligence', valkeyDb: 8 });
  const k = conversationKit(h, '9763');
  for (const f of [
    'project_record',
    'quotation_studio',
    'plan_studio',
    'lab_firms',
    'lab_client_rooms',
  ])
    await h.db
      .sql`UPDATE settings SET value = '{"enabled":true}'::jsonb WHERE key = ${`features.${f}`}`;
  const start = async (p: Person, name: string) =>
    Firm.parse((await send(p, 'POST', '/firms', { business_name: name }).expect(201)).body).id;
  people.owner = await k.homeowner('Owner Person', 'homeowner');
  firm = await start(people.owner, 'Fixture Interiors');
  for (const role of ['manager', 'estimator', 'designer', 'viewer'] satisfies FirmRole[]) {
    const p = await k.homeowner(`${role} Person`, 'homeowner');
    const [{ phone }] = (await h.db.sql`SELECT phone FROM users WHERE id = ${p.userId}`) as unknown as [{ phone: string }]; // prettier-ignore
    const made = FirmMember.parse(
      (await send(people.owner, 'POST', `/firms/${firm}/members`, { phone, role }).expect(201))
        .body,
    );
    await send(p, 'POST', `/firm-invites/${made.id}/accept`, {}).expect(200);
    people[role] = p;
  }
  people.rival = await k.homeowner('Rival Person', 'homeowner');
  rivalFirm = await start(people.rival, 'Rival Interiors');
  people.stranger = await k.homeowner('Stranger Person', 'homeowner');

  const asked = await handle(
    withRates(newProject(randomUUID()), book),
    'Bedroom 12 by 14 feet, wardrobe with hinged doors, budget 3 lakh. Door on the bottom wall, window on the top wall, queen size bed.',
  );
  const designs = asked.project.concepts.length
    ? asked.project
    : (await handle(asked.project, 'go ahead')).project;
  one = (await choose(designs, 'design-1')).project;
  two = (await accept((await handle(one, 'make the wardrobe doors sliding')).project)).project;
  expect([one.versions.length, two.versions.length]).toEqual([1, 2]);
}, 120_000);
afterAll(() => h?.close());
beforeEach(() => h.valkey.flushdb());

describe("a room in a firm's job", () => {
  const MESSAGE =
    'Mrs Fixture here. My bedroom is 12 by 14 feet. I need a king bed and a wardrobe.';
  const newJob = async (by = people.owner, f = firm) => {
    const client = FirmClient.parse(
      (await send(by, 'POST', `/firms/${f}/clients`, { name: 'Mrs Fixture', contact: null, note: '' }).expect(201)).body,
    ); // prettier-ignore
    const job = FirmJob.parse(
      (await send(by, 'POST', `/firms/${f}/jobs`, { title: 'Bedroom', client_id: client.id }).expect(201)).body,
    ); // prettier-ignore
    return { client: client.id, job: job.id };
  };
  const room = async () => {
    const { project } = await takeBrief(newProject(randomUUID()), MESSAGE);
    const right = await correctBrief(project, { pieces: ['wardrobe'] });
    const made = (await designBrief(right.project)).project;
    return (await choose(made, made.concepts[0]!.id)).project;
  };
  const list = (job: string, by = people.owner, f = firm) =>
    send(by, 'GET', `/firms/${f}/intelligence/projects?job=${job}`);

  it('is listed under its job, keeps the job on later saves and gives the same total back', async () => {
    const { job } = await newJob();
    const p = await room();
    await put(p, null, people.owner, job).expect(200);
    const rows = IntelligenceProjectList.parse((await list(job).expect(200)).body).data;
    expect(rows.map((r) => [r.id, r.job_id, r.total_paise])).toEqual([
      [p.id, job, p.versions[0]!.estimate.total_paise],
    ]);
    await put({ ...p, title: 'Main bedroom' }, 1).expect(200);
    const back = IntelligenceProjectRead.parse(
      (await send(people.viewer, 'GET', at(p.id)).expect(200)).body,
    );
    expect([back.job_id, back.revision]).toEqual([job, 2]);
    const other = await newJob();
    await put(p, 2, people.owner, other.job).expect(404);
    expect((await list(other.job).expect(200)).body).toEqual({ data: [] });
  }, 60_000);

  it('never opens to another firm, nor hangs on its job', async () => {
    const mine = await newJob();
    const theirs = await newJob(people.rival, rivalFirm);
    const p = await room();
    await put(p, null, people.owner, mine.job).expect(200);
    await list(mine.job, people.rival).expect(404);
    await list(mine.job, people.rival, rivalFirm).expect(404);
    await list(mine.job, people.stranger).expect(404);
    await put(copy(p), null, people.owner, theirs.job).expect(404);
    await send(people.rival, 'PUT', at(randomUUID(), rivalFirm), {
      project: p,
      revision: null,
      job_id: mine.job,
    }).expect(400);
    await expect(
      h.db.sql`UPDATE intelligence_projects SET job_id = ${theirs.job} WHERE id = ${p.id}`,
    ).rejects.toThrow(/intelligence_projects_job_fk/);
  }, 60_000);

  it('takes no more changes once the job is dropped, and stays readable', async () => {
    const { job } = await newJob();
    const p = await room();
    await put(p, null, people.owner, job).expect(200);
    await send(people.owner, 'POST', `/firms/${firm}/jobs/${job}/close`, { outcome: 'dropped' }).expect(200); // prettier-ignore
    expect(problem((await put({ ...p, title: 'Late' }, 1).expect(409)).body).code).toBe('PROJECT_STATE'); // prettier-ignore
    await send(people.owner, 'GET', at(p.id)).expect(200);
  }, 60_000);

  it("loses the client's words when the client is removed, and keeps sizes and prices", async () => {
    const { client, job } = await newJob();
    const p = await room();
    await put(p, null, people.owner, job).expect(200);
    await send(people.owner, 'DELETE', `/firms/${firm}/clients/${client}`).expect(204);
    const { project: back } = (await send(people.owner, 'GET', at(p.id)).expect(200)).body as { project: Project }; // prettier-ignore
    expect(JSON.stringify(back)).not.toContain('Fixture here');
    expect((await clientBrief(back)).rows.every((r) => r.words === null)).toBe(true);
    expect((await clientBrief(back)).values).toEqual((await clientBrief(p)).values);
    expect(back.versions).toEqual(JSON.parse(JSON.stringify(p.versions)));
  }, 60_000);

  it('answers 404 for a job while its own switch is off, and leaves other projects alone', async () => {
    const { job } = await newJob();
    const p = await room();
    const flip = (on: boolean) =>
      h.db
        .sql`UPDATE settings SET value = ${JSON.stringify({ enabled: on })}::text::jsonb WHERE key = 'features.lab_client_rooms'`;
    await flip(false);
    try {
      await list(job).expect(404);
      await put(p, null, people.owner, job).expect(404);
      await put(p, null).expect(200);
    } finally {
      await flip(true);
    }
  }, 60_000);
});

describe('projects kept by a firm', () => {
  it('gives back the whole project, version by version, to the rupee', async () => {
    const p = copy(two);
    expect(await saved(p)).toMatchObject({ revision: 1 });
    const back = IntelligenceProjectRead.parse(
      (await send(people.viewer, 'GET', at(p.id)).expect(200)).body,
    );
    expect(back.project).toEqual(JSON.parse(JSON.stringify(p)));
    const list = IntelligenceProjectList.parse(
      (await send(people.viewer, 'GET', `/firms/${firm}/intelligence/projects`).expect(200)).body,
    );
    expect(list.data.find((r) => r.id === p.id)).toMatchObject({
      title: 'Bedroom, 12 by 14 feet',
      total_paise: two.versions[1]!.estimate.total_paise,
      versions: 2,
      rates: book.name,
    });
  });

  it('carries on after a reload, as the core left it', async () => {
    const p = copy(one);
    await saved(p);
    const { project } = (await send(people.manager, 'GET', at(p.id)).expect(200)).body as { project: Project }; // prettier-ignore
    const next = (await accept((await handle(project, 'make the wardrobe doors sliding')).project))
      .project;
    expect(await saved(next, 1, people.manager)).toMatchObject({ revision: 2 });
  });

  it('lets one of two people save, and tells the other', async () => {
    const p = copy(one);
    await saved(p);
    const both = await Promise.all([
      put({ ...p, title: 'By the owner' }, 1),
      put({ ...p, title: 'By the manager' }, 1, people.manager),
    ]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(problem(both.find((r) => r.status === 409)!.body).code).toBe('DESIGN_VERSION_CONFLICT');
  });

  it('takes the same save twice when its answer was lost', async () => {
    const p = copy(one);
    expect((await saved(p)).revision).toBe(1);
    expect((await saved(p)).revision).toBe(1);
    const next = { ...p, title: 'Another name' };
    expect((await saved(next, 1)).revision).toBe(2);
    expect((await saved(next, 1)).revision).toBe(2);
    await put(p, 1).expect(409);
  });

  it('never changes or loses a version once it is kept', async () => {
    const p = copy(two);
    await saved(p);
    const changed = structuredClone(p);
    changed.versions[0]!.title = 'Something else';
    const a = await put(changed, 1).expect(400);
    expect(problem(a.body).details.issues).toEqual([{ path: 'project.versions.1', rule: 'changed' }]); // prettier-ignore
    const b = await put({ ...p, versions: [p.versions[1]!] }, 1).expect(400);
    expect(problem(b.body).details.issues).toEqual([{ path: 'project.versions.1', rule: 'missing' }]); // prettier-ignore
    await expect(
      h.db.sql`UPDATE intelligence_versions SET total_paise = 1 WHERE project_id = ${p.id}`,
    ).rejects.toThrow(/never changed/);
    const [row] = (await h.db.sql`SELECT revision FROM intelligence_projects WHERE id = ${p.id}`) as unknown as [{ revision: number }]; // prettier-ignore
    expect(row.revision).toBe(1);
  });

  it('keeps no price that the engines do not work out themselves', async () => {
    const tamper = async (edit: (v: Project['versions'][number]) => void) => {
      const p = copy(one);
      edit(p.versions[0]!);
      const r = await put(p, null).expect(400);
      expect((await h.db.sql`SELECT 1 FROM intelligence_projects WHERE id = ${p.id}`).length).toBe(0); // prettier-ignore
      return problem(r.body).details.issues?.[0]?.rule;
    };
    expect(await tamper((v) => (v.estimate.total_paise -= 100_000))).toBe('price');
    expect(await tamper((v) => (v.options.rates!.front_per_sq_ft.hinged = 900))).toBe('price');
    expect(await tamper((v) => (v.scene.cabinet_runs![0]!.start_mm += 40_000))).toBe(
      'does_not_fit',
    );
  });

  it('refuses a project sent under another id, and a current version that is not there', async () => {
    const p = copy(one);
    await send(people.owner, 'PUT', at(randomUUID()), { project: p, revision: null }).expect(400);
    await put({ ...p, current: 7 }, null).expect(400);
    await put(p, 3).expect(404);
  });

  it('deletes a project with its versions, and writes down that it was done but not what was in it', async () => {
    const p = copy(two);
    await saved(p);
    await send(people.viewer, 'DELETE', at(p.id)).expect(403);
    await send(people.owner, 'DELETE', at(p.id)).expect(204);
    await send(people.owner, 'GET', at(p.id)).expect(404);
    const left = await h.db.sql`SELECT 1 FROM intelligence_versions WHERE project_id = ${p.id}`;
    expect(left.length).toBe(0);
    const [log] = (await h.db
      .sql`SELECT after FROM audit_log WHERE action = 'firm.intelligence_project_delete'
      ORDER BY created_at DESC LIMIT 1`) as unknown as [{ after: object }];
    expect(log.after).toEqual({ project_id: p.id });
  });
});

describe('one firm and another', () => {
  it('never finds, changes or deletes the project of another firm, also under its real id', async () => {
    const p = copy(one);
    await saved(p);
    for (const who of [people.rival, people.stranger]) {
      await send(who, 'GET', at(p.id)).expect(404);
      await send(who, 'DELETE', at(p.id)).expect(404);
      await send(who, 'PUT', at(p.id), { project: p, revision: 1 }).expect(404);
      await send(who, 'GET', ratesAt()).expect(404);
    }
    await send(people.rival, 'GET', at(p.id, rivalFirm)).expect(404);
    await send(people.rival, 'DELETE', at(p.id, rivalFirm)).expect(404);
    // The same id in another firm is another project, and the first one is not touched.
    const mine = { ...p, title: 'Rival work' };
    await send(people.rival, 'PUT', at(p.id, rivalFirm), { project: mine, revision: null }).expect(200); // prettier-ignore
    const back = await send(people.owner, 'GET', at(p.id)).expect(200);
    expect((back.body as { project: Project }).project.title).toBe(p.title);
    const list = await send(people.rival, 'GET', `/firms/${rivalFirm}/intelligence/projects`);
    expect((list.body as IntelligenceProjectList).data.map((r) => r.title)).toEqual(['Rival work']);
  });

  it('lets each role do what the role table says', async () => {
    const p = copy(one);
    await saved(p);
    await send(people.designer, 'GET', at(p.id)).expect(403);
    await send(people.designer, 'GET', ratesAt()).expect(403);
    await put(p, 1, people.designer).expect(403);
    await put(p, 1, people.viewer).expect(403);
    await saved({ ...p, title: 'By the estimator' }, 1, people.estimator);
  });

  it('answers 404 while the switch is off', async () => {
    const flag = (on: boolean) => h.db.sql`UPDATE settings SET value = ${JSON.stringify({ enabled: on })}::jsonb WHERE key = 'features.lab_firms'`; // prettier-ignore
    await flag(false);
    await send(people.owner, 'GET', `/firms/${firm}/intelligence/projects`).expect(404);
    await flag(true);
  });
});

describe('the rate book', () => {
  const set = (b: object | null, revision: number | null, by = people.owner) =>
    send(by, 'PUT', ratesAt(), { book: b, revision });
  it('is set, changed by one person at a time and taken away, and changes no price already kept', async () => {
    const p = copy(one);
    await saved(p);
    expect((await send(people.viewer, 'GET', ratesAt()).expect(200)).body).toEqual({ book: null, revision: null }); // prettier-ignore
    const first = IntelligenceRates.parse((await set(book, null).expect(200)).body);
    expect(first).toEqual({ book, revision: 1 });
    await set({ ...book, gst_percent: 12 }, null).expect(409);
    const dearer = { ...book, front_per_sq_ft: { ...book.front_per_sq_ft, hinged: 1_900 } };
    await set(dearer, 1).expect(200);
    await set(book, 1).expect(409);
    const back = await send(people.owner, 'GET', at(p.id)).expect(200);
    expect((back.body as { project: Project }).project.versions).toEqual(JSON.parse(JSON.stringify(p.versions))); // prettier-ignore
    await set({ ...book, name: '' }, 2).expect(400);
    await set(null, 2).expect(200);
    expect((await send(people.rival, 'GET', ratesAt(rivalFirm)).expect(200)).body).toEqual({ book: null, revision: null }); // prettier-ignore
  });
});

it('takes a long room of forty versions', async () => {
  const p = copy(one);
  const v = p.versions[0]!;
  p.versions = Array.from({ length: 40 }, (_, i) => ({ ...v, n: i + 1 }));
  await saved(p);
  await saved({ ...p, title: 'Again' }, 1);
  const back = await send(people.owner, 'GET', at(p.id)).expect(200);
  expect((back.body as { project: Project }).project.versions).toHaveLength(40);
  expect(Buffer.byteLength(JSON.stringify(p))).toBeGreaterThan(100_000);
}, 60_000);

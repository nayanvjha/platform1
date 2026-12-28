import {
  COST_LOT,
  CostChange,
  type CostSheet,
  CostSheetRead,
  CostTry,
  Firm,
  FirmMember,
  type CostSheetLine,
  type FirmRole,
} from '@tatva/contracts';
import { accept, choose, handle, newProject, type Project } from './room-service';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { conversationKit } from './conversations';
import { createHarness, type Harness } from './harness';
import { bearer } from './member';

/** Against the real database: two made-up firms with the same project and made-up rates. */
let h: Harness;
type Person = { token: string; userId: string };
const send = (p: Person, method: 'get' | 'post' | 'put', path: string, body?: object) => {
  const r = request(h.app.getHttpServer())[method](`/api/v1${path}`).set(bearer(p.token));
  return body === undefined ? r : r.send(body);
};
const people = {} as Record<'owner' | 'estimator' | 'designer' | 'viewer' | 'rival' | 'stranger', Person>; // prettier-ignore
let firm: string;
let rivalFirm: string;
let one: Project;
let two: Project;
const setFlag = (key: string, enabled: boolean) =>
  h.db
    .sql`UPDATE settings SET value = ${JSON.stringify({ enabled })}::jsonb WHERE key = ${`features.${key}`}`;
const at = (id: string, f = firm) => `/firms/${f}/intelligence/projects/${id}`;
const save = (p: Project, revision: number | null, by = people.owner, f = firm) =>
  send(by, 'put', at(p.id, f), { project: p, revision }).expect(200);
const read = async (id: string, version?: number, by = people.owner, f = firm) =>
  CostSheetRead.parse(
    (await send(by, 'get', `${at(id, f)}/cost${version ? `?version=${version}` : ''}`).expect(200))
      .body,
  ).sheet;
const put = (id: string, l: CostSheetLine, scope: 'project' | 'firm', rate_paise: number | null, more: object = {}, by = people.owner, f = firm) =>
  send(by, 'put', `${at(id, f)}/cost/rate`, { version: 1, rate_key: l.rate_key, scope, rate_paise, was_paise: l.rate_paise, ...more }); // prettier-ignore
const handles = (s: CostSheet) => s.lines.find((l) => l.item.startsWith('Handles'))!;
const fresh = async (p: Project, by = people.owner, f = firm) => {
  const c = { ...structuredClone(p), id: randomUUID() };
  await save(c, null, by, f);
  return c;
};
const reason = (body: unknown) =>
  (body as { error: { details: { reason?: string } } }).error.details.reason;

beforeAll(async () => {
  h = await createHarness({ rooms: 'cost-sheet', valkeyDb: 8 });
  const k = conversationKit(h, '9764');
  for (const f of ['project_record', 'quotation_studio', 'plan_studio', 'lab_firms', 'lab_cost_sheet']) await setFlag(f, true); // prettier-ignore
  const start = async (p: Person, name: string) =>
    Firm.parse((await send(p, 'post', '/firms', { business_name: name }).expect(201)).body).id;
  people.owner = await k.homeowner('Owner Person', 'homeowner');
  firm = await start(people.owner, 'Fixture Interiors');
  for (const role of ['estimator', 'designer', 'viewer'] satisfies FirmRole[]) {
    const p = await k.homeowner(`${role} Person`, 'homeowner');
    const [{ phone }] = (await h.db.sql`SELECT phone FROM users WHERE id = ${p.userId}`) as unknown as [{ phone: string }]; // prettier-ignore
    const made = FirmMember.parse(
      (await send(people.owner, 'post', `/firms/${firm}/members`, { phone, role }).expect(201))
        .body,
    );
    await send(p, 'post', `/firm-invites/${made.id}/accept`, {}).expect(200);
    people[role] = p;
  }
  people.rival = await k.homeowner('Rival Person', 'homeowner');
  rivalFirm = await start(people.rival, 'Rival Interiors');
  people.stranger = await k.homeowner('Stranger Person', 'homeowner');

  let x = await handle(
    newProject(randomUUID()),
    'Bedroom 12 by 14 feet, wardrobe with hinged doors, budget 3 lakh. Door on the bottom wall, window on the top wall, queen size bed.',
  );
  if (!x.project.concepts.length) x = await handle(x.project, 'go ahead');
  one = (await choose(x.project, 'design-1')).project;
  two = (await accept((await handle(one, 'make the wardrobe doors sliding')).project)).project;
  expect([one.versions.length, two.versions.length]).toEqual([1, 2]);
}, 120_000);
afterAll(() => h?.close());
beforeEach(() => h.valkey.flushdb());

describe('the cost sheet of a firm', () => {
  it('opens at the total of the design, with every rate marked as an example', async () => {
    const p = await fresh(one);
    const s = await read(p.id);
    expect(s).toMatchObject({
      version: 1,
      newest: true,
      total_paise: one.versions[0]!.estimate.total_paise,
      budget_paise: 30_000_000,
    });
    expect(s.example_paise).toBe(s.subtotal_paise);
    expect(await read(p.id, 1)).toEqual(s);
    await send(people.owner, 'get', `${at(p.id)}/cost?version=2`).expect(404);
    await send(people.owner, 'get', `${at(p.id)}/cost?version=x`).expect(400);
  });

  it('keeps a rate for one project there, and a rate for the firm everywhere', async () => {
    const [p, q] = [await fresh(one), await fresh(one)];
    const l = handles(await read(p.id));
    const mine = CostSheetRead.parse(
      (await put(p.id, l, 'project', 17_350).expect(200)).body,
    ).sheet;
    expect(handles(mine)).toMatchObject({ from: 'project', rate_paise: 17_350, set_by: 'Owner Person', amount_paise: l.quantity! * 17_350 }); // prettier-ignore
    expect(await read(p.id)).toEqual(mine);
    expect(handles(await read(q.id))).toEqual(l);

    const all = await put(p.id, handles(mine), 'firm', 21_000, {}, people.estimator).expect(200);
    expect(handles(CostSheetRead.parse(all.body).sheet)).toMatchObject({
      from: 'firm',
      rate_paise: 21_000,
    });
    expect(handles(await read(q.id))).toMatchObject({ from: 'firm', set_by: 'estimator Person' });
    // Taken away again: back to the example, marked as one.
    await put(q.id, handles(await read(q.id)), 'firm', null).expect(200);
    expect(handles(await read(p.id))).toEqual(l);
  });

  it('never lets a rate, or a change to it, reach an earlier version', async () => {
    const p = await fresh(one);
    await put(p.id, handles(await read(p.id)), 'project', 17_350).expect(200);
    const kept = await read(p.id, 1);
    await save({ ...two, id: p.id }, 1);
    const later = await read(p.id);
    expect(later).toMatchObject({ version: 2, newest: true });
    expect(handles(later).rate_paise).toBe(17_350);
    await put(p.id, handles(later), 'firm', 40_000, { version: 2 }).expect(200);
    expect(handles(await read(p.id)).rate_paise).toBe(40_000);
    expect(await read(p.id, 1)).toEqual({ ...kept, newest: false, versions: 2 });
    const late = await put(p.id, handles(kept), 'project', 1_000).expect(409);
    expect(reason(late.body)).toBe('not_the_newest_version');
    await put(p.id, handles(await read(p.id)), 'firm', null, { version: 2 }).expect(200);
  });

  it('opens the version the project stands on, also after going back', async () => {
    const p = await fresh({ ...two, current: 1 });
    expect(await read(p.id)).toMatchObject({ version: 1, newest: false });
  });

  it('does not overwrite a rate somebody else has just changed, or take one for nothing', async () => {
    const p = await fresh(one);
    const s = await read(p.id);
    const l = handles(s);
    // The same person and rate twice, so that the recorded prices do not hang on who wins.
    const both = await Promise.all([1, 2].map(() => put(p.id, l, 'project', 11_100)));
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(handles(await read(p.id)).rate_paise).toBe(11_100);
    await put(p.id, { ...l, rate_key: 'gold taps|nos' }, 'project', 100).expect(400);
    // The small parts of a piece take one amount, for this project and no other.
    const open = s.lines.find((x) => x.from === 'unknown')!;
    expect(open.unit).toBe(COST_LOT);
    await put(p.id, open, 'firm', 100).expect(400);
    await put(p.id, open, 'project', 250_000).expect(200);
    const filled = await read(p.id);
    expect(filled.lines.find((x) => x.rate_key === open.rate_key)).toMatchObject({
      from: 'project',
      quantity: 1,
      amount_paise: 250_000,
    });
    expect(filled.left_out.length).toBeLessThan(s.left_out.length);
    for (const bad of [0, -5, 10.5, 1e12])
      expect((await put(p.id, l, 'project', bad)).status, String(bad)).toBeGreaterThanOrEqual(400);
  });

  it('shows prices to staff who may see them, and changes to staff who may write them', async () => {
    const p = await fresh(one);
    const l = handles(await read(p.id));
    const sees = async (who: Person) => (await send(who, 'get', `${at(p.id)}/cost`)).status;
    const sets = async (who: Person) => (await put(p.id, l, 'project', 5_000, {}, who)).status;
    expect([await sees(people.estimator), await sets(people.estimator)]).toEqual([200, 200]);
    for (const who of [people.designer, people.viewer]) expect(await sets(who)).toBe(403);
    for (const who of [people.rival, people.stranger]) {
      expect(await sees(who)).toBe(404);
      expect(await sets(who)).toBe(404);
    }
  });

  it('never carries a rate of one firm into another, or into the example price', async () => {
    const [mine, theirs] = [await fresh(one), await fresh(one, people.rival, rivalFirm)];
    const before = await read(theirs.id, undefined, people.rival, rivalFirm);
    const l = handles(await read(mine.id));
    await put(mine.id, l, 'firm', 98_765).expect(200);
    expect(await read(theirs.id, undefined, people.rival, rivalFirm)).toEqual(before);
    expect(before.total_paise).toBe(one.versions[0]!.estimate.total_paise);
    await put(theirs.id, l, 'firm', 45_678, {}, people.rival, rivalFirm).expect(200);
    expect(handles(await read(mine.id)).rate_paise).toBe(98_765);
    await put(mine.id, handles(await read(mine.id)), 'firm', null).expect(200);
  });

  it('tries another board without keeping it, and makes it as a new version', async () => {
    const p = await fresh(one);
    const opened = CostSheetRead.parse(
      (await send(people.owner, 'get', `${at(p.id)}/cost`).expect(200)).body,
    );
    expect(opened.swaps.filter((x) => x.now).map((x) => x.kind)).toEqual(['board', 'finish']);
    const body = { version: 1, swap: { kind: 'board', id: 'mr_ply' } };
    const tried = CostTry.parse(
      (await send(people.owner, 'post', `${at(p.id)}/cost/try`, body).expect(200)).body,
    );
    expect(tried.difference_paise).toBeLessThan(0);
    expect(tried.total_paise! - opened.sheet.total_paise).toBe(tried.difference_paise);
    expect(tried.lines.every((l) => l.piece === 'Wardrobe')).toBe(true);
    expect(await read(p.id)).toEqual(opened.sheet);

    const make = (total_paise: number | null, by = people.owner) =>
      send(by, 'post', `${at(p.id)}/cost/swap`, { ...body, total_paise });
    await make(tried.total_paise, people.viewer).expect(403);
    expect(reason((await make(1).expect(409)).body)).toBe('total_changed');
    const made = CostSheetRead.parse((await make(tried.total_paise).expect(200)).body);
    expect(made.sheet).toMatchObject({
      version: 2,
      versions: 2,
      newest: true,
      total_paise: tried.total_paise,
    });
    expect(made.swaps.find((x) => x.now && x.kind === 'board')?.id).toBe('mr_ply');
    expect(await read(p.id, 1)).toEqual({ ...opened.sheet, newest: false, versions: 2 });
    await make(tried.total_paise).expect(409);
    // A board nobody gave a rate for is never compared.
    const none = CostTry.parse(
      (await send(people.owner, 'post', `${at(p.id)}/cost/try`, { version: 2, swap: { kind: 'board', id: 'hdhmr' } }).expect(200)).body, // prettier-ignore
    );
    expect(none).toMatchObject({ total_paise: null, difference_paise: null });
    await send(people.owner, 'post', `${at(p.id)}/cost/try`, { version: 2, swap: { kind: 'board', id: 'mr_ply' } }).expect(400); // prettier-ignore
  });

  it('prices a change before it is accepted exactly as it costs afterwards', async () => {
    const p = await fresh(one);
    const change = `${at(p.id)}/cost/change`;
    expect(reason((await send(people.owner, 'get', change).expect(409)).body)).toBe(
      'no_change_waiting',
    );
    const asked = (await handle(p, 'make the wardrobe 300 mm wider')).project;
    await save(asked, 1);
    await put(p.id, handles(await read(p.id)), 'project', 17_350).expect(200);
    const price = CostChange.parse((await send(people.owner, 'get', change).expect(200)).body);
    const before = await read(p.id);
    await send(people.rival, 'get', change).expect(404);
    await save((await accept(asked)).project, 2);
    const after = await read(p.id);
    expect(after.version).toBe(2);
    expect(price).toMatchObject({ change: asked.proposal!.id });
    expect(price.ways[0]).toMatchObject({
      way: null,
      total_paise: after.total_paise,
      difference_paise: after.total_paise - before.total_paise,
    });
  });

  it('is not there while its switch is off', async () => {
    const p = await fresh(one);
    await setFlag('lab_cost_sheet', false);
    try {
      await send(people.owner, 'get', `${at(p.id)}/cost`).expect(404);
      await put(p.id, { rate_key: 'a|nos', rate_paise: null } as CostSheetLine, 'firm', 5).expect(
        404,
      );
    } finally {
      await setFlag('lab_cost_sheet', true);
    }
  });

  it('never changes a rate that was set', async () => {
    await expect(h.db.sql`UPDATE intelligence_item_rates SET rate_paise = 1`).rejects.toThrow(
      /frozen/,
    );
  });
});

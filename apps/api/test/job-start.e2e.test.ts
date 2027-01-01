import { createHash, randomUUID } from 'node:crypto';
import {
  agreedPreview,
  CLIENT_FEATURE,
  EstimateList,
  FEE_OPTION_REQUIRED,
  HEADER,
  JobQuoteCompare,
  missingStages,
  Project,
  ProjectActivityPage,
  ProjectEventCardPayload,
  ProQuoteList,
  QuoteDocument,
  QuoteDraft,
  quoteUnstagedLine,
  StartChecklist,
} from '@tatva/contracts';
import { canonicalJson, estimateSnapshot, MILESTONE_CONFIRM_WORDING_VERSION } from '@tatva/core';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { conversationKit } from './conversations';
import { createHarness, type Harness } from './harness';
import { bearer } from './member';

/**
 * INT-05 and INT-06 on the real AppModule: the chosen fee option decides the stage amounts, accepting
 * again changes nothing, the start checklist reads records and stays the homeowner's own, a decline
 * may say why, and the professional's list. Every name is a test fixture.
 */
let h: Harness;
let k: ReturnType<typeof conversationKit>;
let pro: Awaited<ReturnType<ReturnType<typeof conversationKit>['verifiedPro']>>;
let rival: typeof pro;
type Member = { token: string; userId: string };
let owner: Member;
let homeId: string;
let third: typeof pro;
let fourth: typeof pro;
let fifth: typeof pro;
let sixth: typeof pro;
let seventh: typeof pro;

const API = '/api/v1';
const as = (token: string, features = '') => {
  const start = (r: request.Test) =>
    (features ? r.set(HEADER.clientFeatures, features) : r)
      .set(HEADER.messageKinds, 'project_event')
      .set(bearer(token));
  const s = () => request(h.app.getHttpServer());
  return {
    get: (p: string) => start(s().get(`${API}${p}`)),
    put: (p: string, b: object) => start(s().put(`${API}${p}`)).send(b),
    post: (p: string, b: object = {}) => start(s().post(`${API}${p}`)).send(b),
  };
};
const setFlag = (key: string, enabled: boolean) =>
  h.db.sql`UPDATE settings SET value = ${JSON.stringify({ enabled })}::jsonb
            WHERE key = ${`features.${key}`}`;
const later = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

const quote = (rate_paise: number, stages: number[]) => ({
  lines: [
    {
      room: 'Kitchen',
      kind: 'item',
      label: 'Cabinets',
      unit: 'nos',
      rate_paise,
      spec: null,
      source: null,
      description: null,
      pricing_method: 'unit',
      quantity: 1,
      length: null,
      width: null,
      discount: null,
      tax_treatment: 'taxable',
      tax_rate_percent: 0,
    },
  ],
  payment_terms: '',
  gst_mode: 'exclusive',
  place_of_supply_state_code: '06',
  document_discount: null,
  round_to_rupee: false,
  valid_until: null,
  milestones: stages.map((percent, i) => ({
    title: `Stage ${i + 1}`,
    planned_date: later(10 * (i + 1)),
    amount: { basis: 'percent', percent },
  })),
});
const options = (...amounts: number[]) => ({
  options: amounts.map((amount_paise, i) => ({
    title: `Option ${String.fromCharCode(65 + i)}`,
    basis: { method: 'fixed', amount_paise },
    tax: { treatment: 'taxable', rate_percent: 0 },
    scope: '',
    deliverables: '',
    exclusions: '',
  })),
});

const profileOf = (business_name: string) => ({
  business_name,
  address: 'Fixture street',
  state_code: null,
  gstin: '06ABCDE1234F1Z5',
  phone: null,
  email: null,
  logo_file_id: null,
  number_prefix: 'QT',
  default_terms: '',
  payment_instructions: '',
});

/** A job of `who` with the homeowner (`owner` unless said), on their home project. */
async function job(
  who: typeof pro,
  body: object,
  fees: object | null,
  home: string | null = homeId,
  asker = owner,
) {
  const chat = (await k.enquire(asker.token, who.proId)).conversation.id;
  await as(who.token)
    .post(`/conversations/${chat}/messages`, { body: 'Hello.', client_msg_id: randomUUID() })
    .expect(201);
  const made = await as(who.token)
    .post(`/conversations/${chat}/projects`, { title: 'Kitchen' })
    .expect(201);
  const id = (made.body as { id: string }).id;
  await h.db.sql`UPDATE users SET active_role = 'homeowner' WHERE id = ${asker.userId}`;
  await h.db.sql`UPDATE projects SET home_project_id = ${home} WHERE id = ${id}`;
  await as(who.token).put(`/projects/${id}/estimates/draft/priced`, body).expect(200);
  if (fees)
    await as(who.token).put(`/projects/${id}/estimates/draft/fee-options`, fees).expect(200);
  return id;
}
const send = (who: typeof pro, id: string) =>
  as(who.token).post(`/projects/${id}/estimates/draft/send`);
const document = async (id: string, version = 1) =>
  QuoteDocument.parse(
    (await as(owner.token).get(`/projects/${id}/estimates/${version}/document`).expect(200)).body,
  );
const stagesOf = async (id: string) =>
  (
    await h.db.sql<{ paise: string }[]>`
      SELECT agreed_amount_paise AS paise FROM project_milestones
       WHERE project_id = ${id} AND status <> 'withdrawn' ORDER BY seq`
  ).map((m) => Number(m.paise));

/** What the acceptance left: its approval, its history row and its card as `features` reads it. */
async function recorded(id: string, features = '') {
  const [r] = await h.db.sql<
    { chat: string; agreed: object; payload: object; card: object; body: string; hash: string }[]
  >`
    SELECT p.conversation_id AS chat, a.pins->'agreed' AS agreed, a.content_hash AS hash, e.payload,
           m.card, m.body
      FROM projects p
      JOIN approvals a ON a.subject_id = p.id AND a.decision = 'approved'
      JOIN project_events e ON e.project_id = p.id AND e.kind = 'estimate_accepted'
      JOIN messages m ON m.id = e.message_id
     WHERE p.id = ${id}`;
  const page = await as(owner.token, features)
    .get(`/conversations/${r!.chat}/messages`)
    .expect(200);
  const card = (page.body as { data: { project_event?: { kind: string } }[] }).data
    .map((m) => m.project_event)
    .find((c) => c?.kind === 'estimate_accepted');
  return { ...r!, read: ProjectEventCardPayload.parse(card) };
}

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 9 });
  k = conversationKit(h, '9885');
  for (const f of ['project_record', 'quotation_studio', 'mvx_job_start']) await setFlag(f, true);
  await h.db.sql`UPDATE settings SET value = value || '{"project_create_per_day":1000}'::jsonb
                  WHERE key = 'limits.rate'`;
  pro = await k.verifiedPro('Meera Shah');
  rival = await k.verifiedPro('Rival Pro');
  // One open job per professional and client, so each scenario has its own professional.
  third = await k.verifiedPro('Third Pro');
  fourth = await k.verifiedPro('Fourth Pro');
  fifth = await k.verifiedPro('Fifth Pro');
  sixth = await k.verifiedPro('Sixth Pro');
  seventh = await k.verifiedPro('Seventh Pro');
  owner = await k.homeowner('Asha Rao', 'homeowner');
  const [home] = await h.db.sql<{ id: string }[]>`
    INSERT INTO home_projects (owner_user_id, name) VALUES (${owner.userId}, 'Flat') RETURNING id`;
  homeId = home!.id;
  for (const [who, name] of [
    [pro, 'Shah Interiors'],
    [rival, 'Rival Studio'],
    [third, 'Third Studio'],
    [fourth, 'Fourth Studio'],
    [fifth, 'Fifth Studio'],
    [sixth, 'Sixth Studio'],
    [seventh, 'Seventh Studio'],
  ] as const)
    await as(who.token).put('/pro/quote-profile', profileOf(name)).expect(200);
});
afterAll(async () => {
  await h?.close();
});

describe('accepting a quote starts the job once (INT-06)', () => {
  it('takes the stage amounts from the chosen option, to the paisa', async () => {
    const id = await job(pro, quote(500_000, [33.33, 33.33, 33.34]), options(100_001, 77_777));
    await send(pro, id).expect(200);
    const doc = await document(id);
    const [a, b] = doc.fee_options;
    for (const o of [a!, b!])
      expect(o.stages!.reduce((t, s) => t + s.paise, 0)).toBe(500_000 + o.total.paise);
    expect(doc.professional_verified).toBe(true);
    expect(doc.milestones[0]!.planned_date).toBe(later(10));

    // The total leaves the two options out. Only a client that names `quote_fees` is told, in the
    // professional's list, the job's list and the card; the older strict shapes stay as they were.
    const sentReads = async (features = '') => {
      const [chat] = await h.db.sql<{ id: string }[]>`
        SELECT conversation_id AS id FROM projects WHERE id = ${id}`;
      const mine = await as(pro.token, features).get('/pro/quotes').expect(200);
      const list = await as(owner.token, features).get(`/projects/${id}/estimates`).expect(200);
      const page = await as(owner.token, features)
        .get(`/conversations/${chat!.id}/messages`)
        .expect(200);
      const card = (page.body as { data: { project_event?: { kind: string } }[] }).data
        .map((m) => m.project_event)
        .find((c) => c?.kind === 'project_proposed');
      return [
        ProQuoteList.parse(mine.body).items.find((q) => q.job_id === id)!,
        EstimateList.parse(list.body).data[0]!,
        ProjectEventCardPayload.parse(card),
      ];
    };
    for (const read of await sentReads()) expect(read).not.toHaveProperty('fee_options');
    for (const read of await sentReads(CLIENT_FEATURE.quoteFees))
      expect(read).toHaveProperty('fee_options', 2);

    const answer = { version: 1, total_paise: 500_000, fee_option_id: b!.fee_option_id };
    // Without an option the server says which rule it broke, and nothing is agreed.
    const { fee_option_id: _left, ...bare } = answer;
    const refused = await as(owner.token)
      .post(`/projects/${id}/estimates/1/accept`, bare)
      .expect(400);
    expect(refused.body.error).toMatchObject({
      code: 'VALIDATION_FAILED',
      details: { issues: [{ path: '$.fee_option_id', rule: FEE_OPTION_REQUIRED }] },
    });
    expect(await stagesOf(id)).toEqual([]);
    expect((await document(id)).status).toBe('sent');

    const preview = agreedPreview(doc, b!.fee_option_id)!;
    const res = await as(owner.token, CLIENT_FEATURE.jobStarted)
      .post(`/projects/${id}/estimates/1/accept`, answer)
      .expect(200);
    expect(Project.parse(res.body).job_started).toEqual({
      milestones: 3,
      chosen_option: b!.fee_option_id,
    });
    expect(await stagesOf(id)).toEqual(preview.stages.map((s) => s.amount.paise));
    expect(preview.amount.paise).toBe(577_777);
    expect((await stagesOf(id)).reduce((t, p) => t + p, 0)).toBe(577_777);

    // A client that does not name the feature reads the older shape.
    const old = await as(owner.token)
      .post(`/projects/${id}/estimates/1/accept`, answer)
      .expect(200);
    expect(old.body).not.toHaveProperty('job_started');
    // A different option after accepting is a new answer, not a repeat.
    const other = await as(owner.token)
      .post(`/projects/${id}/estimates/1/accept`, { ...answer, fee_option_id: a!.fee_option_id })
      .expect(409);
    expect(JSON.stringify(other.body)).toContain('already_accepted');
    expect(await stagesOf(id)).toEqual(b!.stages!.map((s) => s.paise));
    expect((await document(id)).chosen_fee_option_id).toBe(b!.fee_option_id);
    // The professional's list shows what was agreed, and no option is left to choose.
    const [accepted] = await sentReads(CLIENT_FEATURE.quoteFees);
    expect(accepted).toMatchObject({
      status: 'accepted',
      total: { paise: 500_000 + b!.total.paise },
    });
    expect(accepted).not.toHaveProperty('fee_options');

    // The records hold the amount agreed and name the option; the quote's total is labelled as such.
    const agreed = {
      total_paise: 577_777,
      quote_total_paise: 500_000,
      fee_option_id: b!.fee_option_id,
      fee_option_title: 'Option B',
    };
    const kept = await recorded(id);
    expect(kept.agreed).toEqual(agreed);
    expect(kept.payload).toEqual({ version: 1, ...agreed });
    expect(kept.hash).toBe(
      createHash('sha256')
        .update(
          canonicalJson(
            estimateSnapshot({
              job_id: id,
              version: 1,
              total_paise: 577_777,
              design_project_id: null,
              design_version: null,
              board_id: null,
              fee_option: { id: b!.fee_option_id, quote_total_paise: 500_000 },
            }),
          ),
        )
        .digest('hex'),
    );
    expect(kept.body).toContain('Option B');
    // The stored card has no new key, and only a client that reads the option's name is sent it.
    expect(kept.card).not.toHaveProperty('fee_option_title');
    expect(kept.read.total_paise).toBe(577_777);
    expect(kept.read).not.toHaveProperty('fee_option_title');
    expect((await recorded(id, CLIENT_FEATURE.cardOption)).read).toEqual({
      ...kept.read,
      fee_option_title: 'Option B',
    });
    expect(Project.parse(old.body).accepted_total_paise).toBe(577_777);
  });

  it('20 answers at once start one job with one set of stages', async () => {
    const id = await job(third, quote(200_000, [50, 50]), options(90_000));
    await send(third, id).expect(200);
    const fee = (await document(id)).fee_options[0]!.fee_option_id;
    const answers = await Promise.all(
      Array.from({ length: 20 }, () =>
        as(owner.token).post(`/projects/${id}/estimates/1/accept`, {
          version: 1,
          total_paise: 200_000,
          fee_option_id: fee,
        }),
      ),
    );
    expect(answers.map((r) => r.status)).toEqual(Array.from({ length: 20 }, () => 200));
    const [n] = await h.db.sql<Record<string, number>[]>`
      SELECT (SELECT count(*) FROM project_milestones WHERE project_id = ${id})::int AS stages,
             (SELECT count(*) FROM project_estimate_fee_choices
               WHERE project_id = ${id} AND kind = 'accepted')::int AS choices,
             (SELECT count(*) FROM approvals WHERE subject_id = ${id})::int AS approvals,
             (SELECT count(*) FROM project_events
               WHERE project_id = ${id} AND kind = 'estimate_accepted')::int AS events`;
    expect(n).toEqual({ stages: 2, choices: 1, approvals: 1, events: 1 });
  });

  it('sends stages larger than a fee, since the work is agreed with it', async () => {
    const body = quote(500_000, [50]);
    const fixed = { ...body.milestones[0]!, amount: { basis: 'fixed', amount_paise: 400_000 } };
    const id = await job(fourth, { ...body, milestones: [fixed] }, options(100_000, 90_000));
    await send(fourth, id).expect(200);
    expect((await document(id)).fee_options.map((o) => o.agreed!.paise)).toEqual([
      600_000, 590_000,
    ]);
  });
});

describe('fixed stages against the amount agreed', () => {
  it('refuses an old quote whose stages an option cannot carry, and says what is in no stage', async () => {
    const body = quote(500_000, [50]);
    const fixed = { ...body.milestones[0]!, amount: { basis: 'fixed', amount_paise: 80_000 } };
    const id = await job(fifth, { ...body, milestones: [fixed] }, options(100_000, 90_000));
    await send(fifth, id).expect(200);
    // As a quote sent before the check at sending: its one stage is more than Option B.
    await h.db.sql`ALTER TABLE project_estimate_milestones DISABLE TRIGGER USER`;
    await h.db.sql`UPDATE project_estimate_milestones SET agreed_amount_paise = 595_000
                    WHERE project_id = ${id}`;
    await h.db.sql`ALTER TABLE project_estimate_milestones ENABLE TRIGGER USER`;
    const doc = await document(id);
    const [a, b] = doc.fee_options;
    expect(agreedPreview(doc, b!.fee_option_id)!.over).toBe(true);
    const accept = (fee_option_id: string) =>
      as(owner.token).post(`/projects/${id}/estimates/1/accept`, {
        version: 1,
        total_paise: 500_000,
        fee_option_id,
      });
    const refused = await accept(b!.fee_option_id).expect(409);
    expect(refused.body.error).toMatchObject({
      code: 'PROJECT_STATE',
      details: { reason: 'stages_over_option', options: ['Option B'] },
    });
    expect(await stagesOf(id)).toEqual([]);
    expect(await document(id)).toMatchObject({ status: 'sent', chosen_fee_option_id: null });

    // Option A carries it, with the rest said and recorded, and the stage left as typed.
    const words = quoteUnstagedLine(doc, a!.fee_option_id);
    expect(words).toContain('50.00 is not in any stage yet.');
    const job1 = Project.parse((await accept(a!.fee_option_id).expect(200)).body);
    expect(job1.accepted_total_paise).toBe(600_000);
    // The jobs list says the same amount as the job page, the option included.
    const list = await as(owner.token).get('/projects').expect(200);
    expect(
      (list.body.data as { id: string; current_total_paise: number }[]).find((j) => j.id === id)
        ?.current_total_paise,
    ).toBe(600_000);
    expect(await stagesOf(id)).toEqual([595_000]);
    const kept = await recorded(id);
    expect(kept.agreed).toMatchObject({ total_paise: 600_000, unstaged_paise: 5_000, note: words });
    expect(kept.payload).toMatchObject({ unstaged_paise: 5_000, note: words });
    const started = await as(owner.token).get(`/projects/${id}/start-checklist`).expect(200);
    expect(StartChecklist.parse(started.body).unstaged!.paise).toBe(5_000);
  });
});

describe('a confirmed stage stays in every later version (INT-06 AC-2)', () => {
  const NEW = { title: 'New stage', planned_date: later(30) };
  // A homeowner of their own, so these enquiries do not use up the daily limit of the others.
  let asker: typeof owner;
  beforeAll(async () => {
    asker = await k.homeowner('Kiran Shah', 'homeowner');
  });
  const opened = async (who: typeof pro, id: string) =>
    QuoteDraft.parse(
      (
        await as(who.token, CLIENT_FEATURE.confirmedStages)
          .get(`/projects/${id}/estimates/draft/priced`)
          .expect(200)
      ).body,
    );
  const save = (who: typeof pro, id: string, milestones: object[]) =>
    as(who.token).put(`/projects/${id}/estimates/draft/priced`, {
      ...quote(500_000, []),
      milestones,
    });
  const resend = (who: typeof pro, id: string) =>
    as(who.token).post(`/projects/${id}/estimates/draft/send`, { change_reason: 'New plan' });
  const accept = (id: string, version: number) =>
    as(asker.token).post(`/projects/${id}/estimates/${version}/accept`, {
      version,
      total_paise: 500_000,
    });
  /** An accepted job of 5,000 rupees whose first of two stages is confirmed by both people. */
  const started = async (who: typeof pro) => {
    const id = await job(who, quote(500_000, [40, 60]), null, null, asker);
    await send(who, id).expect(200);
    await accept(id, 1).expect(200);
    const [m] = await h.db.sql<{ id: string; milestone_key: string }[]>`
      SELECT id, milestone_key FROM project_milestones WHERE project_id = ${id} ORDER BY seq LIMIT 1`;
    const step = `/projects/${id}/milestones/${m!.id}`;
    await as(who.token).post(`${step}/start`).expect(200);
    await as(who.token).post(`${step}/submit`).expect(200);
    await as(asker.token)
      .post(`${step}/confirm`, { wording_version: MILESTONE_CONFIRM_WORDING_VERSION })
      .expect(200);
    return { id, key: m!.milestone_key };
  };

  it('refuses a version that leaves it out, by name, and sums to the total when it is there', async () => {
    const { id, key } = await started(sixth);
    const first = await opened(sixth, id);
    expect(first.confirmed_stages).toEqual([key]);
    // An installed app parses the draft strictly, so it is never sent the new field.
    const plain = await as(sixth.token).get(`/projects/${id}/estimates/draft/priced`).expect(200);
    expect(plain.body).not.toHaveProperty('confirmed_stages');

    for (const stages of [[{ ...NEW, amount: { basis: 'percent', percent: 100 } }], []]) {
      await save(sixth, id, stages).expect(200);
      const refused = await resend(sixth, id).expect(400);
      expect(missingStages(refused.body.error.details)).toEqual(['Stage 1']);
    }
    // Opened again, the draft holds it, at the amount both people agreed.
    // With no document, so the builder stores it before it sends.
    const reopened = await opened(sixth, id);
    expect(reopened.document).toBeNull();
    const again = reopened.body.milestones;
    expect(again).toMatchObject([
      { milestone_key: key, amount: { basis: 'fixed', amount_paise: 200_000 } },
    ]);
    // Its amount cannot be changed from the builder either.
    const changed = { ...again[0]!, amount: { basis: 'fixed', amount_paise: 1 } };
    const rest = { ...NEW, amount: { basis: 'fixed', amount_paise: 300_000 } };
    await save(sixth, id, [changed, rest]).expect(200);
    expect((await opened(sixth, id)).document).not.toBeNull();
    await resend(sixth, id).expect(200);
    await accept(id, 2).expect(200);
    expect(await stagesOf(id)).toEqual([200_000, 300_000]);
  });

  it('cannot accept a version already sent without it, and the next one starts with it', async () => {
    const { id, key } = await started(seventh);
    await save(seventh, id, [
      { ...(await opened(seventh, id)).body.milestones[0]! },
      { ...NEW, amount: { basis: 'fixed', amount_paise: 300_000 } },
    ]).expect(200);
    await resend(seventh, id).expect(200);
    // As a version sent before the check: without the confirmed stage, its own stages fill the total.
    await h.db.sql`ALTER TABLE project_estimate_milestones DISABLE TRIGGER USER`;
    await h.db.sql`DELETE FROM project_estimate_milestones
                    WHERE project_id = ${id} AND version = 2 AND milestone_key = ${key}`;
    await h.db.sql`UPDATE project_estimate_milestones SET agreed_amount_paise = 500_000
                    WHERE project_id = ${id} AND version = 2`;
    await h.db.sql`ALTER TABLE project_estimate_milestones ENABLE TRIGGER USER`;
    const refused = await accept(id, 2).expect(409);
    expect(refused.body.error.details).toEqual({ reason: 'stages_over_option', options: [] });
    expect(await stagesOf(id)).toEqual([200_000, 300_000]);

    const next = (await opened(seventh, id)).body.milestones;
    expect(next.map((m) => m.milestone_key === key)).toEqual([true, false]);
    // A draft copied from that version, before the builder saves its stages, has it too.
    await as(seventh.token)
      .put(`/projects/${id}/estimates/draft/fee-options`, { options: [] })
      .expect(200);
    const kept = await h.db.sql<{ seq: number; milestone_key: string }[]>`
      SELECT seq, milestone_key FROM project_estimate_milestones
       WHERE project_id = ${id} AND version = 3 ORDER BY seq`;
    expect(kept.map((m) => m.milestone_key === key)).toEqual([true, false]);
  });
});

describe('the start checklist (INT-06 FR-3)', () => {
  let id: string;
  const read = async () =>
    StartChecklist.parse(
      (await as(owner.token).get(`/projects/${id}/start-checklist`).expect(200)).body,
    );
  const ticks = async () => (await read()).items.map((i) => i.done);

  beforeAll(async () => {
    id = await job(rival, quote(300_000, [40, 60]), options(120_000));
    await send(rival, id).expect(200);
  });

  it('waits for the acceptance, then ticks from records', async () => {
    await as(owner.token).get(`/projects/${id}/start-checklist`).expect(409);
    await as(owner.token)
      .post(`/projects/${id}/estimates/1/accept`, {
        version: 1,
        total_paise: 300_000,
        fee_option_id: (await document(id)).fee_options[0]!.fee_option_id,
      })
      .expect(200);
    // Fault 22: an agreed quote is compared at what was agreed, and says so to clients that read it.
    const compare = `/home-projects/${homeId}/quotes/compare?job_ids=${id}`;
    const marked = JobQuoteCompare.parse(
      (await as(owner.token, CLIENT_FEATURE.compareAccepted).get(compare).expect(200)).body,
    );
    expect(marked.jobs[0]).toMatchObject({
      total: { paise: 420_000 },
      fee_options: [],
      accepted: { option: 'Option A' },
    });
    expect(marked.rooms[0]!.room).toBe('Kitchen');
    const older = JobQuoteCompare.parse((await as(owner.token).get(compare).expect(200)).body);
    expect(older.jobs[0]).not.toHaveProperty('accepted');

    const first = await read();
    expect(first).toMatchObject({
      home_project_id: homeId,
      total: { paise: 420_000 },
      option: { title: 'Option A', total: { paise: 120_000 } },
      show: true,
    });
    expect(first.items.map((i) => i.done)).toEqual([false, false, false, false]);

    await h.db.sql`UPDATE project_milestones SET status = 'in_progress', started_at = now()
                    WHERE project_id = ${id} AND seq = 1`;
    // Any other step is not the visit note.
    const step = (title: string) =>
      h.db.sql`INSERT INTO home_project_steps (project_id, position, title, created_by)
               VALUES (${homeId}, (SELECT count(*) FROM home_project_steps WHERE project_id = ${homeId}),
                       ${title}, ${owner.userId})`;
    await step('Buy tiles');
    expect(await ticks()).toEqual([true, false, false, false]);
    await step('Site visit: Tower B, call on arrival');
    const family = await k.homeowner('Rohan Rao', 'homeowner');
    await h.db.sql`INSERT INTO project_members (project_id, user_id, role, status, invited_by)
                   VALUES (${homeId}, ${family.userId}, 'viewer', 'active', ${owner.userId})`;
    await h.db
      .sql`INSERT INTO devices (user_id, installation_id, platform, push_token, os_permission,
                                        app_version)
                   VALUES (${owner.userId}, 'fixture-phone-1', 'android', 'ExpoPushToken[fixture]',
                           'granted', '1.0.0')`;
    expect(await ticks()).toEqual([true, true, true, true]);
  });

  it('is put away for 7 days, and only the homeowner reads it', async () => {
    const put = StartChecklist.parse(
      (await as(owner.token).post(`/projects/${id}/start-checklist/dismiss`).expect(200)).body,
    );
    expect(put.show).toBe(false);
    await h.db.sql`UPDATE projects SET start_checklist_dismissed_at = now() - interval '8 days'
                    WHERE id = ${id}`;
    // Everything is done, so it does not come back; with one item open it does.
    expect((await read()).show).toBe(false);
    await h.db.sql`DELETE FROM devices WHERE user_id = ${owner.userId}`;
    expect((await read()).show).toBe(true);
    for (const who of [rival, pro]) {
      const res = await as(who.token).get(`/projects/${id}/start-checklist`);
      expect([403, 404]).toContain(res.status);
    }
    const stranger = await k.homeowner('Neha Jain', 'homeowner');
    await h.db.sql`UPDATE users SET active_role = 'homeowner' WHERE id = ${stranger.userId}`;
    await as(stranger.token).get(`/projects/${id}/start-checklist`).expect(404);
  });

  it('puts a job with no project on one of the homeowner own, once (fault 28)', async () => {
    const sixth = await k.verifiedPro('Sixth Pro');
    await as(sixth.token).put('/pro/quote-profile', profileOf('Sixth Studio')).expect(200);
    const loose = await job(sixth, quote(200_000, [100]), null, null);
    const link = (home: string, token = owner.token) =>
      as(token).post(`/projects/${loose}/start-checklist/project`, { home_project_id: home });
    const seen = async () => ({
      milestones: await h.db.sql<{ id: string; due_date: string }[]>`
        SELECT id, due_date::text AS due_date FROM project_milestones WHERE project_id = ${loose}`,
    });
    const dates = (body: object) =>
      as(owner.token).post(`/projects/${loose}/start-checklist/dates`, body);
    const refused = await link(homeId).expect(409);
    expect(refused.body.error.details.reason).toBe('not_accepted');
    await dates({ milestones: [{ id: randomUUID(), due_date: later(1) }] }).expect(409);
    await dates({}).expect(400);
    await send(sixth, loose).expect(200);
    await as(owner.token)
      .post(`/projects/${loose}/estimates/1/accept`, { version: 1, total_paise: 200_000 })
      .expect(200);
    const on = async () =>
      (
        await h.db.sql<{ at: string | null }[]>`
          SELECT home_project_id AS at FROM projects WHERE id = ${loose}`
      )[0]!.at;
    expect(await on()).toBeNull();

    // Never another person's project, and never by the professional.
    const other = await k.homeowner('Ravi Iyer', 'homeowner');
    const [theirs] = await h.db.sql<{ id: string }[]>`
      INSERT INTO home_projects (owner_user_id, name) VALUES (${other.userId}, 'Villa') RETURNING id`;
    await link(theirs!.id).expect(404);
    expect([403, 404]).toContain((await link(homeId, sixth.token)).status);
    await link(theirs!.id, other.token).expect(404);
    await link('not-an-id').expect(400);
    expect(await on()).toBeNull();

    const linked = StartChecklist.parse((await link(homeId).expect(200)).body);
    expect(linked.home_project_id).toBe(homeId);
    await link(homeId).expect(200);
    const [second] = await h.db.sql<{ id: string }[]>`
      INSERT INTO home_projects (owner_user_id, name) VALUES (${owner.userId}, 'Shop') RETURNING id`;
    const moved = await link(second!.id).expect(409);
    expect(moved.body.error.details.reason).toBe('already_linked');
    expect(await on()).toBe(homeId);
    const audits = await h.db.sql<{ after: { linked_by: string } }[]>`
      SELECT after FROM audit_log
       WHERE entity_id = ${loose} AND action = 'project.home_project_link'`;
    expect(audits.map((a) => a.after.linked_by)).toEqual(['homeowner']);
    // The link adds nobody to the project.
    const [members] = await h.db.sql<{ n: number }[]>`
      SELECT count(*)::int AS n FROM project_members
       WHERE project_id = ${homeId} AND user_id = ${sixth.userId}`;
    expect(members!.n).toBe(0);

    // Fault 31: the homeowner's own word ticks the dates; a date moved after that asks again.
    const ticked = (body: unknown) => StartChecklist.parse(body).items[0]!.done;
    expect(ticked(linked)).toBe(false);
    const before = await seen();
    expect(ticked((await dates(before).expect(200)).body)).toBe(true);
    const [stage] = await h.db.sql<{ id: string }[]>`
      SELECT id FROM project_milestones WHERE project_id = ${loose}`;
    await as(sixth.token)
      .post(`/projects/${loose}/milestones/${stage!.id}/move`, {
        to_date: later(40),
        reason: 'The wood arrives later.',
      })
      .expect(200);
    const again = await as(owner.token).get(`/projects/${loose}/start-checklist`).expect(200);
    expect(ticked(again.body)).toBe(false);
    // The dates they were looking at before the move cannot confirm the new one.
    const stale = await dates(before).expect(409);
    expect(stale.body.error.details.reason).toBe('dates_changed');
    expect(ticked((await dates(await seen()).expect(200)).body)).toBe(true);
  });

  it('is 404 while the switch is off', async () => {
    await setFlag('mvx_job_start', false);
    await as(owner.token)
      .post(`/projects/${id}/start-checklist/dates`, { milestones: [{ id, due_date: later(1) }] })
      .expect(404);
    await as(owner.token)
      .post(`/projects/${id}/start-checklist/project`, { home_project_id: homeId })
      .expect(404);
    await as(owner.token).get(`/projects/${id}/start-checklist`).expect(404);
    await as(owner.token).post(`/projects/${id}/start-checklist/dismiss`).expect(404);
    await setFlag('mvx_job_start', true);
  });

  it('shows the weekly line only to a client that reads it', async () => {
    await h.db.sql`
      INSERT INTO project_events (project_id, kind, payload)
      VALUES (${id}, 'project_updated', '{"change":"weekly_update","week":"2026-W52","confirmed":1,
              "milestones":2,"open_issues":0}'::jsonb)`;
    for (const who of [owner, rival]) {
      const seen = ProjectActivityPage.parse(
        (await as(who.token, CLIENT_FEATURE.jobWeekly).get(`/projects/${id}/activity`).expect(200))
          .body,
      );
      expect(seen.data[0]!.summary).toBe('1 of 2 milestones confirmed; no issues open');
      const old = await as(who.token).get(`/projects/${id}/activity`).expect(200);
      expect(JSON.stringify(old.body)).not.toContain('weekly_update');
    }
  });
});

describe('comparing, declining and the professional’s list (INT-05)', () => {
  it('says the difference in words and never which is best', async () => {
    const [first, second] = [await k.verifiedPro('Fifth Pro'), await k.verifiedPro('Sixth Pro')];
    for (const who of [first, second])
      await as(who.token).put('/pro/quote-profile', profileOf('Fixture Studio')).expect(200);
    const one = await job(first, quote(2_00_000_00, [100]), null);
    const two = await job(second, quote(1_59_000_00, [100]), null);
    await send(first, one).expect(200);
    await send(second, two).expect(200);
    const res = await as(owner.token)
      .get(`/home-projects/${homeId}/quotes/compare?job_ids=${one},${two}`)
      .expect(200);
    const seen = JobQuoteCompare.parse(res.body);
    expect(seen.jobs.map((j) => j.difference)).toEqual([null, 'Rs\u00a041,000 lower']);
    expect(seen.rooms[0]!.differences).toEqual([null, 'Rs\u00a041,000 lower']);
    expect(JSON.stringify(res.body)).not.toMatch(/best|recommend/i);

    const declined = await as(owner.token)
      .post(`/projects/${two}/estimates/1/decline`, {
        version: 1,
        total_paise: 1_59_000_00,
        reason: 'We chose another design',
      })
      .expect(200);
    Project.parse(declined.body);

    const mine = ProQuoteList.parse((await as(second.token).get('/pro/quotes').expect(200)).body);
    expect(mine.items.find((q) => q.job_id === two)).toMatchObject({
      status: 'declined',
      client_name: 'Asha',
      decline_reason: 'We chose another design',
      view_count: 0,
    });
    expect(mine.items.some((q) => q.job_id === one)).toBe(false);
    await as(owner.token).get('/pro/quotes').expect(403);
  });

  it('INT-08: the professional hears once per version that the homeowner opened the quote', async () => {
    const told = async (id: string) =>
      (
        await h.db.sql<{ user_id: string; title: string }[]>`
          SELECT user_id, title FROM notifications WHERE event_code = 'NTF-26' AND entity_id = ${id}`
      ).map((r) => ({ ...r }));
    // Its own professional: a chat holds one open job.
    const viewed = await k.verifiedPro('Viewed Pro');
    await as(viewed.token).put('/pro/quote-profile', profileOf('Viewed Studio')).expect(200);
    const id = await job(viewed, quote(5_000_00, []), null);
    const [proUser] = await h.db.sql<{ id: string }[]>`
      SELECT user_id AS id FROM professionals WHERE id = ${viewed.proId}`;
    await send(viewed, id).expect(200);
    await setFlag('mvx_journey_notices', false);
    await document(id);
    expect(await told(id)).toEqual([]);

    await setFlag('mvx_journey_notices', true);
    try {
      // The professional reading their own estimate is not a view.
      await as(viewed.token).get(`/projects/${id}/estimates/1/document`).expect(200);
      expect(await told(id)).toEqual([]);
      await document(id);
      await as(owner.token).get(`/projects/${id}/estimates/1`).expect(200);
      await document(id);
      expect(await told(id)).toEqual([
        { user_id: proUser!.id, title: 'Asha Rao opened the quote for Kitchen' },
      ]);
    } finally {
      await setFlag('mvx_journey_notices', false);
    }
  });
});

describe('the start checklist against its records (INT-06 AC-6)', () => {
  let id: string;
  let home: string;
  let family: Member;
  let chat: string;
  const read = async () =>
    StartChecklist.parse(
      (await as(owner.token).get(`/projects/${id}/start-checklist`).expect(200)).body,
    );
  const reset = async () => {
    await h.db.sql`DELETE FROM home_project_steps WHERE project_id = ${home}`;
    await h.db.sql`DELETE FROM project_members WHERE project_id = ${home}`;
    await h.db.sql`DELETE FROM consultation_requests WHERE conversation_id = ${chat}`;
    await h.db.sql`DELETE FROM devices WHERE user_id = ${owner.userId}`;
    await h.db.sql`UPDATE project_milestones SET status = 'planned', started_at = NULL
                    WHERE project_id = ${id}`;
    await h.db.sql`UPDATE projects SET start_dates_confirmed_at = NULL,
                          start_checklist_dismissed_at = NULL WHERE id = ${id}`;
  };
  const confirmDates = async () => {
    const milestones = await h.db.sql<{ id: string; due_date: string }[]>`
      SELECT id, due_date::text AS due_date FROM project_milestones WHERE project_id = ${id}`;
    await as(owner.token)
      .post(`/projects/${id}/start-checklist/dates`, { milestones: [...milestones] })
      .expect(200);
  };
  const startStage = () =>
    h.db.sql`UPDATE project_milestones SET status = 'in_progress', started_at = now()
              WHERE project_id = ${id} AND seq = 1`;
  const step = (title: string) =>
    h.db.sql`INSERT INTO home_project_steps (project_id, position, title, created_by)
             VALUES (${home}, 0, ${title}, ${owner.userId})`;
  const visit = async (status: 'requested' | 'accepted') => {
    const [message] = await h.db.sql<{ id: string }[]>`
      SELECT id FROM messages WHERE conversation_id = ${chat} LIMIT 1`;
    await h.db.sql`INSERT INTO consultation_requests
        (conversation_id, message_id, requested_by_user_id, room_type, budget_band, timeline, mode,
         status)
      VALUES (${chat}, ${message!.id}, ${owner.userId}, 'kitchen', 'under_5l', 'exploring',
              'site_visit', ${status})`;
  };
  const member = (role: 'viewer' | 'professional', status: 'active' | 'invited') =>
    h.db.sql`INSERT INTO project_members (project_id, user_id, role, status, invited_by)
             VALUES (${home}, ${family.userId}, ${role}, ${status}, ${owner.userId})`;
  const device = (permission: 'granted' | 'provisional' | 'denied') =>
    h.db.sql`INSERT INTO devices (user_id, installation_id, platform, push_token, os_permission,
                                  app_version)
             VALUES (${owner.userId}, 'fixture-phone-2', 'android', 'ExpoPushToken[fixture2]',
                     ${permission}, '1.0.0')`;

  beforeAll(async () => {
    const who = await k.verifiedPro('Checklist Pro');
    await as(who.token).put('/pro/quote-profile', profileOf('Checklist Studio')).expect(200);
    const [row] = await h.db.sql<{ id: string }[]>`
      INSERT INTO home_projects (owner_user_id, name) VALUES (${owner.userId}, 'Checklist flat')
      RETURNING id`;
    home = row!.id;
    family = await k.homeowner('Meena Rao', 'homeowner');
    id = await job(who, quote(300_000, [40, 60]), null, home);
    await send(who, id).expect(200);
    await as(owner.token)
      .post(`/projects/${id}/estimates/1/accept`, { version: 1, total_paise: 300_000 })
      .expect(200);
    const [c] = await h.db.sql<{ id: string }[]>`
      SELECT conversation_id AS id FROM projects WHERE id = ${id}`;
    chat = c!.id;
  });

  it('ticks exactly what the records hold, in 12 combinations (INT-06 AC-6)', async () => {
    // Flags in order: dates, visit note, family, reminders.
    const cases: [string, (() => PromiseLike<unknown>)[], boolean[]][] = [
      ['nothing', [], [false, false, false, false]],
      ['dates confirmed', [confirmDates], [true, false, false, false]],
      ['a stage started', [startStage], [true, false, false, false]],
      ['visit note step', [() => step('Site visit: gate 2')], [false, true, false, false]],
      ['site visit agreed', [() => visit('accepted')], [false, true, false, false]],
      [
        'near misses',
        [
          () => step('Buy tiles'),
          () => visit('requested'),
          () => member('professional', 'active'),
          () => device('denied'),
        ],
        [false, false, false, false],
      ],
      ['family joined', [() => member('viewer', 'active')], [false, false, true, false]],
      ['family invited', [() => member('viewer', 'invited')], [false, false, true, false]],
      ['notifications allowed', [() => device('granted')], [false, false, false, true]],
      ['quiet notifications', [() => device('provisional')], [false, false, false, true]],
      [
        'visit and reminders',
        [() => step('Site visit: gate 2'), () => device('granted')],
        [false, true, false, true],
      ],
      [
        'everything',
        [
          confirmDates,
          () => visit('accepted'),
          () => member('viewer', 'active'),
          () => device('granted'),
        ],
        [true, true, true, true],
      ],
    ];
    for (const [name, records, flags] of cases) {
      await reset();
      for (const record of records) await record();
      expect(
        (await read()).items.map((i) => i.done),
        name,
      ).toEqual(flags);
    }
    await reset();
  });

  it('stays away for 6 days with an item open and is back at 8 (INT-06 AC-6)', async () => {
    await reset();
    expect((await read()).items.some((i) => !i.done)).toBe(true);
    await as(owner.token).post(`/projects/${id}/start-checklist/dismiss`).expect(200);
    const after = async (days: number) => {
      await h.db.sql`UPDATE projects
                        SET start_checklist_dismissed_at = now() - make_interval(days => ${days})
                      WHERE id = ${id}`;
      return (await read()).show;
    };
    expect((await read()).show).toBe(false);
    expect(await after(6)).toBe(false);
    expect(await after(8)).toBe(true);
  });
});

import { createHash, randomUUID } from 'node:crypto';
import {
  ErrorEnvelope,
  HEADER,
  ImportableJobList,
  ImportableJobPhotoList,
  PORTFOLIO_CONSENT_WORDING_VERSION,
  PortfolioConsentOwn,
  PortfolioImportResult,
  PortfolioJobFacts,
  PortfolioProof,
} from '@tatva/contracts';
import { keys } from '@tatva/storage';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { conversationKit } from './conversations';
import { createHarness, type Harness } from './harness';
import { bearer } from './member';
import { JPEG } from './uploads';

/**
 * The request as the phone parsed it before the job facts (`PortfolioConsentDetail` on main at
 * cb421f505), copied so a later contract change cannot loosen it. Strict: one unknown key fails.
 */
const oldInstant = z.iso.datetime({ offset: false });
const OldConsentDetail = z
  .object({
    id: z.uuid(),
    status: z.enum(['pending', 'granted', 'declined', 'revoked', 'cancelled']),
    professional_name: z.string().min(1).max(120),
    content: z
      .object({
        title: z.string().max(80),
        room_type: z.string().nullable(),
        year: z.number().int().nullable(),
        locality: z.string().max(120).nullable(),
        description: z.string().max(600).nullable(),
        ai_edited: z.boolean(),
        images: z
          .array(
            z
              .object({
                id: z.uuid(),
                thumb_url: z.string().nullable(),
                display_url: z.string().nullable(),
                caption: z.string().max(300).nullable(),
              })
              .strict(),
          )
          .max(20),
      })
      .strict()
      .nullable(),
    agreement: z.object({ version: z.string().min(1).max(64), text: z.string().min(1) }).strict(),
    can: z.object({ grant: z.boolean(), decline: z.boolean(), withdraw: z.boolean() }).strict(),
    requested_at: oldInstant,
    granted_at: oldInstant.nullable(),
    declined_at: oldInstant.nullable(),
    revoked_at: oldInstant.nullable(),
    cancelled_at: oldInstant.nullable(),
  })
  .strict();

/**
 * HZ-04: portfolio import from a Tatva job. The properties under test: only the caller's handed-over
 * or closed jobs are listed; only camera photos of that job with no sign of AI are offered, and a raw
 * id from elsewhere is refused; the import copies the chosen photos into new portfolio files of the
 * professional; an imported project is published only with a granted, current consent from that
 * job's homeowner (409 otherwise, and the database refuses it too); job facts are validated; the public
 * proof says "Done on Tatva" and carries no homeowner detail; and every route answers 404 while
 * `features.mvx_portfolio_import` is off (seed 400).
 */
let h: Harness;
let k: ReturnType<typeof conversationKit>;
let ho: { token: string; userId: string };
let ho2: { token: string; userId: string };
let ho3: { token: string; userId: string };
let pro: { token: string; userId: string; proId: string };
let otherPro: { token: string; userId: string; proId: string };
let closedJob: string;
let activeJob: string;
let otherJob: string;
let photos: string[];
let aiPhotos: string[];
let aiPhoto: string;
const server = () => h.app.getHttpServer();
const codeOf = (body: unknown) => ErrorEnvelope.parse(body).error.code;
const ruleOf = (body: unknown) =>
  (ErrorEnvelope.parse(body).error.details as { rule?: string } | undefined)?.rule;
const setting = (key: string, enabled: boolean) =>
  h.db.sql`UPDATE settings SET value = ${JSON.stringify({ enabled })}::jsonb WHERE key = ${key}`;
const PRO = '/api/v1/professionals/me';

async function job(
  status: 'active' | 'handover' | 'closed',
  professional: { proId: string; userId: string } = pro,
  title = 'Kitchen in Indiranagar',
  homeowner: { token: string; userId: string } = ho,
) {
  const conversation = await k.enquire(homeowner.token, professional.proId);
  const [row] = await h.db.sql<{ id: string }[]>`
    INSERT INTO projects (conversation_id, homeowner_user_id, professional_id, title, status,
                          accepted_estimate_version, accepted_at, closed_at, handover_requested_at,
                          created_by_user_id)
    VALUES (${conversation.conversation.id}, ${homeowner.userId}, ${professional.proId}, ${title}, ${status},
            1, now(), ${status === 'closed' ? new Date().toISOString() : null},
            ${status === 'handover' ? new Date().toISOString() : null}, ${professional.userId})
    RETURNING id`;
  return row!.id;
}

/** A processed job photo (what J-12 leaves for `project_evidence`), on a milestone-less line. */
async function evidence(jobId: string, uploader: string, purpose = 'project_evidence') {
  const id = randomUUID();
  const variants = {
    original: keys.variant(id, 'original'),
    display: keys.variant(id, 'display'),
    thumb: keys.variant(id, 'thumb'),
  };
  for (const key of Object.values(variants))
    await k.kit.files.storage.write(key, JPEG, 'image/jpeg');
  await h.db.sql`
    INSERT INTO files (id, owner_user_id, purpose, storage_key, mime, size_bytes, scan_status,
                       exif_stripped, moderation_status, variants, upload_completed_at)
    VALUES (${id}, ${uploader}, ${purpose}::file_purpose, ${`incoming/${id}`}, 'image/jpeg', ${JPEG.length},
            'clean', true, 'not_applicable', ${JSON.stringify(variants)}::jsonb, now())`;
  await h.db.sql`
    INSERT INTO project_evidence (project_id, line_key, file_id, uploaded_by_user_id, caption)
    VALUES (${jobId}, ${randomUUID()}, ${id}, ${uploader}, 'Finished counter')`;
  return id;
}

/** Job photos are added while a job runs; then it is handed over or closed. */
async function finish(jobId: string, status: 'handover' | 'closed') {
  await h.db.sql`UPDATE projects SET status = ${status}::project_status,
                   handover_requested_at = now(),
                   closed_at = ${status === 'closed' ? new Date().toISOString() : null}
                 WHERE id = ${jobId}`;
}

const importJob = (token: string, body: object) =>
  request(server()).post(`${PRO}/portfolio-projects/import`).set(bearer(token)).send(body);
const facts = async (id: string) =>
  PortfolioJobFacts.parse(
    (
      await request(server())
        .get(`${PRO}/portfolio-projects/${id}/job-facts`)
        .set(bearer(pro.token))
        .expect(200)
    ).body,
  );
const patchFacts = (id: string, body: object) =>
  request(server())
    .patch(`${PRO}/portfolio-projects/${id}/job-facts`)
    .set(bearer(pro.token))
    .send(body);
const ask = (portfolioId: string, jobId: string) =>
  request(server())
    .post(`${PRO}/portfolio-projects/${portfolioId}/consent-requests`)
    .set(bearer(pro.token))
    .send({ project_id: jobId });
const decide = (id: string, decision: 'grant' | 'decline' | 'withdraw') =>
  request(server())
    .post(`/api/v1/me/portfolio-consents/${id}/decision`)
    .set(bearer(ho.token))
    .send({ decision, wording_version: PORTFOLIO_CONSENT_WORDING_VERSION });

/** Imports the closed job with two photos and lets J-12 "finish" the copies. */
async function imported(jobId = closedJob, chosen = photos.slice(0, 2)) {
  const res = PortfolioImportResult.parse(
    (await importJob(pro.token, { job_id: jobId, image_file_ids: chosen }).expect(201)).body,
  );
  const copies = await h.db.sql<{ file_id: string }[]>`
    SELECT file_id FROM portfolio_images WHERE project_id = ${res.portfolio_project_id}`;
  for (const c of copies) await k.kit.files.processed(c.file_id, 'approved');
  return res.portfolio_project_id;
}

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 12 });
  k = conversationKit(h, '9438');
  ho = await k.homeowner('Ritu Menon', 'homeowner');
  ho2 = await k.homeowner('Arjun Pillai', 'homeowner');
  ho3 = await k.homeowner('Sana Qureshi', 'homeowner');
  pro = await k.verifiedPro('Kavya Interiors');
  otherPro = await k.verifiedPro('Elsewhere Studio');
  await h.valkey.flushdb();
  closedJob = await job('active');
  activeJob = await job('active', pro, 'Bedroom still running', ho2);
  otherJob = await job('closed', otherPro, 'Other studio job');
  photos = [];
  for (let i = 0; i < 3; i += 1) photos.push(await evidence(closedJob, pro.userId));
  aiPhoto = await evidence(closedJob, pro.userId);
  await h.db
    .sql`INSERT INTO file_provenance (file_id, digital_source_type) VALUES (${aiPhoto}, 'trained_algorithmic')`;
  // AC-6: three Tatva AI pictures on the job, none of which may be offered.
  aiPhotos = [aiPhoto];
  for (const type of ['trained_algorithmic', 'composite_trained_algorithmic']) {
    const id = await evidence(closedJob, pro.userId);
    await h.db
      .sql`INSERT INTO file_provenance (file_id, digital_source_type) VALUES (${id}, ${type})`;
    aiPhotos.push(id);
  }
  await finish(closedJob, 'closed');
});

beforeEach(async () => {
  await setting('features.mvx_portfolio_import', true);
  await setting('features.portfolio_consent', true);
});

afterAll(async () => {
  if (h) {
    await setting('features.mvx_portfolio_import', false);
    await setting('features.portfolio_consent', false);
  }
  await h?.close();
});

describe('switch off (seed 400)', () => {
  it('answers 404 on every import route', async () => {
    await setting('features.mvx_portfolio_import', false);
    expect(
      codeOf(
        (await request(server()).get(`${PRO}/importable-jobs`).set(bearer(pro.token)).expect(404))
          .body,
      ),
    ).toBe('NOT_FOUND');
    await request(server())
      .get(`${PRO}/importable-jobs/${closedJob}/photos`)
      .set(bearer(pro.token))
      .expect(404);
    await importJob(pro.token, { job_id: closedJob, image_file_ids: [photos[0]] }).expect(404);
    const p = await k.kit.project(pro.token, { title: 'Hand made' });
    await request(server())
      .get(`${PRO}/portfolio-projects/${p.id}/job-facts`)
      .set(bearer(pro.token))
      .expect(404);
    await request(server()).get(`/api/v1/portfolio-projects/${p.id}/proof`).expect(404);
  });
});

describe('importable jobs and photos', () => {
  it('lists only own handed-over or closed jobs, with the offered photo count', async () => {
    const list = ImportableJobList.parse(
      (await request(server()).get(`${PRO}/importable-jobs`).set(bearer(pro.token)).expect(200))
        .body,
    );
    const ids = list.data.map((j) => j.id);
    expect(ids).toContain(closedJob);
    expect(ids).not.toContain(activeJob);
    expect(ids).not.toContain(otherJob);
    expect(list.data.find((j) => j.id === closedJob)!.photo_count).toBe(3);
  });

  it("never offers a picture that declares AI (FR-8), and refuses another professional's job", async () => {
    const list = ImportableJobPhotoList.parse(
      (
        await request(server())
          .get(`${PRO}/importable-jobs/${closedJob}/photos`)
          .set(bearer(pro.token))
          .expect(200)
      ).body,
    );
    expect(list.data.map((p) => p.file_id).sort()).toEqual([...photos].sort());
    expect(list.data.every((p) => p.thumb_url !== null)).toBe(true);
    await request(server())
      .get(`${PRO}/importable-jobs/${otherJob}/photos`)
      .set(bearer(pro.token))
      .expect(404);
  });

  it('refuses an AI picture, a raw id and an unfinished job on import', async () => {
    expect(aiPhotos).toHaveLength(3);
    for (const file of aiPhotos) {
      const ai = await importJob(pro.token, { job_id: closedJob, image_file_ids: [file] }).expect(
        400,
      );
      expect(codeOf(ai.body)).toBe('VALIDATION_FAILED');
    }
    const own = await k.kit.files.portfolioFile(pro.token);
    await importJob(pro.token, { job_id: closedJob, image_file_ids: [own] }).expect(400);
    expect(
      ruleOf(
        (await importJob(pro.token, { job_id: activeJob, image_file_ids: [photos[0]] }).expect(409))
          .body,
      ),
    ).toBe('job_not_finished');
    await importJob(pro.token, { job_id: otherJob, image_file_ids: [photos[0]] }).expect(404);
  });
});

describe('import, consent and publish (FR-2 to FR-5)', () => {
  it('copies the photos into new portfolio files and fills the draft', async () => {
    const id = await imported();
    const detail = await k.kit.detail(pro.token, id);
    expect(detail.status).toBe('draft');
    expect(detail.title).toBe('Kitchen in Indiranagar');
    expect(detail.images).toHaveLength(2);
    const rows = await h.db.sql<{ purpose: string; owner_user_id: string; id: string }[]>`
      SELECT f.purpose::text AS purpose, f.owner_user_id, f.id FROM portfolio_images pi
        JOIN files f ON f.id = pi.file_id WHERE pi.project_id = ${id}`;
    expect(rows.every((r) => r.purpose === 'portfolio' && r.owner_user_id === pro.userId)).toBe(
      true,
    );
    expect(rows.some((r) => photos.includes(r.id))).toBe(false);
    // The copy is the photo itself, and the record beside it describes those bytes.
    for (const r of rows) {
      const [file] = await h.db.sql<{ storage_key: string; sha256: string; size: number }[]>`
        SELECT storage_key, sha256, size_bytes::int AS size FROM files WHERE id = ${r.id}`;
      const stored = await k.kit.files.storage.read(file!.storage_key, 1_000_000);
      expect(stored.equals(JPEG)).toBe(true);
      expect(file!.size).toBe(stored.length);
      expect(file!.sha256).toBe(createHash('sha256').update(stored).digest('hex'));
    }
    const f = await facts(id);
    expect(f.source_job).toEqual({
      id: closedJob,
      title: 'Kitchen in Indiranagar',
      status: 'closed',
    });
    expect(f.consent_stage).toBe('not_asked');
    // One import per job: listed no more, and a second import is refused.
    const list = ImportableJobList.parse(
      (await request(server()).get(`${PRO}/importable-jobs`).set(bearer(pro.token)).expect(200))
        .body,
    );
    expect(list.data.map((j) => j.id)).not.toContain(closedJob);
    expect(
      ruleOf(
        (await importJob(pro.token, { job_id: closedJob, image_file_ids: [photos[2]] }).expect(409))
          .body,
      ),
    ).toBe('job_already_imported');
    await request(server())
      .delete(`${PRO}/portfolio-projects/${id}`)
      .set(bearer(pro.token))
      .expect(204);
  });

  it('publishes only with a granted, current consent from that job, and says Done on Tatva', async () => {
    const id = await imported();
    // No ask: 409, even with the rights box ticked.
    await k.kit.patch(pro.token, id, { rights_confirmed: true }).expect(200);
    expect(
      ruleOf((await k.kit.patch(pro.token, id, { status: 'published' }).expect(409)).body),
    ).toBe('portfolio_consent_required');
    // The ask must name the source job.
    expect(ruleOf((await ask(id, activeJob).expect(409)).body)).toBe('wrong_job');
    const asked = PortfolioConsentOwn.parse((await ask(id, closedJob).expect(201)).body);
    expect((await facts(id)).consent_stage).toBe('waiting');
    expect(
      ruleOf((await k.kit.patch(pro.token, id, { status: 'published' }).expect(409)).body),
    ).toBe('portfolio_consent_pending');
    await decide(asked.id, 'grant').expect(200);
    expect((await facts(id)).consent_stage).toBe('ready');
    // Edited after the agreement: stale, publish refused (AC-2).
    await k.kit.patch(pro.token, id, { title: 'Kitchen, warm oak' }).expect(200);
    expect((await facts(id)).consent_stage).toBe('stale');
    expect(
      ruleOf((await k.kit.patch(pro.token, id, { status: 'published' }).expect(409)).body),
    ).toBe('portfolio_consent_changed');
    await k.kit.patch(pro.token, id, { title: 'Kitchen in Indiranagar' }).expect(200);
    await k.kit.patch(pro.token, id, { status: 'published' }).expect(200);

    const proof = PortfolioProof.parse(
      (await request(server()).get(`/api/v1/portfolio-projects/${id}/proof`).expect(200)).body,
    );
    expect(proof.done_on_tatva).toBe(true);
    expect(proof.year).toBe(new Date().getUTCFullYear());
    // AC-4: no homeowner field in the public payloads.
    const pub = await request(server()).get(`/api/v1/portfolio-projects/${id}`).expect(200);
    const text = JSON.stringify(pub.body) + JSON.stringify(proof);
    expect(text).not.toContain('Ritu');
    expect(text).not.toContain(ho.userId);
    const [person] = await h.db.sql<{ phone: string; email: string | null; name: string }[]>`
      SELECT phone, email, name FROM users WHERE id = ${ho.userId}`;
    for (const part of [person!.phone, person!.phone.slice(-10), person!.email, 'Menon'])
      if (part) expect(text).not.toContain(part);
    expect(text).not.toMatch(/"[a-z_]*(homeowner|client|address|phone|email|pincode)[a-z_]*":/i);

    // A block hides the proof from both sides of it, and from nobody else.
    const proofAs = (token: string, status: number) =>
      request(server())
        .get(`/api/v1/portfolio-projects/${id}/proof`)
        .set(bearer(token))
        .expect(status);
    for (const [from, to] of [
      [ho.userId, pro.userId],
      [pro.userId, ho.userId],
    ]) {
      await h.db
        .sql`INSERT INTO blocks (blocker_user_id, blocked_user_id) VALUES (${from!}, ${to!})`;
      await proofAs(ho.token, 404);
      await proofAs(otherPro.token, 200);
      await h.db.sql`DELETE FROM blocks`;
    }
    await proofAs(ho.token, 200);

    // Withdrawal hides it at once (FR-5) and the professional sees why.
    await decide(asked.id, 'withdraw').expect(200);
    expect((await k.kit.detail(pro.token, id)).status).toBe('hidden');
    expect((await facts(id)).consent_stage).toBe('withdrawn');
    await request(server()).get(`/api/v1/portfolio-projects/${id}/proof`).expect(404);
  });

  it('keeps an imported draft unpublishable with portfolio_consent off, and the database agrees (AC-1)', async () => {
    const other = await job('active', pro, 'Living room handover', ho3);
    const pic = await evidence(other, pro.userId);
    // A photo the homeowner added to the job is never offered (her erasure must not leave a copy).
    const hers = await evidence(other, ho3.userId);
    await finish(other, 'handover');
    await importJob(pro.token, { job_id: other, image_file_ids: [hers] }).expect(400);
    const id = await imported(other, [pic]);
    await setting('features.portfolio_consent', false);
    await k.kit.patch(pro.token, id, { rights_confirmed: true }).expect(200);
    expect(
      ruleOf((await k.kit.patch(pro.token, id, { status: 'published' }).expect(409)).body),
    ).toBe('portfolio_consent_required');
    await expect(
      h.db.sql`UPDATE portfolio_projects SET status = 'published', published_at = now(),
                 rights_confirmed_at = now() WHERE id = ${id}`,
    ).rejects.toThrow(/portfolio_job_consent_ck/);
  });

  it('leaves a hand-made project to the rights statement (FR-6)', async () => {
    const p = await k.kit.published(pro.token, 1, 'Hand made den');
    expect(p.status).toBe('published');
    expect((await facts(p.id)).consent_stage).toBe('not_needed');
    const proof = PortfolioProof.parse(
      (await request(server()).get(`/api/v1/portfolio-projects/${p.id}/proof`).expect(200)).body,
    );
    expect(proof.done_on_tatva).toBe(false);
  });
});

describe('job facts are part of what the client agrees to', () => {
  const proofOf = async (id: string) =>
    PortfolioProof.parse(
      (await request(server()).get(`/api/v1/portfolio-projects/${id}/proof`).expect(200)).body,
    );
  // A job of its own for each case: one job is imported once.
  async function freshImport(name: string) {
    const owner = await k.homeowner(name, 'homeowner');
    const jobId = await job('active', pro, `${name} kitchen`, owner);
    const picture = await evidence(jobId, pro.userId);
    await finish(jobId, 'handover');
    const id = await imported(jobId, [picture]);
    await k.kit.patch(pro.token, id, { rights_confirmed: true }).expect(200);
    const asked = async () => PortfolioConsentOwn.parse((await ask(id, jobId).expect(201)).body);
    const answer = (consentId: string, decision: 'grant' | 'withdraw') =>
      request(server())
        .post(`/api/v1/me/portfolio-consents/${consentId}/decision`)
        .set(bearer(owner.token))
        .send({ decision, wording_version: PORTFOLIO_CONSENT_WORDING_VERSION });
    return { owner, id, asked, answer };
  }
  const detailFor = async (token: string, consentId: string, features = 'consent_facts') =>
    (
      await request(server())
        .get(`/api/v1/me/portfolio-consents/${consentId}`)
        .set(bearer(token))
        .set(HEADER.clientFeatures, features)
        .expect(200)
    ).body as { content: Record<string, unknown> | null };

  it('refuses to publish after each of five kinds of edit, until it reads as agreed (AC-2)', async () => {
    const { id, asked, answer } = await freshImport('Leela Nair');
    const agreed = { area_sqft: 900, budget_band: '5_to_15l', scope: ['renovation'] };
    await patchFacts(id, agreed).expect(200);
    const words = { title: 'Leela kitchen', description: 'Oak fronts and a stone top.' };
    await k.kit.patch(pro.token, id, words).expect(200);
    await answer((await asked()).id, 'grant').expect(200);
    expect((await facts(id)).consent_stage).toBe('ready');
    const edits: [() => PromiseLike<unknown>, () => PromiseLike<unknown>][] = [
      [
        () => k.kit.patch(pro.token, id, { title: 'Another name' }).expect(200),
        () => k.kit.patch(pro.token, id, { title: words.title }).expect(200),
      ],
      [
        () => k.kit.patch(pro.token, id, { description: 'Other words.' }).expect(200),
        () => k.kit.patch(pro.token, id, { description: words.description }).expect(200),
      ],
      [() => patchFacts(id, { area_sqft: 950 }).expect(200), () => patchFacts(id, agreed)],
      [
        () => patchFacts(id, { budget_band: 'under_5l' }).expect(200),
        () => patchFacts(id, agreed).expect(200),
      ],
      [
        () => patchFacts(id, { scope: ['new_build'] }).expect(200),
        () => patchFacts(id, agreed).expect(200),
      ],
    ];
    for (const [change, back] of edits) {
      await change();
      expect((await facts(id)).consent_stage).toBe('stale');
      expect(
        ruleOf((await k.kit.patch(pro.token, id, { status: 'published' }).expect(409)).body),
      ).toBe('portfolio_consent_changed');
      await back();
      expect((await facts(id)).consent_stage).toBe('ready');
    }
  });

  it('shows them to the client, asks again after a change and keeps them back until agreed', async () => {
    const { owner, id, asked: askNow, answer } = await freshImport('Meera Iyer');
    await patchFacts(id, {
      area_sqft: 1200,
      budget_band: '5_to_15l',
      scope: ['renovation'],
    }).expect(200);
    const asked = await askNow();
    expect((await detailFor(owner.token, asked.id)).content).toMatchObject({
      area_sqft: 1200,
      budget_band: '5_to_15l',
      scope: ['renovation'],
    });
    await answer(asked.id, 'grant').expect(200);
    await patchFacts(id, { area_sqft: 1500 }).expect(200);
    expect((await facts(id)).consent_stage).toBe('stale');
    await patchFacts(id, { area_sqft: 1200 }).expect(200);
    await k.kit.patch(pro.token, id, { status: 'published' }).expect(200);
    expect(await proofOf(id)).toMatchObject({ area_sqft: 1200, scope: ['renovation'] });
    // A published project keeps to what was agreed.
    expect(ruleOf((await patchFacts(id, { area_sqft: 1500 }).expect(409)).body)).toBe(
      'portfolio_consent_changed',
    );
    // Facts that differ from the agreement (an agreement older than this rule) stay unsaid.
    await h.db.sql`UPDATE portfolio_projects SET area_sqft = 1500 WHERE id = ${id}`;
    expect(await proofOf(id)).toMatchObject({ area_sqft: null, budget_band: null, scope: [] });
    await answer(asked.id, 'withdraw').expect(200);
  });

  it('fills the room from the request the homeowner sent, only when it names one room', async () => {
    const roomOf = async (rooms: string[], n: number) => {
      const jobId = await job(
        'active',
        pro,
        `Room job ${n}`,
        await k.homeowner(`Room Owner ${'ABC'[n - 1]}`, 'homeowner'),
      );
      const photo = await evidence(jobId, pro.userId);
      const [c] = await h.db.sql<{ id: string; homeowner: string }[]>`
        SELECT conversation_id AS id, homeowner_user_id AS homeowner FROM projects WHERE id = ${jobId}`;
      for (const room of rooms) {
        const message = await k.insertMessage(c!.id, c!.homeowner, 'TEST request');
        await h.db.sql`
          INSERT INTO consultation_requests (conversation_id, message_id, requested_by_user_id,
                                             room_type, budget_band, timeline, mode)
          VALUES (${c!.id}, ${message}, ${c!.homeowner}, ${room}, 'under_5l', 'exploring',
                  'message_first')`;
      }
      await finish(jobId, 'closed');
      const id = await imported(jobId, [photo]);
      const [row] = await h.db.sql<{ room_type: string | null }[]>`
        SELECT room_type FROM portfolio_projects WHERE id = ${id}`;
      return row?.room_type ?? null;
    };
    expect(await roomOf(['kitchen'], 1)).toBe('kitchen');
    expect(await roomOf(['kitchen', 'bedroom'], 2)).toBeNull();
    // A job from a plain enquiry has no room anywhere: the professional chooses.
    expect(await roomOf([], 3)).toBeNull();
  });

  it('a client who said no is not asked about that job again for 30 days', async () => {
    const { owner, id, asked: askNow } = await freshImport('Nina Kaul');
    const asked = await askNow();
    await request(server())
      .post(`/api/v1/me/portfolio-consents/${asked.id}/decision`)
      .set(bearer(owner.token))
      .send({ decision: 'decline', wording_version: PORTFOLIO_CONSENT_WORDING_VERSION })
      .expect(200);
    const jobId = (await facts(id)).source_job!.id;
    expect((await facts(id)).consent_stage).toBe('declined');
    expect(ruleOf((await ask(id, jobId).expect(409)).body)).toBe('declined_recently');
    await h.db.sql`UPDATE portfolio_consents SET requested_at = requested_at - interval '31 days',
                     declined_at = declined_at - interval '31 days' WHERE id = ${asked.id}`;
    expect((await facts(id)).consent_stage).toBe('not_asked');
    await ask(id, jobId).expect(201);
  });

  it('an app from before the job facts still reads the request, with the same facts in words', async () => {
    const { owner, id, asked: askNow } = await freshImport('Tara Bose');
    await k.kit.patch(pro.token, id, { description: 'Oak and lime plaster.' }).expect(200);
    await patchFacts(id, { area_sqft: 1200, budget_band: '5_to_15l', scope: ['renovation'] });
    const asked = await askNow();
    // Other words an installed app sends change nothing.
    const old = OldConsentDetail.parse(await detailFor(owner.token, asked.id, 'idea_source'));
    expect(old.content?.description).toBe(
      'Oak and lime plaster.\n\n1,200 sq ft · 5 to 15 lakh · Renovation',
    );
    expect(old.can.grant).toBe(true);
    // A build that names the feature reads the fields, and the words as they were written.
    expect((await detailFor(owner.token, asked.id)).content).toMatchObject({
      description: 'Oak and lime plaster.',
      area_sqft: 1200,
    });
    // The answer to a decision has the same shape.
    const granted = await request(server())
      .post(`/api/v1/me/portfolio-consents/${asked.id}/decision`)
      .set(bearer(owner.token))
      .send({ decision: 'grant', wording_version: PORTFOLIO_CONSENT_WORDING_VERSION })
      .expect(200);
    expect(OldConsentDetail.parse(granted.body).status).toBe('granted');
  });

  it('an app that cannot show every fact cannot be used to agree', async () => {
    const { owner, id, asked: askNow, answer } = await freshImport('Dev Nath');
    await k.kit.patch(pro.token, id, { description: 'x'.repeat(600) }).expect(200);
    await patchFacts(id, { area_sqft: 1200 }).expect(200);
    const asked = await askNow();
    const old = OldConsentDetail.parse(await detailFor(owner.token, asked.id, ''));
    expect(old.can).toEqual({ grant: false, decline: true, withdraw: false });
    expect(ruleOf((await answer(asked.id, 'grant').expect(409)).body)).toBe('app_update_needed');
    await answer(asked.id, 'grant').set(HEADER.clientFeatures, 'consent_facts').expect(200);
  });

  it('a withdrawal that lands while a publish is committing still hides the project', async () => {
    const { id, asked: askNow, answer } = await freshImport('Kabir Sen');
    const asked = await askNow();
    await answer(asked.id, 'grant').expect(200);

    let release!: () => void;
    let locked!: () => void;
    const held = new Promise<void>((r) => (release = r));
    const ready = new Promise<void>((r) => (locked = r));
    // The publisher's transaction: row locked and set to published, not yet committed.
    const publisher = h.db.sql.begin(async (tx) => {
      await tx`SELECT 1 FROM portfolio_projects WHERE id = ${id} FOR UPDATE`;
      await tx`UPDATE portfolio_projects SET status = 'published', published_at = now()
                WHERE id = ${id}`;
      locked();
      await held;
    });
    await ready;
    const withdrawal = answer(asked.id, 'withdraw')
      .expect(200)
      .then((r) => r);
    await new Promise((r) => setTimeout(r, 750));
    release();
    await publisher;
    await withdrawal;
    expect((await k.kit.detail(pro.token, id)).status).toBe('hidden');
  });
});

describe('job facts (FR-1, AC-7)', () => {
  it('validates area, band and scope at the edges', async () => {
    const p = await k.kit.project(pro.token, { title: 'Facts room' });
    await patchFacts(p.id, { area_sqft: 49 }).expect(400);
    await patchFacts(p.id, { area_sqft: 100_001 }).expect(400);
    await patchFacts(p.id, { area_sqft: 50 }).expect(200);
    await patchFacts(p.id, { area_sqft: 100_000 }).expect(200);
    await patchFacts(p.id, { budget_band: '5_to_10l' }).expect(400);
    await patchFacts(p.id, {
      scope: ['kitchen_only', 'renovation', 'painting', 'lighting', 'bathroom', 'new_build'],
    }).expect(400);
    await patchFacts(p.id, { scope: ['kitchen_only', 'kitchen_only'] }).expect(400);
    const f = PortfolioJobFacts.parse(
      (
        await patchFacts(p.id, {
          area_sqft: 1200,
          budget_band: '5_to_15l',
          scope: ['kitchen_only', 'renovation'],
        }).expect(200)
      ).body,
    );
    expect(f).toMatchObject({
      area_sqft: 1200,
      budget_band: '5_to_15l',
      scope: ['kitchen_only', 'renovation'],
    });
    const [row] = await h.db.sql<
      { search_text: string }[]
    >`SELECT search_text FROM portfolio_projects WHERE id = ${p.id}`;
    expect(row!.search_text).toContain('kitchen only');
    // Another professional's project is the same 404.
    await request(server())
      .patch(`${PRO}/portfolio-projects/${p.id}/job-facts`)
      .set(bearer(otherPro.token))
      .send({ area_sqft: 900 })
      .expect(404);
  });
});

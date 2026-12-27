import { randomUUID } from 'node:crypto';
import {
  AdminAppealCase,
  AdminAppealDecisionResult,
  AdminAppealList,
  AppealRequested,
  ErrorEnvelope,
  IdeaList,
  MemberRemovalList,
  ModerationCaseList,
  RemovalRequest,
  ReportCreated,
} from '@tatva/contracts';
import {
  REMOVAL_RESTORE_JOB,
  removalRestoreJobId,
  type RemovalPurgeData,
  type Storage,
} from '@tatva/storage';
import type { Queue } from 'bullmq';
import sharp from 'sharp';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MEDIA_JOBS, STORAGE } from '../src/infra/infra.module';
import { conversationKit } from './conversations';
import { createHarness, type Harness } from './harness';
import { bearer, statusWithBody } from './member';
import { ADMIN_ORIGIN, staffSession } from './staff-session';

/**
 * PT-10 part 3 (FR-7 to FR-9, AC-5 to AC-8): appeals, the one staff queue and fingerprints, behind
 * `mvx_moderation_appeals`. Photos are real pictures taken through the worker's own J-12, purge and
 * restore code, run in-process, so "public again" is read from the public routes and storage.
 */

type Who = 'ops' | 'ops2' | 'support';
type Member = { token: string; userId: string };
type Pro = Member & { proId: string };
interface Published {
  id: string;
  images: { id: string; fileId: string }[];
}

const REPORTER_NOTE = 'canary-reporter-note-51d2';
const CLAIMANT = { name: 'Canary Claimant', email: 'canary-claimant@example.com' };
const REFERENCE = 'canary-reference-77';
const STAFF_NOTE = 'canary-staff-note-19';

let h: Harness;
let k: ReturnType<typeof conversationKit>;
let storage: Storage;
let pro: Pro;
let asha: Member;
const cookies = {} as Record<Who, string>;
const staffIds = {} as Record<Who, string>;

interface WorkerParts {
  processFile: (deps: unknown, fileId: string) => Promise<{ result: string; moderation?: string }>;
  runRemovalPurge: (sql: unknown, storage: unknown, d: RemovalPurgeData) => Promise<unknown>;
  runRemovalRestore: (deps: unknown, d: { removalRequestId: string }) => Promise<unknown>;
}
let worker: WorkerParts;
const log = { info: () => undefined, warn: () => undefined, error: () => undefined };
const approve = { check: () => Promise.resolve({ flagged: false, categories: [] }) };

const flags = (on: boolean, extra: Record<string, boolean> = {}) => h.db.sql`
  INSERT INTO settings (key, value)
  VALUES ('features.flags', ${JSON.stringify({ overrides: { mvx_moderation_appeals: on, ...extra } })}::jsonb)
  ON CONFLICT (key) DO UPDATE SET value = excluded.value`;
const codeOf = (body: unknown) => ErrorEnvelope.parse(body).error.code;

const adminGet = (who: Who, path: string) =>
  request(k.server()).get(`/api/v1/admin${path}`).set('Cookie', cookies[who]);
const adminPost = (who: Who, path: string, body: object = {}) =>
  request(k.server())
    .post(`/api/v1/admin${path}`)
    .set('Cookie', cookies[who])
    .set('Origin', ADMIN_ORIGIN)
    .set('X-Action-Reason', encodeURIComponent('Checked again for the appeal'))
    .send(body);
const mine = async (m: Member) => {
  const res = await request(k.server())
    .get('/api/v1/me/removals')
    .set(bearer(m.token))
    .expect(statusWithBody(200));
  return { list: MemberRemovalList.parse(res.body).data, raw: JSON.stringify(res.body) };
};
const appeal = (m: Member, id: string, reason = 'I took this photo at my own site.') =>
  request(k.server())
    .post(`/api/v1/me/removals/${id}/appeal`)
    .set(bearer(m.token))
    .send({ reason });
const appeals = async (who: Who) =>
  AdminAppealList.parse((await adminGet(who, '/appeals').expect(statusWithBody(200))).body);
const appealOf = async (who: Who, caseId: string) =>
  (await appeals(who)).data.find((a) => a.case_id === caseId)!;
const decideAppeal = (who: Who, id: string, outcome: 'upheld' | 'overturned') =>
  adminPost(who, `/appeals/${id}/decision`, { outcome });

/** A blocky picture of its own: every seed gives another sha256 and a far perceptual hash. */
let seed = 0;
type Picture = Buffer<ArrayBuffer>;
async function picture(): Promise<Picture> {
  seed += 1;
  let x = seed * 7919;
  const px = new Uint8Array(8 * 8 * 3);
  for (let i = 0; i < px.length; i += 1) {
    x = (x * 1103515245 + 12345) % 2147483648;
    px[i] = (x >> 16) & 255;
  }
  return Buffer.from(
    await sharp(px, { raw: { width: 8, height: 8, channels: 3 } })
      .resize(960, 720, { kernel: 'nearest', fit: 'fill' })
      .jpeg({ quality: 92 })
      .toBuffer(),
  );
}

/** Uploads through the real routes, then J-12 itself. */
async function photoFile(token: string, bytes: Picture): Promise<string> {
  const files = k.kit.files;
  const created = await files.presign(token, bytes, 'portfolio');
  expect((await files.upload(created.upload, bytes)).status).toBe(204);
  await request(k.server())
    .post(`/api/v1/files/${created.file_id}/complete`)
    .set(bearer(token))
    .expect(202);
  await worker.processFile({ sql: h.db.sql, storage, moderator: approve, log }, created.file_id);
  return created.file_id;
}

async function published(who: Pro, pictures: Picture[], title: string): Promise<Published> {
  await h.valkey.flushdb();
  const p = await k.kit.project(who.token, { title, rights_confirmed: true });
  const images: Published['images'] = [];
  for (const bytes of pictures) {
    const fileId = await photoFile(who.token, bytes);
    images.push({ id: (await k.kit.attach(who.token, p.id, fileId)).id, fileId });
  }
  await k.kit.patch(who.token, p.id, { status: 'published' }).expect(statusWithBody(200));
  await h.valkey.flushdb();
  return { id: p.id, images };
}

/** What a visitor with no account can see of a photo: the Ideas feed and the picture itself. */
async function isPublic(image: { id: string; fileId: string }): Promise<boolean> {
  const feed = IdeaList.parse(
    (await request(k.server()).get('/api/v1/ideas?limit=50').expect(200)).body,
  ).data.some((i) => i.id === image.id);
  const link = await request(k.server()).get(`/api/v1/public/images/${image.fileId}/w800`);
  let bytes = false;
  if (link.status === 302) {
    const at = new URL(link.headers.location as string, 'http://public.localhost:3000').pathname;
    const res = await request(k.server()).get(at).buffer(true);
    bytes = res.status === 200;
  }
  if (feed !== bytes) throw new Error(`feed ${feed} but picture ${bytes}`);
  return feed;
}

async function removal(who: Who, target: object, resolution = 'removed') {
  const open = RemovalRequest.parse(
    (await adminPost(who, '/removal-requests', target).expect(statusWithBody(201))).body,
  );
  await adminPost(who, `/removal-requests/${open.id}/resolve`, {
    resolution,
    note: STAFF_NOTE,
  }).expect(statusWithBody(200));
  return open.id;
}
/** Runs the purge jobs the API queued for these files, as the worker does. */
async function purge(removalRequestId: string, fileIds: string[]) {
  for (const fileId of fileIds) {
    await worker.runRemovalPurge(h.db.sql, storage, { removalRequestId, fileId });
  }
}
const restore = (removalRequestId: string) =>
  worker.runRemovalRestore({ sql: h.db.sql, storage, log }, { removalRequestId });

async function fileReport(m: Member, body: object): Promise<string> {
  const res = await request(k.server())
    .post('/api/v1/reports')
    .set(bearer(m.token))
    .set('Idempotency-Key', randomUUID())
    .send(body)
    .expect(statusWithBody(201));
  return ReportCreated.parse(res.body).report_id;
}
const hide = (who: Who, reportId: string, reason_code = 'copyright') =>
  adminPost(who, `/reports/${reportId}/decision`, {
    action: 'hide',
    reason_code,
    note: STAFF_NOTE,
  }).expect(statusWithBody(200));
const fileState = async (id: string) =>
  (
    await h.db.sql<{ moderation_status: string }[]>`
      SELECT moderation_status::text AS moderation_status FROM files WHERE id = ${id}`
  )[0]!.moderation_status;

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 1 });
  k = conversationKit(h, '9886');
  storage = h.app.get<Storage>(STORAGE);
  // The worker's own code, by path: it is not part of the API type program.
  const at = '../../worker/src';
  const load = async (path: string) =>
    (await import(/* @vite-ignore */ `${at}/${path}`)) as Partial<WorkerParts>;
  worker = {
    ...(await load('media/process-file')),
    ...(await load('content/removal-purge')),
    ...(await load('content/removal-restore').catch(() => ({}))),
  } as WorkerParts;
  for (const [who, role] of [
    ['ops', 'ops'],
    ['ops2', 'ops'],
    ['support', 'support'],
  ] as const) {
    const email = `appeals-${who}@tatva.test`;
    cookies[who] = await staffSession(h, email, role);
    const [s] = await h.db.sql<{ id: string }[]>`SELECT id FROM staff WHERE email = ${email}`;
    staffIds[who] = s!.id;
  }
  await h.db.sql`UPDATE settings SET value = '{"enabled":true}' WHERE key = 'features.canvas'`;
  await h.db
    .sql`UPDATE settings SET value = value || '{"thin_supply_min_per_room":0}' WHERE key = 'ideas.feed'`;
  await h.db.sql`UPDATE settings SET value = '{"mode":"stream","legacy_302_for":[]}'
                  WHERE key = 'media.public_delivery'`;
  pro = await k.verifiedPro('Meera Shah');
  asha = await k.homeowner('Asha Canary', 'homeowner');
});
beforeEach(async () => {
  await h.valkey.flushdb();
  await flags(true);
});
afterAll(async () => {
  await h?.close();
});

describe('while mvx_moderation_appeals is off', () => {
  it('answers 404 on every route, records nothing and keeps no fingerprint of a hide', async () => {
    await flags(false);
    const id = randomUUID();
    await request(k.server()).get('/api/v1/me/removals').set(bearer(pro.token)).expect(404);
    await appeal(pro, id).expect(404);
    // The switch answers before the body or the query is read.
    await appeal(pro, id, '').expect(404);
    await adminGet('ops', '/appeals').expect(404);
    // Before the access reason is asked for.
    await adminGet('ops', `/appeals/${id}`).expect(404);
    await adminGet('ops', '/moderation-queue?kind=nonsense').expect(404);
    await decideAppeal('ops', id, 'upheld').expect(404);

    const p = await published(pro, [await picture(), await picture()], 'Off project');
    const reportId = await fileReport(asha, {
      target_type: 'portfolio_image',
      target_id: p.images[0]!.id,
      reason: 'fake',
    });
    await hide('ops', reportId, 'fake');
    const caseId = await removal('ops', {
      target_kind: 'file',
      target_id: p.images[1]!.fileId,
      kind: 'other',
    });
    const [state] = await h.db.sql<{ fp: number; snap: unknown }[]>`
      SELECT (SELECT count(*)::int FROM removed_fingerprints WHERE report_id = ${reportId}) AS fp,
             (SELECT restore_snapshot FROM removal_requests WHERE id = ${caseId}) AS snap`;
    expect(state).toEqual({ fp: 0, snap: null });

    // Switched on later, that removal can be appealed but never pretends to come back.
    await flags(true);
    await appeal(pro, caseId).expect(statusWithBody(200));
    const a = await appealOf('ops2', caseId);
    const refused = await decideAppeal('ops2', a.id, 'overturned').expect(409);
    expect(codeOf(refused.body)).toBe('APPEAL_RESTORE_UNAVAILABLE');
    expect(refused.body.error.details).toMatchObject({ reason: 'state_not_recorded' });
    expect((await appealOf('ops2', caseId)).outcome).toBeNull();
  });
});

describe('a removed project (FR-7, AC-5, AC-7)', () => {
  let p: Published;
  let caseId: string;
  let heldFile: string;

  beforeAll(async () => {
    await flags(true);
    const pics = [await picture(), await picture(), await picture()];
    p = await published(pro, pics, 'Teak bedroom');
    // One photo was already taken down by staff for its own reason: it must stay down.
    heldFile = p.images[2]!.fileId;
    await h.db.sql`UPDATE files SET moderation_status = 'removed' WHERE id = ${heldFile}`;
    expect(await isPublic(p.images[0]!)).toBe(true);
    caseId = await removal('ops', {
      target_kind: 'portfolio_project',
      target_id: p.id,
      kind: 'rights_holder',
      reference: REFERENCE,
    });
    await h.db.sql`UPDATE removal_requests SET claimant_name = ${CLAIMANT.name},
                          claimant_email = ${CLAIMANT.email} WHERE id = ${caseId}`;
    await purge(
      caseId,
      p.images.map((i) => i.fileId),
    );
    expect(await isPublic(p.images[0]!)).toBe(false);
  });

  it('shows the owner the decision in plain words, and a stranger nothing', async () => {
    const { list, raw } = await mine(pro);
    expect(list.find((r) => r.id === caseId)).toMatchObject({
      content: 'project',
      title: 'Teak bedroom',
      reason: 'We removed it after a complaint about who owns it.',
      can_appeal: true,
      appeal: null,
    });
    for (const secret of [CLAIMANT.name, CLAIMANT.email, REFERENCE, STAFF_NOTE, 'rights_holder']) {
      expect(raw).not.toContain(secret);
    }
    expect((await mine(asha)).list).toEqual([]);
  });

  it('takes one appeal, from the owner only', async () => {
    expect(codeOf((await appeal(asha, caseId).expect(404)).body)).toBe('NOT_FOUND');
    expect(codeOf((await appeal(pro, randomUUID()).expect(404)).body)).toBe('NOT_FOUND');
    await appeal(pro, caseId, '   ').expect(400);
    await appeal(pro, caseId, 'x'.repeat(1001)).expect(400);
    const res = await appeal(pro, caseId).expect(statusWithBody(200));
    expect(AppealRequested.parse(res.body)).toMatchObject({ removal_id: caseId });
    expect(codeOf((await appeal(pro, caseId).expect(409)).body)).toBe('APPEAL_EXISTS');
    expect((await mine(pro)).list.find((r) => r.id === caseId)).toMatchObject({
      can_appeal: false,
      appeal: { state: 'requested', decided_at: null },
    });
  });

  it('refuses the staff member who decided, and Support', async () => {
    const seen = await appealOf('ops', caseId);
    expect(seen).toMatchObject({
      kind: 'removal',
      target_type: 'portfolio_project',
      original_staff: { id: staffIds.ops },
      can_decide: false,
      outcome: null,
    });
    const same = await decideAppeal('ops', seen.id, 'overturned').expect(403);
    expect(codeOf(same.body)).toBe('APPEAL_SAME_STAFF');
    const support = await decideAppeal('support', seen.id, 'upheld').expect(403);
    expect(codeOf(support.body)).toBe('STAFF_ROLE_REQUIRED');
    expect((await appealOf('ops2', caseId)).can_decide).toBe(true);
  });

  it('holds a re-upload while the removal stands', async () => {
    const [f] = await h.db.sql<{ n: number }[]>`
      SELECT count(*)::int AS n FROM removed_fingerprints WHERE removal_request_id = ${caseId}`;
    expect(f!.n).toBe(3);
  });

  it('overturned by someone else: the photos are public again, and only those that were', async () => {
    const a = await appealOf('ops2', caseId);
    const res = await decideAppeal('ops2', a.id, 'overturned').expect(statusWithBody(200));
    expect(AdminAppealDecisionResult.parse(res.body)).toEqual({
      id: a.id,
      outcome: 'overturned',
      content_state: 'restoring',
    });
    const job = await h.app.get<Queue>(MEDIA_JOBS).getJob(removalRestoreJobId(caseId));
    expect(job?.name).toBe(REMOVAL_RESTORE_JOB);
    // Not before the copies exist again.
    expect(await isPublic(p.images[0]!)).toBe(false);
    await restore(caseId);
    expect(await isPublic(p.images[0]!)).toBe(true);
    expect(await isPublic(p.images[1]!)).toBe(true);
    expect(await isPublic(p.images[2]!)).toBe(false);
    expect(await fileState(heldFile)).toBe('removed');
    // A purge job that arrives late takes nothing away again.
    await purge(
      caseId,
      p.images.map((i) => i.fileId),
    );
    expect(await isPublic(p.images[0]!)).toBe(true);
    const [fp] = await h.db.sql<{ n: number }[]>`
      SELECT count(*)::int AS n FROM removed_fingerprints WHERE removal_request_id = ${caseId}`;
    expect(fp!.n).toBe(0);
  });

  it('tells the owner, audits the decision, and cannot be decided twice', async () => {
    const [n] = await h.db.sql<{ title: string; body: string }[]>`
      SELECT title, body FROM notifications WHERE user_id = ${pro.userId} AND event_code = 'NTF-66'
       ORDER BY created_at DESC LIMIT 1`;
    expect(n!.title).toBe('We looked at your appeal and changed our decision.');
    expect(n!.body).toContain('project');
    const a = await appealOf('ops2', caseId);
    const [audit] = await h.db.sql<{ actor_id: string; reason: string }[]>`
      SELECT actor_id, reason FROM audit_log WHERE action = 'appeal.decide' AND entity_id = ${a.id}`;
    expect(audit).toEqual({ actor_id: staffIds.ops2, reason: 'Checked again for the appeal' });
    expect(codeOf((await decideAppeal('ops2', a.id, 'upheld').expect(409)).body)).toBe(
      'APPEAL_DECIDED',
    );
    expect((await mine(pro)).list.find((r) => r.id === caseId)).toMatchObject({
      can_appeal: false,
      appeal: { state: 'overturned' },
    });
  });
});

describe('a removed photo', () => {
  it('upheld: it stays down', async () => {
    const p = await published(pro, [await picture()], 'Stone hall');
    const caseId = await removal('ops', {
      target_kind: 'file',
      target_id: p.images[0]!.fileId,
      kind: 'ncii',
    });
    await appeal(pro, caseId).expect(statusWithBody(200));
    const a = await appealOf('ops2', caseId);
    const res = await decideAppeal('ops2', a.id, 'upheld').expect(statusWithBody(200));
    expect(res.body).toMatchObject({ outcome: 'upheld', content_state: 'hidden' });
    await restore(caseId);
    expect(await isPublic(p.images[0]!)).toBe(false);
    expect(await fileState(p.images[0]!.fileId)).toBe('removed');
  });

  it('a re-upload is held after the removal and free after it is overturned (FR-8)', async () => {
    const bytes = await picture();
    const p = await published(pro, [bytes, await picture()], 'Oak study');
    const caseId = await removal('ops', {
      target_kind: 'file',
      target_id: p.images[0]!.fileId,
      kind: 'other',
    });
    await purge(caseId, [p.images[0]!.fileId]);
    expect(await fileState(await photoFile(pro.token, bytes))).toBe('flagged');
    await appeal(pro, caseId).expect(statusWithBody(200));
    await decideAppeal('ops2', (await appealOf('ops2', caseId)).id, 'overturned').expect(
      statusWithBody(200),
    );
    await restore(caseId);
    expect(await isPublic(p.images[0]!)).toBe(true);
    const [cover] = await h.db.sql<{ cover_image_id: string | null }[]>`
      SELECT cover_image_id FROM portfolio_projects WHERE id = ${p.id}`;
    expect(cover!.cover_image_id === null || cover!.cover_image_id === p.images[0]!.id).toBe(true);
    expect(await fileState(await photoFile(pro.token, bytes))).toBe('approved');
  });

  it('an overturn asked for while a second removal covers the photo never makes it public', async () => {
    const p = await published(pro, [await picture(), await picture()], 'Covered twice');
    const photo = p.images[0]!;
    const target = { target_kind: 'file', target_id: photo.fileId };
    const first = await removal('ops', { ...target, kind: 'other' });
    const second = await removal('ops', { ...target, kind: 'rights_holder' });
    await appeal(pro, first).expect(statusWithBody(200));
    const res = await decideAppeal('ops2', (await appealOf('ops2', first)).id, 'overturned');
    // Whatever was answered, run what the worker would: no copy was purged, so only the decision
    // keeps the photo down.
    await restore(first);
    expect(await isPublic(photo)).toBe(false);
    expect(await fileState(photo.fileId)).toBe('removed');
    expect(res.status).toBe(409);
    const [fp] = await h.db.sql<{ n: number }[]>`
      SELECT count(*)::int AS n FROM removed_fingerprints
       WHERE removal_request_id IN (${first}, ${second})`;
    expect(fp!.n).toBe(2);
  });

  it('refuses to overturn while another removal of it stands, or the original photo is gone', async () => {
    const p = await published(pro, [await picture()], 'Two cases');
    const file = p.images[0]!.fileId;
    const first = await removal('ops', { target_kind: 'file', target_id: file, kind: 'other' });
    const second = await removal('ops', { target_kind: 'file', target_id: file, kind: 'ncii' });
    await appeal(pro, first).expect(statusWithBody(200));
    const a = await appealOf('ops2', first);
    const refused = await decideAppeal('ops2', a.id, 'overturned').expect(409);
    expect(refused.body.error.details).toMatchObject({ reason: 'other_decision_stands' });
    await h.db
      .sql`UPDATE removal_requests SET appeal_state = 'overturned', restored_at = now() WHERE id = ${second}`;
    const [v] = await h.db.sql<{ original: string }[]>`
      SELECT variants->>'original' AS original FROM files WHERE id = ${file}`;
    await storage.remove(v!.original);
    const gone = await decideAppeal('ops2', a.id, 'overturned').expect(409);
    expect(gone.body.error.details).toMatchObject({ reason: 'content_gone' });
    expect(await fileState(file)).toBe('removed');
  });

  it('refuses any decision when nobody knows who decided first', async () => {
    const p = await published(pro, [await picture()], 'Unknown decider');
    await h.db
      .sql`UPDATE files SET moderation_status = 'removed' WHERE id = ${p.images[0]!.fileId}`;
    const [row] = await h.db.sql<{ id: string }[]>`
      INSERT INTO removal_requests (target_kind, target_id, kind, received_at, due_at, status,
                                    acknowledged_at, resolved_at, resolution)
      VALUES ('file', ${p.images[0]!.fileId}, 'other', now() - interval '2 hours', now(),
              'resolved', now(), now(), 'removed') RETURNING id`;
    await appeal(pro, row!.id).expect(statusWithBody(200));
    const a = await appealOf('ops2', row!.id);
    expect(a).toMatchObject({ original_staff: null, can_decide: false });
    for (const outcome of ['upheld', 'overturned'] as const) {
      const res = await decideAppeal('ops2', a.id, outcome).expect(409);
      expect(codeOf(res.body)).toBe('APPEAL_ORIGINAL_STAFF_UNKNOWN');
    }
  });

  it('leaves out what the owner asked for, and what was not removed', async () => {
    const p = await published(pro, [await picture(), await picture()], 'Own request');
    const own = await removal('ops', {
      target_kind: 'file',
      target_id: p.images[0]!.fileId,
      kind: 'owner_withdrawal',
    });
    const rejected = await removal(
      'ops',
      { target_kind: 'file', target_id: p.images[1]!.fileId, kind: 'other' },
      'rejected_with_reason',
    );
    const ids = (await mine(pro)).list.map((r) => r.id);
    expect(ids).not.toContain(own);
    expect(ids).not.toContain(rejected);
    await appeal(pro, own).expect(404);
    await appeal(pro, rejected).expect(404);
  });
});

describe('the member words behind an appeal (staff)', () => {
  const WORDS = 'canary-member-appeal-words-83';
  const COUNTER = 'canary-counter-notice-words-42';
  let caseId: string;
  let appealId: string;
  const readCase = (who: Who, id = appealId, reason: string | null = 'Deciding this appeal') => {
    const req = adminGet(who, `/appeals/${id}`);
    return reason === null ? req : req.set('X-Access-Reason', encodeURIComponent(reason));
  };
  const reads = () => h.db.sql<{ actor_id: string; reason: string; row: string }[]>`
    SELECT actor_id, reason, audit_log::text AS row FROM audit_log
     WHERE action = 'appeal.read_private' AND entity_id = ${appealId}`;

  beforeAll(async () => {
    await flags(true);
    const p = await published(pro, [await picture()], 'Private words');
    caseId = await removal('ops', {
      target_kind: 'file',
      target_id: p.images[0]!.fileId,
      kind: 'rights_holder',
    });
    await h.db.sql`UPDATE removal_requests SET counter_notice_at = now(),
                          counter_notice_text = ${COUNTER}, counter_notice_by = ${pro.userId}
                    WHERE id = ${caseId}`;
    await appeal(pro, caseId, WORDS).expect(statusWithBody(200));
    const listed = (await adminGet('ops2', '/appeals').expect(200)).body as {
      data: { id: string; case_id: string }[];
    };
    appealId = listed.data.find((a) => a.case_id === caseId)!.id;
  });

  it('are never in the list', async () => {
    for (const who of ['ops', 'support'] as const) {
      const raw = JSON.stringify((await adminGet(who, '/appeals').expect(200)).body);
      expect(raw).toContain(caseId);
      expect(raw).not.toContain(WORDS);
      expect(raw).not.toContain(COUNTER);
    }
  });

  it('need an access reason, and a role that may decide', async () => {
    expect(codeOf((await readCase('ops2', appealId, null).expect(400)).body)).toBe(
      'VALIDATION_FAILED',
    );
    expect(codeOf((await readCase('ops2', appealId, ' ').expect(400)).body)).toBe(
      'REASON_REQUIRED',
    );
    expect(codeOf((await readCase('support').expect(403)).body)).toBe('STAFF_ROLE_REQUIRED');
    await readCase('ops2', randomUUID()).expect(404);
    expect(await reads()).toEqual([]);
  });

  it('are read with one audit row that does not repeat them', async () => {
    const res = await readCase('ops2').expect(statusWithBody(200));
    expect(res.headers['cache-control']).toBe('no-store');
    expect(AdminAppealCase.parse(res.body)).toMatchObject({
      id: appealId,
      case_id: caseId,
      reason: WORDS,
      counter_notice: { text: COUNTER },
    });
    const rows = await reads();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ actor_id: staffIds.ops2, reason: 'Deciding this appeal' });
    expect(rows[0]!.row).not.toContain(WORDS);
    expect(rows[0]!.row).not.toContain(COUNTER);
  });
});

describe('a hide decided on a report', () => {
  it('is listed once without the reporter, and comes back with its fingerprint released', async () => {
    const bytes = await picture();
    const p = await published(pro, [bytes, await picture()], 'Walnut kitchen');
    const ravi = await k.homeowner('Ravi Canary', 'homeowner');
    const target = { target_type: 'portfolio_image', target_id: p.images[0]!.id };
    const first = await fileReport(asha, { ...target, reason: 'other', note: REPORTER_NOTE });
    const sibling = await fileReport(ravi, { ...target, reason: 'fake' });
    await hide('ops', first);
    expect(await isPublic(p.images[0]!)).toBe(false);
    expect(await fileState(await photoFile(pro.token, bytes))).toBe('flagged');

    const { list, raw } = await mine(pro);
    expect(list.filter((r) => r.id === first || r.id === sibling)).toEqual([
      expect.objectContaining({
        id: first,
        content: 'photo',
        reason: 'We hid it because of a copyright complaint.',
        can_appeal: true,
      }),
    ]);
    for (const secret of [REPORTER_NOTE, STAFF_NOTE, 'Canary', asha.userId, ravi.userId]) {
      expect(raw).not.toContain(secret);
    }
    // One decision, one appeal: a sibling report is not another way in, nor is the reporter's own.
    await appeal(pro, sibling).expect(404);
    await appeal(asha, first).expect(404);
    const sent = await appeal(pro, first).expect(statusWithBody(200));
    expect(JSON.stringify(sent.body)).not.toContain(asha.userId);
    const a = await appealOf('ops2', first);
    expect(a).toMatchObject({ kind: 'report', original_staff: { id: staffIds.ops } });
    expect(codeOf((await decideAppeal('ops', a.id, 'upheld').expect(403)).body)).toBe(
      'APPEAL_SAME_STAFF',
    );
    const res = await decideAppeal('ops2', a.id, 'overturned').expect(statusWithBody(200));
    expect(res.body).toMatchObject({ content_state: 'restored' });
    expect(await isPublic(p.images[0]!)).toBe(true);
    expect(await fileState(await photoFile(pro.token, bytes))).toBe('approved');
    // The copyright strike goes with the decision.
    const [strike] = await h.db.sql<{ n: number }[]>`
      SELECT count(*)::int AS n FROM moderation_actions
       WHERE action = 'restore' AND target_id = ${p.images[0]!.id} AND staff_id = ${staffIds.ops2}`;
    expect(strike!.n).toBe(1);
  });

  it('a hidden photo question or answer: its author may appeal, and only it comes back (PT-09)', async () => {
    await flags(true, { mvx_photo_questions: true });
    const p = await published(pro, [await picture()], 'Teak study');
    const [q] = await h.db.sql<{ id: string }[]>`
      INSERT INTO photo_questions (asker_user_id, professional_id, portfolio_image_id, body, status,
                                   answer_body, answered_at, closed_at, expires_at)
      VALUES (${asha.userId}, ${pro.proId}, ${p.images[0]!.id}, 'Which polish is this?',
              'answered', 'A matt melamine finish.', now(), now(), now() + interval '72 hours')
      RETURNING id`;
    const held = async () =>
      (
        await h.db.sql<{ question: boolean; answer: boolean }[]>`
          SELECT question_hidden_at IS NOT NULL AS question, answer_hidden_at IS NOT NULL AS answer
            FROM photo_questions WHERE id = ${q!.id}`
      )[0];
    for (const [type, author, reporter] of [
      ['photo_question', asha, pro],
      ['photo_answer', pro, asha],
    ] as const) {
      const report = await fileReport(reporter, {
        target_type: type,
        target_id: q!.id,
        reason: 'abuse',
      });
      await hide('ops', report, 'abuse');
      expect(await held()).toEqual({
        question: type === 'photo_question',
        answer: type === 'photo_answer',
      });
      const { list, raw } = await mine(author);
      expect(list.find((r) => r.id === report)).toMatchObject({ content: type, can_appeal: true });
      expect(raw).not.toContain(reporter.userId);
      await appeal(reporter, report).expect(404);
      await appeal(author, report).expect(statusWithBody(200));
      const res = await decideAppeal('ops2', (await appealOf('ops2', report)).id, 'overturned');
      expect(res.body).toMatchObject({ content_state: 'restored' });
      expect(await held()).toEqual({ question: false, answer: false });
      // No portfolio page to open: the notice opens the member's list of decisions.
      const [notice] = await h.db.sql<{ deep_link: string | null }[]>`
        SELECT deep_link FROM notifications WHERE user_id = ${author.userId}
         AND event_code = 'NTF-66' ORDER BY created_at DESC LIMIT 1`;
      expect(notice!.deep_link).toBe('/account/decisions');
    }
  });

  it('an answer hidden twice stays hidden when only the first decision is overturned', async () => {
    await flags(true, { mvx_photo_questions: true });
    const p = await published(pro, [await picture()], 'Oak shelves');
    const kavi = await k.homeowner('Kavi Canary', 'homeowner');
    const [q] = await h.db.sql<{ id: string }[]>`
      INSERT INTO photo_questions (asker_user_id, professional_id, portfolio_image_id, body, status,
                                   answer_body, answered_at, closed_at, expires_at)
      VALUES (${kavi.userId}, ${pro.proId}, ${p.images[0]!.id}, 'Which oak is this?', 'answered',
              'White oak.', now(), now(), now() + interval '72 hours')
      RETURNING id`;
    const target = { target_type: 'photo_answer', target_id: q!.id };
    const first = await fileReport(kavi, { ...target, reason: 'fake' });
    await hide('ops', first, 'fake');
    await appeal(pro, first).expect(statusWithBody(200));
    const second = await fileReport(kavi, { ...target, reason: 'abuse' });
    await hide('ops', second, 'abuse');
    const refused = await decideAppeal('ops2', (await appealOf('ops2', first)).id, 'overturned');
    expect(refused.status).toBe(409);
    expect(refused.body.error.details).toMatchObject({ reason: 'other_decision_stands' });
    const [row] = await h.db.sql<{ held: boolean }[]>`
      SELECT answer_hidden_at IS NOT NULL AS held FROM photo_questions WHERE id = ${q!.id}`;
    expect(row!.held).toBe(true);
  });

  it('a project hidden on a report and then removed: overturning the removal leaves the hide', async () => {
    const p = await published(pro, [await picture()], 'Removed and hidden');
    const [r] = await h.db.sql<{ id: string }[]>`
      INSERT INTO reports (reporter_user_id, target_type, target_id, subject_user_id, reason)
      VALUES (${asha.userId}, 'portfolio_project', ${p.id}, ${pro.userId}, 'fake') RETURNING id`;
    await hide('ops', r!.id, 'fake');
    const caseId = await removal('ops', {
      target_kind: 'portfolio_project',
      target_id: p.id,
      kind: 'other',
    });
    await purge(caseId, [p.images[0]!.fileId]);
    await appeal(pro, caseId).expect(statusWithBody(200));
    const res = await decideAppeal('ops2', (await appealOf('ops2', caseId)).id, 'overturned');
    expect(res.status).toBe(200);
    await restore(caseId);
    expect(await fileState(p.images[0]!.fileId)).toBe('approved');
    expect(await isPublic(p.images[0]!)).toBe(false);
  });

  it('a photo put back never comes back while its project was removed meanwhile', async () => {
    const p = await published(pro, [await picture(), await picture()], 'Project removed later');
    const photo = p.images[0]!;
    const caseId = await removal('ops', {
      target_kind: 'file',
      target_id: photo.fileId,
      kind: 'other',
    });
    await purge(caseId, [photo.fileId]);
    await appeal(pro, caseId).expect(statusWithBody(200));
    await decideAppeal('ops2', (await appealOf('ops2', caseId)).id, 'overturned').expect(200);
    await removal('ops', { target_kind: 'portfolio_project', target_id: p.id, kind: 'other' });
    await restore(caseId);
    expect(await fileState(photo.fileId)).toBe('removed');
  });

  it('a hidden project upheld stays hidden; restored by staff first, it cannot be appealed', async () => {
    const p = await published(pro, [await picture()], 'Marble bath');
    const r1 = await fileReport(asha, {
      target_type: 'portfolio_project',
      target_id: p.id,
      reason: 'fake',
    });
    await hide('ops', r1, 'fake');
    await appeal(pro, r1).expect(statusWithBody(200));
    await decideAppeal('ops2', (await appealOf('ops2', r1)).id, 'upheld').expect(200);
    expect(await isPublic(p.images[0]!)).toBe(false);

    const q = await published(pro, [await picture()], 'Cane chairs');
    const r2 = await fileReport(asha, {
      target_type: 'portfolio_project',
      target_id: q.id,
      reason: 'fake',
    });
    await hide('ops', r2, 'fake');
    await adminPost('ops', '/moderation/restore', {
      target_type: 'portfolio_project',
      target_id: q.id,
      reason_code: 'no_violation',
      note: STAFF_NOTE,
    }).expect(statusWithBody(200));
    const [fp] = await h.db.sql<{ n: number }[]>`
      SELECT count(*)::int AS n FROM removed_fingerprints WHERE report_id = ${r2}`;
    expect(fp!.n).toBe(0);
    expect((await mine(pro)).list.find((r) => r.id === r2)).toMatchObject({ can_appeal: false });
    expect(codeOf((await appeal(pro, r2).expect(409)).body)).toBe('APPEAL_NOT_POSSIBLE');
  });

  it('says so when the hold is gone but publishing is paused', async () => {
    const p = await published(pro, [await picture()], 'Paused publishing');
    const reportId = await fileReport(asha, {
      target_type: 'portfolio_project',
      target_id: p.id,
      reason: 'fake',
    });
    await hide('ops', reportId, 'fake');
    await h.db
      .sql`UPDATE professionals SET publishing_suspended_at = now() WHERE id = ${pro.proId}`;
    try {
      await appeal(pro, reportId).expect(statusWithBody(200));
      const a = await appealOf('ops2', reportId);
      const res = await decideAppeal('ops2', a.id, 'overturned').expect(statusWithBody(200));
      expect(res.body).toMatchObject({ content_state: 'restored_not_public' });
      const [n] = await h.db.sql<{ body: string }[]>`
        SELECT body FROM notifications WHERE dedupe_key = ${`ntf66:${a.id}`}`;
      expect(n!.body).toContain('not public yet');
    } finally {
      await h.db
        .sql`UPDATE professionals SET publishing_suspended_at = NULL WHERE id = ${pro.proId}`;
    }
  });

  it('never puts a photo back that a removal request also took down', async () => {
    const p = await published(pro, [await picture(), await picture()], 'Both ways');
    const reportId = await fileReport(asha, {
      target_type: 'portfolio_image',
      target_id: p.images[0]!.id,
      reason: 'fake',
    });
    await hide('ops', reportId, 'fake');
    await removal('ops', { target_kind: 'file', target_id: p.images[0]!.fileId, kind: 'other' });
    await appeal(pro, reportId).expect(statusWithBody(200));
    const res = await decideAppeal('ops2', (await appealOf('ops2', reportId)).id, 'overturned');
    expect(res.status).toBe(409);
    expect(res.body.error.details).toMatchObject({ reason: 'other_decision_stands' });
    expect(await fileState(p.images[0]!.fileId)).toBe('removed');
  });

  it('both decisions overturned: the hide waits until the worker has made the copies again', async () => {
    const p = await published(pro, [await picture(), await picture()], 'Both overturned');
    const photo = p.images[0]!;
    const reportId = await fileReport(asha, {
      target_type: 'portfolio_image',
      target_id: photo.id,
      reason: 'fake',
    });
    await hide('ops', reportId, 'fake');
    const caseId = await removal('ops', {
      target_kind: 'file',
      target_id: photo.fileId,
      kind: 'other',
    });
    await purge(caseId, [photo.fileId]);
    await appeal(pro, reportId).expect(statusWithBody(200));
    await appeal(pro, caseId).expect(statusWithBody(200));
    const overturn = async (id: string) =>
      decideAppeal('ops2', (await appealOf('ops2', id)).id, 'overturned');
    expect((await overturn(caseId)).body).toMatchObject({ content_state: 'restoring' });
    const early = await overturn(reportId);
    expect(early.status).toBe(409);
    expect(early.body.error.details).toMatchObject({ reason: 'other_decision_stands' });
    await restore(caseId);
    // The removal is undone, but the hide still stands.
    expect(await isPublic(photo)).toBe(false);
    expect((await overturn(reportId)).body).toMatchObject({ content_state: 'restored' });
    expect(await isPublic(photo)).toBe(true);
  });
});

describe('a removed board', () => {
  it('overturned: exactly the shares the removal ended are live again', async () => {
    const conv = await k.enquire(asha.token, pro.proId);
    const [b] = await h.db.sql<{ id: string }[]>`
      INSERT INTO boards (owner_user_id, name) VALUES (${asha.userId}, 'Asha ideas') RETURNING id`;
    const [live] = await h.db.sql<{ id: string }[]>`
      INSERT INTO board_shares (board_id, kind, conversation_id, created_by)
      VALUES (${b!.id}, 'conversation', ${conv.conversation.id}, ${asha.userId}) RETURNING id`;
    const [ended] = await h.db.sql<{ id: string }[]>`
      INSERT INTO board_shares (board_id, kind, token_hash, created_by, revoked_at)
      VALUES (${b!.id}, 'link', ${'a'.repeat(64)}, ${asha.userId}, now() - interval '1 day')
      RETURNING id`;
    const caseId = await removal('ops', {
      target_kind: 'board',
      target_id: b!.id,
      kind: 'other',
    });
    await appeal(asha, caseId).expect(statusWithBody(200));
    const res = await decideAppeal('ops2', (await appealOf('ops2', caseId)).id, 'overturned');
    expect(res.body).toMatchObject({ content_state: 'restored' });
    const shares = await h.db.sql<{ id: string; live: boolean }[]>`
      SELECT id, revoked_at IS NULL AS live FROM board_shares WHERE board_id = ${b!.id}`;
    expect(shares.find((s) => s.id === live!.id)!.live).toBe(true);
    expect(shares.find((s) => s.id === ended!.id)!.live).toBe(false);
  });

  it('stays down when overturned while a rights case holds it (PT-10 FR-6)', async () => {
    await flags(true, { mvx_rights_notice: true });
    const conv = await k.enquire(asha.token, pro.proId);
    const [b] = await h.db.sql<{ id: string }[]>`
      INSERT INTO boards (owner_user_id, name) VALUES (${asha.userId}, 'Asha held') RETURNING id`;
    await h.db.sql`
      INSERT INTO board_shares (board_id, kind, conversation_id, created_by)
      VALUES (${b!.id}, 'conversation', ${conv.conversation.id}, ${asha.userId})`;
    const target = { target_kind: 'board', target_id: b!.id };
    const removed = await removal('ops', { ...target, kind: 'other' });
    const open = RemovalRequest.parse(
      (
        await adminPost('ops', '/removal-requests', { ...target, kind: 'rights_holder' }).expect(
          statusWithBody(201),
        )
      ).body,
    );
    await adminPost('ops', `/removal-requests/${open.id}/hold`).expect(statusWithBody(200));
    await appeal(asha, removed).expect(statusWithBody(200));
    const res = await decideAppeal('ops2', (await appealOf('ops2', removed)).id, 'overturned');
    expect(res.status).toBe(409);
    expect(res.body.error.details).toMatchObject({ reason: 'other_decision_stands' });
    // The removal still stands, so ending the rights case does not bring it back either. (It also
    // leaves no open case behind for the queue tests below.)
    await adminPost('ops', `/removal-requests/${open.id}/resolve`, {
      resolution: 'withdrawn',
      note: STAFF_NOTE,
    }).expect(statusWithBody(200));
    const live = await h.db.sql`
      SELECT 1 FROM board_shares WHERE board_id = ${b!.id} AND revoked_at IS NULL`;
    expect(live).toHaveLength(0);
  });

  it('never revives a share its owner ended too, or one under a second removal', async () => {
    const conv = await k.enquire(asha.token, pro.proId);
    const [b] = await h.db.sql<{ id: string }[]>`
      INSERT INTO boards (owner_user_id, name) VALUES (${asha.userId}, 'Asha second') RETURNING id`;
    const share = async () =>
      (
        await h.db.sql<{ id: string }[]>`
          INSERT INTO board_shares (board_id, kind, conversation_id, created_by)
          VALUES (${b!.id}, 'conversation', ${conv.conversation.id}, ${asha.userId}) RETURNING id`
      )[0]!.id;
    const live = async () =>
      (
        await h.db.sql<{ n: number }[]>`
          SELECT count(*)::int AS n FROM board_shares WHERE board_id = ${b!.id} AND revoked_at IS NULL`
      )[0]!.n;
    const target = { target_kind: 'board', target_id: b!.id, kind: 'other' };
    await h.db.sql`
      INSERT INTO settings (key, value) VALUES ('features.boards', '{"enabled":true}')
      ON CONFLICT (key) DO UPDATE SET value = excluded.value`;
    await h.valkey.flushdb();
    const mineToo = await share();
    const first = await removal('ops', target);
    await request(k.server())
      .delete(`/api/v1/boards/${b!.id}/shares/${mineToo}`)
      .set(bearer(asha.token))
      .expect(statusWithBody(204));
    await appeal(asha, first).expect(statusWithBody(200));
    await decideAppeal('ops2', (await appealOf('ops2', first)).id, 'overturned').expect(200);
    expect(await live()).toBe(0);

    await share();
    const second = await removal('ops', target);
    await removal('ops', target);
    await appeal(asha, second).expect(statusWithBody(200));
    const res = await decideAppeal('ops2', (await appealOf('ops2', second)).id, 'overturned');
    expect(res.status).toBe(409);
    expect(await live()).toBe(0);
  });
});

describe('GET /admin/moderation-queue (FR-7, FR-9, AC-8)', () => {
  const queue = async (query = '') =>
    ModerationCaseList.parse(
      (await adminGet('support', `/moderation-queue${query}`).expect(statusWithBody(200))).body,
    );
  let reportId: string;
  let rightsId: string;
  let lateId: string;

  beforeAll(async () => {
    await flags(true);
    // Odd values prove that no period is written in the code.
    await h.db.sql`UPDATE settings SET value = '7'::jsonb WHERE key = 'moderation.sla_hours'`;
    await h.db
      .sql`UPDATE settings SET value = '53'::jsonb WHERE key = 'moderation.rights_resolve_hours'`;
    const other = await k.verifiedPro('Dev Anand');
    const p = await published(other, [await picture(), await picture()], 'Queue project');
    reportId = await fileReport(asha, {
      target_type: 'portfolio_project',
      target_id: p.id,
      reason: 'spam',
    });
    const open = async (body: object) =>
      RemovalRequest.parse(
        (await adminPost('ops', '/removal-requests', body).expect(statusWithBody(201))).body,
      ).id;
    lateId = await open({
      target_kind: 'file',
      target_id: p.images[0]!.fileId,
      kind: 'rights_holder',
      received_at: new Date(Date.now() - 90 * 3_600_000).toISOString(),
    });
    rightsId = await open({
      target_kind: 'portfolio_project',
      target_id: p.id,
      kind: 'rights_holder',
    });
  });

  it('lists both kinds, nearest clock first, on clocks from settings', async () => {
    const { data, overdue_count } = await queue('?limit=50');
    const due = data.map((c) => c.due_at);
    expect([...due].sort()).toEqual(due);
    const report = data.find((c) => c.id === reportId)!;
    const rights = data.find((c) => c.id === rightsId)!;
    const hours = (c: { due_at: string; received_at: string }) =>
      (Date.parse(c.due_at) - Date.parse(c.received_at)) / 3_600_000;
    expect(hours(report)).toBe(7);
    expect(hours(rights)).toBe(53);
    expect(data.find((c) => c.id === lateId)!.overdue).toBe(true);
    expect(overdue_count).toBe(data.filter((c) => c.overdue).length);
    expect(JSON.stringify(data)).not.toContain(asha.userId);
  });

  it('counts earlier rights notices on the same member only', async () => {
    const { data } = await queue('?kind=removal&limit=50');
    const count = (id: string) => {
      const c = data.find((x) => x.id === id)!;
      return c.kind === 'removal' ? c.earlier_rights_notices : 'not a removal';
    };
    expect(count(lateId)).toBe(0);
    expect(count(rightsId)).toBe(1);
  });

  it('filters by kind, target, reason and overdue', async () => {
    const all = (await queue('?limit=50')).data;
    const expectOnly = async (query: string, keep: (c: (typeof all)[number]) => boolean) => {
      const got = (await queue(`?limit=50&${query}`)).data.map((c) => c.id);
      expect(got).toEqual(all.filter(keep).map((c) => c.id));
      expect(got.length).toBeGreaterThan(0);
    };
    await expectOnly('kind=report', (c) => c.kind === 'report');
    await expectOnly('kind=removal', (c) => c.kind === 'removal');
    await expectOnly('target_type=file', (c) => c.target_type === 'file');
    await expectOnly('target_type=portfolio_project', (c) => c.target_type === 'portfolio_project');
    await expectOnly('reason=rights_holder', (c) => c.reason === 'rights_holder');
    await expectOnly('reason=spam', (c) => c.reason === 'spam');
    await expectOnly('overdue=true', (c) => c.overdue);
    await expectOnly('overdue=false', (c) => !c.overdue);
    expect((await queue('?target_type=board')).data).toEqual([]);
    await adminGet('ops', '/moderation-queue?reason=nonsense').expect(400);
  });

  it('pages without a gap or a repeat, and binds the cursor to its filters', async () => {
    const all = (await queue('?limit=50')).data.map((c) => c.id);
    expect(all.length).toBeGreaterThanOrEqual(3);
    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const page: ModerationCaseList = await queue(
        `?limit=1${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`,
      );
      seen.push(...page.data.map((c) => c.id));
      cursor = page.next_cursor;
      if (cursor) {
        await adminGet(
          'ops',
          `/moderation-queue?limit=1&kind=report&cursor=${encodeURIComponent(cursor)}`,
        ).expect(400);
      }
    } while (cursor);
    expect(seen).toEqual(all);
  });
});

// PT-10 AC-5 and AC-6 at their stated count: three separate removals of three separate photographs.
describe('three appeal cases', () => {
  it.each([1, 2, 3])(
    'case %i: the same staff member is refused, another decides, and the re-upload is held',
    async (n) => {
      const bytes = await picture();
      const p = await published(pro, [bytes, await picture()], `Appeal case ${n}`);
      const caseId = await removal('ops', {
        target_kind: 'file',
        target_id: p.images[0]!.fileId,
        kind: 'other',
      });
      await purge(caseId, [p.images[0]!.fileId]);
      expect(await fileState(await photoFile(pro.token, bytes))).toBe('flagged');
      await appeal(pro, caseId).expect(statusWithBody(200));
      const seen = await appealOf('ops', caseId);
      const same = await decideAppeal('ops', seen.id, 'overturned').expect(403);
      expect(codeOf(same.body)).toBe('APPEAL_SAME_STAFF');
      await decideAppeal('ops2', seen.id, 'upheld').expect(statusWithBody(200));
      // The removal stands, so the same photograph is still held.
      expect(await fileState(await photoFile(pro.token, bytes))).toBe('flagged');
    },
  );
});

import { randomUUID } from 'node:crypto';
import {
  CanvasCutoutCheck,
  CanvasCutoutStarted,
  CanvasCutoutState,
  CanvasDocument,
  CanvasDocumentFull,
  CanvasOpResult,
  ErrorEnvelope,
  HomeProjectDetail,
} from '@tatva/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, type Harness } from './harness';
import { bearer, memberFactory } from './member';

/**
 * MB-03 cut out on the real AppModule: who may ask and for what, one at a time per picture, the finished
 * picture placed once above the original as an ordinary change, and Cancel. The worker's part is stood
 * in for by the same rows it writes (its own test is apps/worker/test/canvas-cutout.test.ts).
 */
let h: Harness;
let owner: { token: string; userId: string };
let stranger: { token: string; userId: string };
let doc: string;
const server = () => h.app.getHttpServer();
const err = (body: unknown) => ErrorEnvelope.parse(body).error;
const setFlag = (key: string, enabled: boolean) =>
  h.db.sql`UPDATE settings SET value = ${JSON.stringify({ enabled })}::jsonb WHERE key = ${key}`;
const post = (t: string, p: string, b: object = {}, key?: string) => {
  const r = request(server()).post(`/api/v1${p}`).set(bearer(t));
  return (key ? r.set('Idempotency-Key', key) : r).send(b);
};
const get = (t: string, p: string) => request(server()).get(`/api/v1${p}`).set(bearer(t));

async function file(ownerId: string, o: { bytes?: number; wide?: number; png?: boolean } = {}) {
  const f = randomUUID();
  const ext = o.png ? 'png' : 'jpg';
  await h.db.sql`
    INSERT INTO files (id, owner_user_id, purpose, visibility, storage_key, mime, size_bytes, width, height, sha256, scan_status, moderation_status, exif_stripped, upload_completed_at, variants)
    VALUES (${f}, ${ownerId}, 'canvas_asset', 'private', ${`files/${f}/x.${ext}`}, 'image/jpeg', ${o.bytes ?? 10}, ${o.wide ?? 1200}, 900, ${'b'.repeat(64)}, 'clean', 'pending', true, now(),
            ${JSON.stringify({ display: `files/${f}/display.${ext}`, thumb: `files/${f}/thumb.${ext}` })}::jsonb)`;
  return f;
}
const place = async (body: object) =>
  CanvasOpResult.parse(
    (
      await post(owner.token, `/canvas/documents/${doc}/import`, { x: 40, y: 60, ...body }).expect(
        201,
      )
    ).body,
  ).elements[0]!;
const picture = async (o: { bytes?: number; wide?: number } = {}) =>
  place({ source: 'file', file_id: await file(owner.userId, o) });
const ask = (id: string, t = owner.token) =>
  post(t, `/canvas/documents/${doc}/cutout`, { element_id: id });
const check = async (id: string) =>
  CanvasCutoutCheck.parse(
    (await get(owner.token, `/canvas/documents/${doc}/cutout?element_id=${id}`).expect(200)).body,
  );
const state = async (job: string) =>
  CanvasCutoutState.parse((await get(owner.token, `/canvas/cutouts/${job}`).expect(200)).body);
const finish = async (job: string) => {
  const f = await file(owner.userId, { png: true });
  await h.db
    .sql`UPDATE canvas_cutout_jobs SET status = 'done', file_id = ${f}, finished_at = now() WHERE id = ${job}`;
  return f;
};

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 13 });
  const make = memberFactory(h, '97569');
  owner = await make('Asha Rao', 'homeowner');
  stranger = await make('Neha Jain', 'homeowner');
  for (const f of [
    'plan_studio',
    'project_spine',
    'canvas_web',
    'canvas_phone',
    'canvas_interior_tools',
    'mvx_moodboard_editing',
    'mvx_moodboard_imports',
    'mvx_moodboard_cutout',
  ])
    await setFlag(`features.${f}`, true);
  const project = HomeProjectDetail.parse(
    (await post(owner.token, '/home-projects', { name: 'Our flat' }).expect(201)).body,
  ).id;
  doc = CanvasDocument.parse(
    (
      await post(
        owner.token,
        '/canvas/documents',
        { title: 'Living room', home_project_id: project },
        randomUUID(),
      ).expect(201)
    ).body,
  ).id;
});
afterAll(async () => {
  await h?.close();
});

describe('what may be cut out', () => {
  it('their own picture may; too large, still being checked and not a picture may not', async () => {
    expect(await check((await picture()).id)).toEqual({
      allowed: true,
      reason: null,
      job_id: null,
    });

    const big = await picture({ bytes: 9 * 1024 * 1024 });
    expect((await check(big.id)).reason).toBe('too_large');
    expect(err((await ask(big.id).expect(413)).body).details).toMatchObject({
      reason: 'too_large',
    });
    expect((await check((await picture({ wide: 5000 })).id)).reason).toBe('too_large');

    const fresh = await picture();
    await h.db.sql`UPDATE files SET scan_status = 'pending' WHERE id = ${fresh.file_id}`;
    expect((await check(fresh.id)).reason).toBe('checking');
    await ask(fresh.id).expect(422);

    const [finish1] = await h.db.sql<{ id: string }[]>`
      INSERT INTO catalogue_finishes (slug, label, family, tone, swatch_hex)
      VALUES ('mb03-ash', 'Pale ash', 'wood', 'light', '#D8C8B0') RETURNING id`;
    const colour = await place({ source: 'catalogue_finish', finish_id: finish1!.id });
    await ask(colour.id).expect(422);
  });

  it("someone else's picture is refused, with the reason", async () => {
    const theirs = await picture();
    await h.db
      .sql`UPDATE files SET owner_user_id = ${stranger.userId} WHERE id = ${theirs.file_id}`;
    expect(await check(theirs.id)).toMatchObject({ allowed: false, reason: 'not_yours' });
    expect(err((await ask(theirs.id).expect(403)).body).details).toMatchObject({
      reason: 'not_yours',
    });
  });

  it('nobody who cannot edit the moodboard, and nothing while the switch is off', async () => {
    const mine = await picture();
    await ask(mine.id, stranger.token).expect(404);
    const { job_id } = CanvasCutoutStarted.parse((await ask(mine.id).expect(202)).body);
    await get(stranger.token, `/canvas/cutouts/${job_id}`).expect(404);
    await post(stranger.token, `/canvas/cutouts/${job_id}/cancel`).expect(404);
    await setFlag('features.mvx_moodboard_cutout', false);
    expect(err((await ask(mine.id).expect(404)).body).code).toBe('FEATURE_OFF');
    await setFlag('features.mvx_moodboard_cutout', true);
  });
});

describe('making one', () => {
  it('is placed once, above the original, which stays', async () => {
    const mine = await picture();
    const { job_id } = CanvasCutoutStarted.parse((await ask(mine.id).expect(202)).body);
    // Asked twice: the same one.
    expect((await ask(mine.id).expect(202)).body).toEqual({ job_id });
    expect(await state(job_id)).toEqual({ status: 'queued', element_id: null, placed: null });

    const made = await finish(job_id);
    // Left the editor meanwhile: choosing the picture again finds it.
    expect((await check(mine.id)).job_id).toBe(job_id);
    const done = await state(job_id);
    expect(done.status).toBe('done');
    const [cut] = done.placed!.elements;
    expect(cut).toMatchObject({
      id: done.element_id,
      type: 'image',
      file_id: made,
      x: mine.x,
      y: mine.y,
      w: mine.w,
      h: mine.h,
    });
    expect(cut!.z).toBeGreaterThan(mine.z);
    expect(cut!.props.source).toEqual(mine.props.source);

    // Reading again places nothing more, also once it has been taken off.
    expect(await state(job_id)).toEqual({
      status: 'done',
      element_id: done.element_id,
      placed: null,
    });
    const all = CanvasDocumentFull.parse(
      (await get(owner.token, `/canvas/documents/${doc}`).expect(200)).body,
    ).elements;
    expect(all.filter((e) => e.file_id === made)).toHaveLength(1);
    expect(all.some((e) => e.id === mine.id)).toBe(true);
    expect((await check(mine.id)).job_id).toBeNull();

    // It is served as what it is, so it stays see-through.
    const shown = await get(owner.token, `/canvas/documents/${doc}/files/${made}`).expect(302);
    expect(decodeURIComponent(shown.headers.location!)).toContain('image/png');
  });

  it('Cancel stops it, and the picture can be asked for again', async () => {
    const mine = await picture();
    const { job_id } = CanvasCutoutStarted.parse((await ask(mine.id).expect(202)).body);
    const r = await post(owner.token, `/canvas/cutouts/${job_id}/cancel`).expect(200);
    expect(CanvasCutoutState.parse(r.body).status).toBe('cancelled');
    const again = CanvasCutoutStarted.parse((await ask(mine.id).expect(202)).body);
    expect(again.job_id).not.toBe(job_id);
  });
});

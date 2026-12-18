import { SpatialCaptureRecord } from '@tatva/contracts';
import { applyPlanCommand, calibrationFromReference, createBlankPlan } from '@tatva/design';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, type Harness } from './harness';
import { bearer, memberFactory } from './member';

/**
 * PS-02 (FR-4, FR-9, AC-1, AC-5): with `mvx_plan_scale_gate` on, `scaleSet` on
 * `/plans/{id}/spatial-capture` is derived from the scene: true only when every image underlay was
 * calibrated from a typed length. A client sending `scaleSet: true` gets 200 and `false`. Off, the
 * stored answer decides, as before. TEST FIXTURES only.
 */
let h: Harness;
let token: string;
let studioBefore: unknown;
const server = () => h.app.getHttpServer();
const setting = (key: string, value: unknown) =>
  h.db
    .sql`INSERT INTO settings (key, value, description) VALUES (${key}, ${JSON.stringify(value)}::jsonb, 'test')
           ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
const flags = (gate: boolean) =>
  setting('features.flags', { overrides: { spatial_capture: true, mvx_plan_scale_gate: gate } });

const underlay = {
  file_name: 'TEST-plan.png',
  width_px: 1_000,
  height_px: 800,
  mm_per_px: 10,
  calibrated: false,
  opacity: 0.5,
};
const uploaded = () =>
  applyPlanCommand(createBlankPlan('TEST uploaded'), { type: 'set_underlay', underlay });
const calibrated = () => {
  const r = calibrationFromReference({
    mmPerPx: 10,
    a: { x: 0, y: 0 },
    b: { x: 4_000, y: 0 },
    realLengthMm: 3_000,
  });
  if (!r.ok) throw new Error('calibration');
  return applyPlanCommand(uploaded(), { type: 'calibrate_underlay', factor: r.factor });
};
const ticked = {
  scaleSet: true,
  boundariesConfirmed: true,
  roomTypesConfirmed: true,
  entranceConfirmed: true,
};

async function plan(scene: unknown): Promise<string> {
  const res = await request(server()).post('/api/v1/plans').set(bearer(token)).send({ scene });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body.id as string;
}
const put = (id: string) =>
  request(server())
    .put(`/api/v1/plans/${id}/spatial-capture`)
    .set(bearer(token))
    .send({ state: ticked });
const get = (id: string) =>
  request(server()).get(`/api/v1/plans/${id}/spatial-capture`).set(bearer(token));

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 11 });
  const [row] = await h.db.sql<{ value: unknown }[]>`
    SELECT value FROM settings WHERE key = 'features.plan_studio'`;
  studioBefore = row?.value ?? { enabled: false };
  await setting('features.plan_studio', { enabled: true });
  token = (await memberFactory(h, '92300')('TEST Scale', 'homeowner')).token;
});

afterAll(async () => {
  if (h) {
    await setting('features.flags', { overrides: {} });
    await setting('features.plan_studio', studioBefore);
  }
  await h?.close();
});

describe('PS-02 scale gate on spatial capture', () => {
  it('gate on: a ticked box on an uncalibrated image answers 200 with scaleSet false, GET too', async () => {
    await flags(true);
    const id = await plan(uploaded());
    const res = await put(id);
    expect(res.status).toBe(200);
    const body = SpatialCaptureRecord.parse(res.body);
    expect(body.state.scaleSet).toBe(false);
    expect(body.state.boundariesConfirmed).toBe(true);
    expect(SpatialCaptureRecord.parse((await get(id).expect(200)).body).state.scaleSet).toBe(false);
  });

  it('gate on: a calibrated image, and a drawn plan with no image, are scaled', async () => {
    await flags(true);
    for (const scene of [calibrated(), createBlankPlan('TEST drawn')]) {
      const id = await plan(scene);
      expect(SpatialCaptureRecord.parse((await put(id).expect(200)).body).state.scaleSet).toBe(
        true,
      );
    }
  });

  it('gate off: the stored answer decides, as before; the stored row is never rewritten', async () => {
    await flags(true);
    const id = await plan(uploaded());
    await put(id).expect(200);
    await flags(false);
    expect(SpatialCaptureRecord.parse((await get(id).expect(200)).body).state.scaleSet).toBe(true);
    const [row] = await h.db.sql<{ state: { scaleSet: boolean } }[]>`
      SELECT state FROM spatial_captures WHERE plan_id = ${id}`;
    expect(row!.state.scaleSet).toBe(true);
  });
});

import { CLIENT_FEATURE, HEADER, PlanList, SpatialCaptureRecord } from '@tatva/contracts';
import {
  applyPlanCommand,
  BOQ_NOT_SCALED_REASON,
  calibrationFromReference,
  createBlankPlan,
} from '@tatva/design';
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
let member: ReturnType<typeof memberFactory>;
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
  member = memberFactory(h, '92300');
  token = (await member('TEST Scale', 'homeowner')).token;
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

  it('AC-1: 20 of 20 traced plans answer scaleSet false, each with a ticked box', async () => {
    await flags(true);
    // A member may keep 20 plans, so this one starts empty.
    token = (await member('TEST Twenty', 'homeowner')).token;
    for (let i = 0; i < 20; i++) {
      const id = await plan(
        applyPlanCommand(uploaded(), {
          type: 'add_rect_room',
          x_mm: 0,
          y_mm: 0,
          w_mm: 2_500 + i * 130,
          h_mm: 3_000,
          name: 'Room',
          room_type: 'living',
        }),
      );
      expect(SpatialCaptureRecord.parse((await put(id).expect(200)).body).state.scaleSet).toBe(
        false,
      );
    }
  });
});

describe('PS-02 (FR-5): the server lists of a plan never scaled', () => {
  const room = (p: ReturnType<typeof uploaded>) =>
    applyPlanCommand(p, {
      type: 'add_rect_room',
      x_mm: 0,
      y_mm: 0,
      w_mm: 4_000,
      h_mm: 3_000,
      name: 'Living',
      room_type: 'living',
    });
  const read = async (id: string, path: string) => {
    const res = await request(server()).get(`/api/v1/plans/${id}/${path}`).set(bearer(token));
    expect(res.status, path).toBe(200);
    return res;
  };

  it('gate on: no quantity by room, by material, in the CSV or the finish schedule', async () => {
    await flags(true);
    token = (await member('TEST Lists', 'homeowner')).token;
    const id = await plan(room(uploaded()));
    expect((await read(id, 'boq')).body.rooms[0]).toMatchObject({
      status: 'failed',
      reason: BOQ_NOT_SCALED_REASON,
      lines: [],
    });
    expect(JSON.stringify((await read(id, 'boq?group=material')).body)).toContain(
      BOQ_NOT_SCALED_REASON,
    );
    const csv = (await read(id, 'boq.csv')).text;
    expect(csv).not.toMatch(/,12(\.0+)?,/);
    const schedule = JSON.stringify((await read(id, 'versions/1/finish-schedule')).body);
    expect(schedule).toContain(BOQ_NOT_SCALED_REASON);
  });

  it('gate on: the check report and a shared link carry no size', async () => {
    await flags(true);
    token = (await member('TEST Told', 'homeowner')).token;
    const id = await plan(room(uploaded()));
    const size = /\d[\d,.]*\s?(?:mm|m²|sq ?ft)/;
    const report = (await read(id, 'report')).body;
    expect(report.light_air).toEqual([]);
    expect(JSON.stringify(report.sections)).not.toMatch(size);
    const share = await request(server())
      .post(`/api/v1/plans/${id}/shares`)
      .set(bearer(token))
      .send({ expiry: '7_days' });
    expect(share.status, JSON.stringify(share.body)).toBe(201);
    const link = share.body.token as string;
    const shared = await request(server()).get(`/api/v1/plans/shared/${link}`).expect(200);
    expect(shared.body.findings.length).toBeGreaterThan(0);
    expect(JSON.stringify(shared.body.findings)).not.toMatch(size);
  });

  it('PS-05: the list says whether a plan is to scale, only to a client that reads it', async () => {
    token = (await member('TEST Cards', 'homeowner')).token;
    const traced = await plan(room(uploaded()));
    const drawn = await plan(room(createBlankPlan('TEST drawn')));
    const list = async (features?: string) => {
      const req = request(server()).get('/api/v1/plans').set(bearer(token));
      if (features) void req.set(HEADER.clientFeatures, features);
      return PlanList.parse((await req.expect(200)).body).items;
    };
    const told = new Map((await list(CLIENT_FEATURE.planLabel)).map((p) => [p.id, p.scale_known]));
    expect([told.get(traced), told.get(drawn)]).toEqual([false, true]);
    for (const p of await list()) expect(p).not.toHaveProperty('scale_known');
  });

  it('gate off, or once scaled: the quantities are there', async () => {
    await flags(false);
    const off = await plan(room(uploaded()));
    expect((await read(off, 'boq')).body.rooms[0].status).toBe('measured');
    await flags(true);
    const on = await plan(room(calibrated()));
    expect((await read(on, 'boq')).body.rooms[0].status).toBe('measured');
  });
});

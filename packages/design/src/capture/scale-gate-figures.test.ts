import { describe, expect, it } from 'vitest';
import type { PlanScene } from '@tatva/contracts';
import { planBoq, BOQ_NOT_SCALED_REASON } from '../plan/boq';
import { applyPlanCommand } from '../plan/commands';
import { planDxf } from '../plan/dxf';
import { estimateView } from '../plan/estimate-view';
import { finishSchedule, materialBoq } from '../plan/finish-schedule';
import { planIfc } from '../plan/ifc';
import { createBlankPlan, isUnscaled } from '../plan/model';
import { planQuantities, planQuantitiesWholeHome, planSvg } from '../plan/outputs';
import { checksView } from '../plan/checks-view';
import { explainRoom } from '../plan/explain';
import { findingsShown, statusLadder, validatePlan } from '../plan/validate';
import { scaleKnown } from './confirm';

/**
 * PS-02 (FR-5, AC-2): a plan traced over a picture whose scale was never set gives no length and
 * no area in any list, drawing or file, on this floor or summed for the home. TEST FIXTURES.
 */
const underlay = {
  file_name: 'plan.png',
  width_px: 1_000,
  height_px: 800,
  mm_per_px: 10,
  calibrated: false,
  opacity: 0.5,
};
const AT = '2026-12-23T00:00:00.000Z';

function traced(source: 'ai_estimate' | 'extracted' = 'ai_estimate', k = 1): PlanScene {
  let p = applyPlanCommand(createBlankPlan('Traced'), { type: 'set_underlay', underlay });
  const at: [number, number][] = [
    [0, 0],
    [4_000 * k, 0],
    [4_000 * k, 3_000 * k],
    [0, 3_000 * k],
  ];
  at.forEach(([x, y], i) => {
    const [bx, by] = at[(i + 1) % 4]!;
    p = applyPlanCommand(p, { type: 'add_wall', a: { x, y }, b: { x: bx, y: by }, source });
  });
  return p;
}
/** The four walls close, so the plan names the room itself. */
const plan = traced();
/** A figure with a unit, or a bare drawing dimension such as "4115 est.". */
const FIGURE = /\d[\d,.]*\s*(?:mm|m²|m2|sq ft|est\.)/;
const texts = (svg: string) => [...svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((m) => m[1]!);
const dxfTexts = (dxf: string) => {
  const l = dxf.split('\n');
  const out: string[] = [];
  for (let i = 0; i + 1 < l.length; i += 2) if (l[i] === '1') out.push(l[i + 1]!);
  return out;
};

describe('an unscaled plan gives no figure (PS-02 FR-5)', () => {
  it('the fixture is unscaled and has a closed room', () => {
    expect(scaleKnown(plan)).toBe(false);
    expect(planBoq(plan, { generated_at: AT }).rooms.map((r) => r.status)).toEqual(['measured']);
  });

  it('bill of quantities, finishes and estimate: no size, the reason said, counts kept', () => {
    const boq = planBoq(plan, { generated_at: AT, scaleGate: true });
    expect(boq.rooms).toMatchObject([
      { status: 'failed', reason: BOQ_NOT_SCALED_REASON, lines: [] },
    ]);
    expect(boq.home_lines.filter((l) => l.unit !== 'nos')).toEqual([]);
    expect(boq.notes.join(' ')).toContain('scale of the plan picture was never set');
    const est = estimateView(plan, null, { scaleGate: true });
    expect([...est.building, ...est.interior].flatMap((g) => g.lines)).toEqual([]);
    expect(est.unmeasured).toEqual([{ room: 'Room 1', reason: BOQ_NOT_SCALED_REASON }]);
    const opts = { generated_at: AT, scaleGate: true };
    expect(finishSchedule(plan, opts).rooms).toMatchObject([
      { status: 'failed', reason: BOQ_NOT_SCALED_REASON, surfaces: [] },
    ]);
    expect(materialBoq(plan, opts)).toMatchObject({
      lines: [],
      not_measured: [{ reason: BOQ_NOT_SCALED_REASON }],
    });
  });

  it('quantities: every length and area is unavailable, for the floor and the home', () => {
    for (const lines of [
      planQuantities(plan, undefined, null, { scaleGate: true }),
      planQuantitiesWholeHome(plan, { scaleGate: true }),
    ]) {
      const sized = lines.filter((l) => l.unit !== 'nos');
      expect(sized.length).toBeGreaterThan(5);
      expect(sized.every((l) => l.quantity === 0 && /Not scaled/.test(l.unavailable ?? ''))).toBe(
        true,
      );
    }
  });

  it('SVG, DXF and IFC print "not scaled" and no figure; scaled again, the sizes return', () => {
    const svg = texts(planSvg(plan, { title: true, scaleGate: true }));
    expect(svg).toContain('not scaled');
    expect(svg.filter((t) => FIGURE.test(t))).toEqual([]);
    const dxf = dxfTexts(planDxf(plan, null, { scaleGate: true, runningDims: true }));
    expect(dxf).toContain('not scaled');
    expect(dxf.filter((t) => FIGURE.test(t) || /^\d{3,}$/.test(t))).toEqual([]);
    expect(dxf.some((t) => t.startsWith('Not to scale'))).toBe(true);
    const ifc = planIfc(plan, { generated_at: AT, scaleGate: true });
    expect(ifc).not.toContain('NetFloorArea');
    expect(ifc).toContain('Sizes not measured: scale not set.');

    const set = applyPlanCommand(plan, { type: 'calibrate_underlay', factor: 0.75 });
    expect(texts(planSvg(set, { scaleGate: true })).some((t) => FIGURE.test(t))).toBe(true);
    expect(planBoq(set, { generated_at: AT, scaleGate: true }).rooms[0]!.status).toBe('measured');
  });

  it('a size not taken on the centre line says which face, on the SVG and the DXF (AC-8)', () => {
    const set = applyPlanCommand(plan, { type: 'calibrate_underlay', factor: 0.75 });
    const overall = texts(planSvg(set, { scaleGate: true })).filter((t) => / mm\b/.test(t));
    expect(overall.length).toBeGreaterThanOrEqual(2);
    expect(overall.filter((t) => !/ mm (outside|inside)( est\.)?$/.test(t))).toEqual([]);
    const dxf = dxfTexts(planDxf(set, null, { scaleGate: true, runningDims: true }));
    expect(dxf.filter((t) => /^\d+ outside( est\.)?$/.test(t)).length).toBeGreaterThanOrEqual(2);
    expect(dxf.some((t) => /^\d+ inside( est\.)?$/.test(t))).toBe(true);
    const off = dxfTexts(planDxf(set, null, { runningDims: true })).join(' ');
    expect(off).not.toMatch(/\d (inside|outside)\b/);
  });

  it('without the switch every output is what it was', () => {
    expect(planSvg(plan, { scaleGate: false })).toBe(planSvg(plan));
    expect(texts(planSvg(plan)).some((t) => FIGURE.test(t))).toBe(true);
    expect(planDxf(plan, null, { scaleGate: false })).toBe(planDxf(plan));
  });

  it('checks and room answers say what to do, never a size; severity and rule stay', () => {
    const small = traced('ai_estimate', 0.4);
    const unscaled = applyPlanCommand(small, {
      type: 'update_room',
      id: small.rooms[0]!.id,
      room_type: 'bedroom',
    } as never);
    const raw = validatePlan(unscaled, undefined, { extended: true });
    expect(raw.some((f) => FIGURE.test(f.message))).toBe(true);
    const shown = findingsShown(unscaled, raw, true);
    expect(shown.filter((f) => FIGURE.test(f.message))).toEqual([]);
    expect(shown.map((f) => [f.rule_id, f.severity, f.element_ids])).toEqual(
      raw.map((f) => [f.rule_id, f.severity, f.element_ids]),
    );
    expect(statusLadder(unscaled, shown, 1)).toEqual(statusLadder(unscaled, raw, 1));
    expect(findingsShown(unscaled, raw, false)).toEqual(raw);
    const cards = checksView(unscaled, shown).cards;
    expect(cards.length).toBeGreaterThan(0);
    expect(cards.filter((c) => /1\.\d m²|1,\d{3} mm/.test(JSON.stringify(c.finding)))).toEqual([]);
    const room = explainRoom(unscaled, unscaled.rooms[0]!.id, 'metric', raw, { scaleGate: true })!;
    expect(room.text).toContain('has no size yet');
    expect(room.lines.filter((l) => /measures|about 1/.test(l))).toEqual([]);
  });

  it('taking the picture away measures nothing, for walls the finder read too', () => {
    for (const source of ['ai_estimate', 'extracted'] as const) {
      const p = applyPlanCommand(traced(source), { type: 'set_underlay', underlay: null });
      expect(isUnscaled(p), source).toBe(true);
      expect(scaleKnown(p), source).toBe(false);
    }
    const scaled = applyPlanCommand(traced('extracted'), {
      type: 'calibrate_underlay',
      factor: 1.5,
    });
    const gone = applyPlanCommand(scaled, { type: 'set_underlay', underlay: null });
    expect(scaleKnown(gone)).toBe(true);
    expect(gone.walls.every((w) => w.length.source === 'extracted')).toBe(true);
  });
});

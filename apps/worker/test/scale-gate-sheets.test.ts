import type { PlanScene } from '@tatva/contracts';
import { BENCHMARK_HOME, scaleKnown } from '@tatva/design';
import { describe, expect, it } from 'vitest';
import { renderA3Set } from '../src/exports/a3-set-pdf';
import { NOT_TO_SCALE, renderPlanSheets } from '../src/exports/plan-sheets-pdf';
import { loadFonts } from '../src/jobs/board-export';

/**
 * PS-02 (FR-5, AC-2): the sheets of a plan traced over a picture that was never scaled print no
 * area, no width and no scale. With the switch off, or the scale set, they are as before.
 */
const unscaled: PlanScene = {
  ...BENCHMARK_HOME,
  levels: BENCHMARK_HOME.levels.map((l) => ({
    ...l,
    underlay: {
      file_name: 'plan.png',
      width_px: 1_000,
      height_px: 800,
      mm_per_px: 10,
      calibrated: false,
      opacity: 0.5,
    },
  })),
};
const base = {
  planName: 'Traced home',
  statusLabel: 'Drawn by you',
  date: '23 Dec 2026',
};
const AREA = /\d[\d,.]* m²/;
const schedules = { doors: true, windows: true, furniture: true, materials: true, finishes: true };
const sheets = (scene: PlanScene, scaleGate: boolean) =>
  renderPlanSheets({ ...base, scene, paper: 'A3', schedules, scaleGate }, loadFonts());

describe('drawing sheets of an unscaled plan (PS-02)', () => {
  it('plan sheets: no area, no overall size, "Not to scale"', async () => {
    expect(scaleKnown(unscaled)).toBe(false);
    const on = await sheets(unscaled, true);
    const plan = on.drawn.filter((d) => d.kind === 'plan');
    for (const d of plan) {
      expect(d.scale).toBe(NOT_TO_SCALE);
      expect(d.texts).toContain(NOT_TO_SCALE);
      expect(d.texts).toContain('not scaled');
      expect(d.texts.filter((t) => AREA.test(t) || /^[\d,]{4,}( est\.)?$/.test(t))).toEqual([]);
    }
    const all = on.drawn.flatMap((d) => d.texts);
    expect(all.filter((t) => AREA.test(t))).toEqual([]);
    expect(all.some((t) => t.includes('Not measured'))).toBe(true);
    const off = await sheets(unscaled, false);
    expect(off.drawn[0]!.scale).toMatch(/^1:/);
    expect(off.drawn[0]!.texts.some((t) => AREA.test(t))).toBe(true);
    const scaled = await sheets(BENCHMARK_HOME, true);
    expect(scaled.drawn[0]!.texts.some((t) => AREA.test(t))).toBe(true);
    // AC-8: the overall width and depth say they are taken outside; with the switch off they do not.
    const outside = (r: typeof scaled) =>
      r.drawn[0]!.texts.filter((t) => /^[\d,]{4,} outside( est\.)?$/.test(t));
    expect(outside(scaled)).toHaveLength(2);
    expect(outside(await sheets(BENCHMARK_HOME, false))).toEqual([]);
  }, 60_000);

  it('the A3 set: the index, plan and elevation sheets claim no scale or width', async () => {
    const set = await renderA3Set(
      {
        ...base,
        scene: unscaled,
        planId: 'p1',
        projectName: null,
        version: 1,
        outputLevelLabel: 'Level 1',
        revision: null,
        purposeLabel: null,
        approvalLine: 'Not issued',
        revisions: [],
        include: { plans: true, elevations: true, sections: true, rcp: true, schedules: true },
        scaleGate: true,
      },
      loadFonts(),
    );
    expect(set.index.filter((i) => /^1:/.test(i.scale))).toEqual([]);
    for (const d of set.drawn.filter((x) => x.kind === 'elevation'))
      expect(d.texts).toContain('not scaled');
    expect(set.drawn.flatMap((d) => d.texts).filter((t) => AREA.test(t))).toEqual([]);
  }, 60_000);
});

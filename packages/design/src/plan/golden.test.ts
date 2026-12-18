import type { PlanScene } from '@tatva/contracts';
import { describe, expect, it } from 'vitest';
import {
  analysePlan,
  applyPlanCommands,
  downgradePlan,
  outerExtents,
  planDxf,
  planQuantities,
  planSvg,
  statusLadder,
  storedDimensionLines,
  validatePlan,
  wallBoxes,
} from './index';
import { goldenPlanFixtures } from './baseline/plan-fixtures';

/**
 * Golden outputs (DS-006 sub-task 1). Written with the `plan-1` engine before the model changed,
 * and kept as the proof that later model versions change nothing for single-level plans: every
 * derived output (room areas, findings, ladder, quantities, SVG, DXF, 3D boxes) must stay
 * byte-for-byte equal. The scene itself is compared in its `plan-1` form.
 */

/** JSON with sorted keys, so the snapshot does not depend on property order. */
function stable(value: unknown): string {
  const sort = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(sort);
    if (v && typeof v === 'object') {
      return Object.fromEntries(
        Object.keys(v as Record<string, unknown>)
          .sort()
          .map((k) => [k, sort((v as Record<string, unknown>)[k])]),
      );
    }
    return v;
  };
  return `${JSON.stringify(sort(value), null, 1)}\n`;
}

/** The scene as stored in the snapshot (plan-1 form): since DS-006 the engine makes plan-2, and
 * `downgradePlan` must give back exactly the plan-1 the old engine made. */
function asPlan1(scene: PlanScene): unknown {
  const v1 = downgradePlan(scene);
  if (!v1) throw new Error('A single-level fixture must downgrade to plan-1');
  return v1;
}

function outputs(scene: PlanScene, version: number | null) {
  const an = analysePlan(scene);
  const findings = validatePlan(scene, an);
  return {
    scene: asPlan1(scene),
    areas: an.rooms.map((r) => ({
      id: r.room.id,
      face: r.face,
      area_mm2: r.area_mm2,
      net_area_mm2: r.net_area_mm2,
      perimeter_mm: r.perimeter_mm,
      least_width_mm: r.least_width_mm,
      rectangle: r.rectangle,
    })),
    findings,
    ladder: statusLadder(scene, findings, version),
    quantities: planQuantities(scene, an),
    wall_boxes: wallBoxes(scene, an),
    svg: planSvg(scene, { title: true, status: 'Rule checked' }),
    dxf: planDxf(scene),
  };
}

describe('golden plan outputs (DS-006)', () => {
  for (const f of goldenPlanFixtures()) {
    it(`${f.name} is unchanged`, async () => {
      await expect(stable(outputs(f.scene, f.version))).toMatchFileSnapshot(
        `./__golden__/${f.name}.json`,
      );
    });
  }
});

/** W1.04: on the shared fixtures the SVG overall equals the outer faces, and stored dimension
 * lines appear on the SVG with the same numbers the DXF prints. */
describe('W1.04 dimensions on the golden fixtures', () => {
  const pick = goldenPlanFixtures().filter((f) =>
    ['one-room', 'open-room', 'gen-2bhk-A'].includes(f.name),
  );
  for (const f of pick) {
    it(`${f.name}: outer-face overall and both stored dimensions on SVG and DXF (AC-01, AC-02)`, () => {
      const level = f.scene.levels[0]!.id;
      const ext = outerExtents(f.scene, level)!;
      const ns = [...f.scene.nodes]
        .filter((n) => n.level_id === level)
        .sort((a, b) => a.x_mm - b.x_mm || a.y_mm - b.y_mm);
      const [first, last] = [ns[0]!, ns[ns.length - 1]!];
      const mid = ns[Math.floor(ns.length / 2)]!;
      const scene = applyPlanCommands(f.scene, [
        {
          type: 'add_dimension',
          a: { type: 'node', node_id: first.id },
          b: { type: 'node', node_id: last.id },
          offset_mm: 900,
          kind: 'horizontal',
        },
        {
          type: 'add_dimension',
          a: { type: 'node', node_id: first.id },
          b: { type: 'point', x_mm: mid.x_mm, y_mm: mid.y_mm + 2_450 },
          offset_mm: -600,
        },
      ]);
      const an = analysePlan(scene);
      const lines = storedDimensionLines(scene, scene, an, level);
      expect(lines).toHaveLength(2);
      const svg = planSvg(scene, { title: true });
      const dxf = planDxf(scene);
      const svgOverall = [...svg.matchAll(/class="dim-overall"[^>]*>([\d,]+) mm/g)].map((m) =>
        Number(m[1]!.replace(/,/g, '')),
      );
      expect(svgOverall).toEqual([ext.width_mm, ext.depth_mm]);
      const svgStored = [...svg.matchAll(/class="dim-stored"[^>]*>([\d,]+) mm( est\.)?</g)].map(
        (m) => `${m[1]!.replace(/,/g, '')}${m[2] ?? ''}`,
      );
      const want = lines.map((l) => `${l.shown_mm}${l.estimated ? ' est.' : ''}`);
      expect(svgStored).toEqual(want);
      for (const t of want) expect(dxf).toContain(`\n${t}\n`);
    });
  }
});

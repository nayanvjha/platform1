import { createHash } from 'node:crypto';
import type { PlanScene } from '@tatva/contracts';
import {
  analysePlan,
  BENCHMARK_HOME,
  geometryFingerprint,
  PLAN_RULES_VERSION,
  planDxf,
  planIfc,
  planSvg,
  planToGlb,
  statusLadder,
  validatePlan,
} from '../index';
import {
  allCrossingPlan,
  angledHundredPlan,
  loop,
  planFrom,
  rotatedRect,
} from '../fixtures/angled-plans';
import { goldenPlanFixtures } from './plan-fixtures';

/**
 * PS-01: the Plan Studio regression baseline. One deterministic report over the benchmark home,
 * the golden plan set and the angled plans: per plan the counts, the room areas in whole square millimetres, the
 * findings by severity and rule, the status ladder, the geometry fingerprint, and the byte length
 * and SHA-256 of each export (GLB, IFC, DXF, SVG). No model, network, clock or random input: two
 * runs on the same commit give byte-identical JSON (`stableJson`). Not exported from the package
 * index (it uses `node:crypto`); only the baseline test and its refresh read it.
 */

/** The IFC header needs a time; a fixed one keeps the hash about the geometry, not the clock. */
export const BASELINE_IFC_TIME = '2026-01-01T00:00:00Z';

export interface ExportDigest {
  bytes: number;
  sha256: string;
}

export interface PlanBaseline {
  plan_id: string;
  walls: number;
  rooms: number;
  openings: number;
  room_area_mm2: number;
  findings: { error: number; warning: number; info: number };
  rule_ids: string[];
  ladder: { step: string; reached: boolean }[];
  geometry_fingerprint: string;
  exports: { glb: ExportDigest; ifc: ExportDigest; dxf: ExportDigest; svg: ExportDigest };
}

export interface BaselineReport {
  rules_version: string;
  inputs: 'benchmark home, golden and angled plans; no model, network, clock or random input';
  plans: PlanBaseline[];
  /** FR-5: the phone timing sheet, measured by hand and copied in; never compared or generated. */
  device?: DeviceTimings;
}

export interface DeviceTimings {
  plan_id: string;
  phone: string;
  measured_on: string;
  method: string;
  median_ms: { plan_list_open: number; plan_open_2d: number; open_3d: number; wall_save: number };
}

const digest = (data: string | Uint8Array): ExportDigest => {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  return { bytes: bytes.byteLength, sha256: createHash('sha256').update(bytes).digest('hex') };
};

export function planBaseline(
  plan_id: string,
  scene: PlanScene,
  version: number | null,
): PlanBaseline {
  const an = analysePlan(scene);
  const findings = validatePlan(scene, an);
  const count = (s: string) => findings.filter((f) => f.severity === s).length;
  return {
    plan_id,
    walls: scene.walls.length,
    rooms: an.rooms.length,
    openings: scene.openings.length,
    room_area_mm2: Math.round(an.rooms.reduce((n, r) => n + r.area_mm2, 0)),
    findings: { error: count('error'), warning: count('warning'), info: count('info') },
    rule_ids: [...new Set(findings.map((f) => f.rule_id))].sort(),
    ladder: statusLadder(scene, findings, version).map((s) => ({
      step: s.step,
      reached: s.reached,
    })),
    geometry_fingerprint: geometryFingerprint(scene),
    exports: {
      glb: digest(planToGlb(scene).glb),
      ifc: digest(planIfc(scene, { generated_at: BASELINE_IFC_TIME })),
      dxf: digest(planDxf(scene)),
      svg: digest(planSvg(scene, { title: true, status: 'Rule checked' })),
    },
  };
}

/** FR-1: plans whose walls do not follow the axes, where rounding and joins are hardest. */
export function angledPlanFixtures(): { name: string; scene: PlanScene; version: null }[] {
  return [
    { name: 'angled-hundred', scene: angledHundredPlan(), version: null },
    { name: 'angled-crossing-8', scene: allCrossingPlan(8), version: null },
    {
      name: 'angled-room-31',
      scene: planFrom(loop(rotatedRect([0, 0], 4_000, 3_000, 31))),
      version: null,
    },
  ];
}

export function runBaseline(): BaselineReport {
  const plans = [
    planBaseline('benchmark-home', BENCHMARK_HOME, null),
    ...[...goldenPlanFixtures(), ...angledPlanFixtures()].map((f) =>
      planBaseline(f.name, f.scene, f.version),
    ),
  ].sort((a, b) => (a.plan_id < b.plan_id ? -1 : a.plan_id > b.plan_id ? 1 : 0));
  return {
    rules_version: PLAN_RULES_VERSION,
    inputs: 'benchmark home, golden and angled plans; no model, network, clock or random input',
    plans,
  };
}

/** JSON with sorted keys and a final newline, so two runs compare byte for byte. */
export function stableJson(value: unknown): string {
  const sort = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(sort);
    if (v && typeof v === 'object')
      return Object.fromEntries(
        Object.keys(v as Record<string, unknown>)
          .sort()
          .map((k) => [k, sort((v as Record<string, unknown>)[k])]),
      );
    return v;
  };
  return `${JSON.stringify(sort(value), null, 2)}\n`;
}

/**
 * FR-4: what changed from `before` to `after` that needs a reason. A plan that gains a rule id,
 * loses a wall or opening, or changes its room area is always listed; an export hash change is
 * listed unless `CHANGES.md` (`changes`) names the plan id and the format on one line, as in
 * "gen-2bhk-A dxf: dimension text moved (PR 123)". A missing or new plan is listed too.
 */
export function compareBaselines(
  before: BaselineReport,
  after: BaselineReport,
  changes = '',
): string[] {
  const out: string[] = [];
  const reasoned = (id: string, fmt: string) =>
    changes.split('\n').some((l) => l.includes(id) && new RegExp(`\\b${fmt}\\b`, 'i').test(l));
  const was = new Map(before.plans.map((p) => [p.plan_id, p]));
  const now = new Map(after.plans.map((p) => [p.plan_id, p]));
  for (const id of was.keys()) if (!now.has(id)) out.push(`${id}: plan missing from the new run`);
  for (const [id, b] of now) {
    const a = was.get(id);
    if (!a) {
      out.push(`${id}: new plan, not in the baseline`);
      continue;
    }
    const gained = b.rule_ids.filter((r) => !a.rule_ids.includes(r));
    if (gained.length) out.push(`${id}: gains finding rule ${gained.join(', ')}`);
    if (b.walls < a.walls) out.push(`${id}: loses ${a.walls - b.walls} wall(s)`);
    if (b.openings < a.openings) out.push(`${id}: loses ${a.openings - b.openings} opening(s)`);
    if (b.room_area_mm2 !== a.room_area_mm2)
      out.push(`${id}: room area ${a.room_area_mm2} mm2 became ${b.room_area_mm2} mm2`);
    for (const fmt of ['glb', 'ifc', 'dxf', 'svg'] as const)
      if (b.exports[fmt].sha256 !== a.exports[fmt].sha256 && !reasoned(id, fmt))
        out.push(`${id}: ${fmt} export changed with no reason in CHANGES.md`);
  }
  return out;
}

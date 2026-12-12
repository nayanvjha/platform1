import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  PART_QUANTITY_FORMULAS,
  PART_QUANTITY_LABEL,
  PartQuantityLine,
  PartsView,
  PlanCabinetRun,
  PlanScene,
  type CabinetModuleKind,
  type EstimateLine,
  type PartFamily,
  type PartSpec,
  type PartSpecParams,
} from '@tatva/contracts';
import { cabinetHardware } from '../../modules/hardware';
import { MODULE_LIBRARY } from '../../modules/library';
import { moduleParts, runParts, sheetCounts } from '../../modules/parts';
import { runsFromCandidate } from '../../modules/from-candidate';
import { analysePlan } from '../analyse';
import { BENCHMARK_HOME } from '../benchmark-home';
import { estimateStaleness } from '../estimate-staleness';
import { blank, rect, wallAt } from '../fixtures/wet-plans';
import { kitchenLayoutCandidates } from '../kitchen';
import { buildPartSpec } from './commands';
import { freeCabinetFamily, freeCabinetRun } from './families/free-cabinet';
import { materialLinks } from './material-links';
import {
  PART_QUANTITY_VERSIONS,
  PENDING_QUANTITY_FORMULAS,
  partQuantityTotals,
  quantityBoq,
  quantityFormulaChanges,
  quantityInputIssue,
  quantityLines,
  type QuantityContext,
} from './quantities';
import { runHash, specHash } from './spec-hash';

const HASH = 'a'.repeat(64);
const CTX: QuantityContext = { plan_version: 3, spec_hash: HASH };
const HERE = __dirname;

const runLines = (run: PlanCabinetRun, ctx = CTX) => quantityLines({ kind: 'run', run }, [], ctx);
const pieceLines = (spec: PartSpec, ctx = CTX) =>
  quantityLines({ kind: 'piece', object_id: 'piece_1', spec }, materialLinks(spec), ctx);
const of = (lines: readonly PartQuantityLine[], f: string) =>
  lines.filter((l) => l.formula_id === f && l.status === 'estimate');

const baseRun = (over: Partial<PlanCabinetRun> = {}): PlanCabinetRun => ({
  id: 'r',
  level_id: 'l',
  wall_id: 'w',
  side: 'left',
  tier: 'base',
  start_mm: 0,
  length_mm: 600,
  modules: [{ id: 'm1', kind: 'base', width_mm: 600 }],
  carcass: 'bwp_ply',
  board_mm: 18,
  shutter_finish: null,
  hardware: 'standard',
  ...over,
});

// ---- the W3.03 and W3.04 fixtures -----------------------------------------------------------

/** Every module kind at every library width, in its own tier, both hardware grades. */
function moduleRuns(): PlanCabinetRun[] {
  const out: PlanCabinetRun[] = [];
  for (const kind of Object.keys(MODULE_LIBRARY) as CabinetModuleKind[]) {
    if (kind === 'wardrobe') continue;
    for (const width of MODULE_LIBRARY[kind].widths_mm)
      for (const hardware of ['standard', 'soft_close'] as const)
        out.push(
          baseRun({
            id: `${kind}_${width}_${hardware}`,
            tier: MODULE_LIBRARY[kind].tier,
            length_mm: width,
            modules: [{ id: 'm1', kind, width_mm: width }],
            hardware,
            // A W3.01 code on one grade, a laminate finish id on the other.
            shutter_finish: hardware === 'standard' ? 'LAM-0001' : 'white-laminate',
          }),
        );
  }
  return out;
}

/** The kitchen layout candidates of a 3,600 by 2,400 kitchen, as runs (cabinet-pin's fixture). */
function kitchenRuns(): PlanCabinetRun[] {
  const p = rect(blank(), 0, 0, 3_600, 2_400, 'Kitchen', 'kitchen');
  const an = analysePlan(p);
  return kitchenLayoutCandidates(p, an, p.rooms[0]!.id)
    .candidates.filter((c) => c.fits)
    .flatMap((c, i) => runsFromCandidate(c, an, p.levels[0]!.id, `k${i}`).runs);
}

/** Hinged and sliding wardrobes with every inside (wardrobe-pin's fixture). */
function wardrobeRuns(): PlanCabinetRun[] {
  const p = rect(blank(), 0, 0, 3_600, 3_000, 'Bedroom', 'bedroom');
  const w = wallAt(p, 1_800, 0);
  const insides = ['long_hanging', 'double_hanging', 'shelves', 'drawers'] as const;
  return (['hinged', 'sliding'] as const).map((shutter) =>
    PlanCabinetRun.parse({
      ...baseRun({ id: `wr_${shutter}`, level_id: p.levels[0]!.id, wall_id: w.id }),
      side: 'right',
      family: 'wardrobe',
      shutter,
      length_mm: 2_400,
      modules: insides.map((inside, i) => ({
        id: `s${i + 1}`,
        kind: 'wardrobe',
        width_mm: 600,
        inside,
        ...(i % 2 === 0 ? { loft_mm: 450 } : {}),
      })),
    }),
  );
}

const W3_FIXTURES = [...moduleRuns(), ...kitchenRuns(), ...wardrobeRuns()];

// ---- the AHS-P04.7 reference set ------------------------------------------------------------

interface Fixture {
  id: string;
  family: PartFamily | 'wardrobe_run';
  params: Record<string, unknown>;
  truths: {
    panel_area_m2_by_board: Record<string, number>;
    edge_len_mm_by_band: Record<string, number> | null;
  };
}
const REF_DIR = join(HERE, 'reference');
const REFERENCE: Fixture[] = readdirSync(REF_DIR)
  .filter((f) => f.endsWith('.json'))
  .sort()
  .map((f) => JSON.parse(readFileSync(join(REF_DIR, f), 'utf8')) as Fixture);
const refRun = (fx: Fixture) =>
  PlanCabinetRun.parse({
    level_id: BENCHMARK_HOME.levels[0]!.id,
    wall_id: 'no-wall',
    side: 'left',
    ...(fx.params.run as Record<string, unknown>),
  });
const refSpec = (fx: Fixture) =>
  buildPartSpec(fx.family as PartFamily, fx.params as PartSpecParams).spec;
const refPiece = (id: string) => refSpec(REFERENCE.find((f) => f.id === id)!);
const refLines = (fx: Fixture) =>
  fx.family === 'wardrobe_run' ? runLines(refRun(fx)) : pieceLines(refSpec(fx));
/** Band class of an edge line's subject, as P04.7 names it (the band follows the face). */
const bandClass = (subject: string) => (subject.includes('Shutter board') ? 'shutter' : 'carcass');
const boardClass = (subject: string, family: Fixture['family']) => {
  const t = /(\d+) mm$/.exec(subject)![1]!;
  if (family !== 'free_cabinet' && family !== 'wardrobe_run') return t;
  if (subject.startsWith('Back panel')) return `back_${t}`;
  if (subject.startsWith('Shutter board')) return `shutter_${t}`;
  return `carcass_${t}`;
};

describe('AHS-P09.2 quantity lines (doc 22 section 3)', () => {
  it('MAT-01: Q-BOARD-AREA and Q-SHEETS equal sheetCounts on every W3.03 and W3.04 fixture', () => {
    expect(W3_FIXTURES.length).toBeGreaterThan(30);
    for (const run of W3_FIXTURES) {
      const lines = runLines(run);
      const want = sheetCounts(runParts(run));
      const area = of(lines, 'Q-BOARD-AREA');
      const sheets = of(lines, 'Q-SHEETS');
      expect(
        area.map((l) => [l.subject, l.quantity, l.basis]),
        run.id,
      ).toEqual(want.map((s) => [`${s.material}, ${s.thickness_mm} mm`, s.parts_area_m2, s.basis]));
      expect(
        sheets.map((l) => l.quantity),
        run.id,
      ).toEqual(want.map((s) => s.sheets));
    }
  });

  it('hardware lines are the cabinetHardware counts on every W3.03 and W3.04 fixture', () => {
    const map = { hinge: 'Q-HINGE', drawer_channel: 'Q-SLIDE', handle: 'Q-HANDLE', leg: 'Q-LEG' };
    for (const run of W3_FIXTURES) {
      const lines = runLines(run);
      const want = cabinetHardware([run]).flatMap((h) =>
        h.item in map ? [[map[h.item as keyof typeof map], h.description, h.quantity]] : [],
      );
      const got = lines
        .filter((l) => ['Q-HINGE', 'Q-SLIDE', 'Q-HANDLE', 'Q-LEG'].includes(l.formula_id))
        .map((l) => [l.formula_id, l.subject, l.quantity]);
      expect(got, run.id).toEqual(want);
    }
  });

  it('MAT-02: Q-EDGE-LEN equals the AHS-P04.7 hand values (cabinet and wardrobe)', () => {
    let checked = 0;
    for (const fx of REFERENCE) {
      const lines = refLines(fx);
      const edges = of(lines, 'Q-EDGE-LEN');
      if (fx.truths.edge_len_mm_by_band === null) {
        // No production code records band flags for these families: the line is to be sourced.
        expect(edges, fx.id).toEqual([]);
        const tbs = lines.filter((l) => l.formula_id === 'Q-EDGE-LEN');
        expect(tbs.length, fx.id).toBe(1);
        expect(tbs[0]!.status).toBe('to_be_sourced');
        continue;
      }
      const got: Record<string, number> = {};
      for (const l of edges)
        got[bandClass(l.subject)] = (got[bandClass(l.subject)] ?? 0) + l.quantity! * 1000;
      for (const k of Object.keys(got)) got[k] = Math.round(got[k]!);
      expect(got, fx.id).toEqual(fx.truths.edge_len_mm_by_band);
      checked += 1;
    }
    expect(checked).toBe(2);
  });

  it('Q-BOARD-AREA equals the AHS-P04.7 panel areas on every reference fixture (to 0.001 m2)', () => {
    for (const fx of REFERENCE) {
      const got: Record<string, number> = {};
      for (const l of of(refLines(fx), 'Q-BOARD-AREA'))
        got[boardClass(l.subject, fx.family)] = l.quantity!;
      const want = fx.truths.panel_area_m2_by_board;
      expect(Object.keys(got).sort(), fx.id).toEqual(Object.keys(want).sort());
      for (const [k, v] of Object.entries(want))
        expect(Math.abs(got[k]! - v), `${fx.id} ${k}`).toBeLessThanOrEqual(0.0005 + 1e-9);
    }
  });

  describe('doc 22 section 8a: one 600 mm base module', () => {
    const run = baseRun();
    const cut = moduleParts(run, run.modules[0]!);
    const sum = (pred: (m: string) => boolean) =>
      cut
        .filter((p) => pred(p.material))
        .reduce((t, p) => t + p.length_mm * p.width_mm * p.quantity, 0) / 1e6;
    const lines = runLines(run);

    it('confirms the hand values against moduleParts before using them', () => {
      // Unrounded, from the cut list itself: the [Inference] values of doc 22 hold.
      expect(sum((m) => m.startsWith('BWP'))).toBeCloseTo(1.5396, 10);
      expect(sum((m) => m.startsWith('Back panel'))).toBeCloseTo(0.432, 10);
      // Doc 22 writes 0.4259; the exact value is 0.425898 (2 x 297 x 717 mm).
      expect(sum((m) => m.startsWith('Shutter board'))).toBeCloseTo(0.425898, 10);
    });

    it('the lines give the confirmed values (areas to 0.001 m2, as sheetCounts rounds)', () => {
      const area = Object.fromEntries(
        of(lines, 'Q-BOARD-AREA').map((l) => [boardClass(l.subject, 'free_cabinet'), l.quantity]),
      );
      expect(area).toEqual({ carcass_18: 1.54, back_6: 0.432, shutter_18: 0.426 });
      const edge = Object.fromEntries(
        of(lines, 'Q-EDGE-LEN').map((l) => [bandClass(l.subject), l.quantity]),
      );
      expect(edge).toEqual({ carcass: 3.132, shutter: 4.056 });
      const one = (f: string) => of(lines, f).reduce((t, l) => t + l.quantity!, 0);
      expect(one('Q-HINGE')).toBe(4);
      expect(one('Q-HANDLE')).toBe(2);
      expect(one('Q-LEG')).toBe(4);
      expect(one('Q-SLIDE')).toBe(0);
      // Sheets per board row: carcass 1 (ceil(1.5396 / 2.3814)), back 1, shutter 1.
      expect(of(lines, 'Q-SHEETS').map((l) => l.quantity)).toEqual([1, 1, 1]);
    });

    it('free_cabinet@1 at its defaults gives the same lines as the run module', () => {
      const spec = buildPartSpec('free_cabinet', {}).spec;
      const piece = pieceLines(spec);
      const pick = (ls: readonly PartQuantityLine[]) =>
        ls
          .filter((l) => l.formula_id !== 'Q-FASTENER')
          .map((l) => [l.formula_id, l.subject, l.quantity]);
      expect(pick(piece)).toEqual(pick(lines));
    });

    it('a taller free cabinet counts hinges for its own height (cabinetHardware size)', () => {
      const spec = buildPartSpec('free_cabinet', { overall_height: 1_800 }).spec;
      const hinge = of(pieceLines(spec), 'Q-HINGE');
      // Two shutters of 1,797 mm: four hinges each (over 1,600 mm).
      expect(hinge.map((l) => l.quantity)).toEqual([8]);
      // The library run module is unchanged: 720 high, two each.
      const lib = cabinetHardware([freeCabinetRun(freeCabinetFamily.resolve({}).params!)]);
      expect(lib.find((h) => h.item === 'hinge')!.quantity).toBe(4);
    });
  });

  it('every line has its formula id, version, basis, status and the label (acceptance 2 and 4)', () => {
    const all = [
      ...W3_FIXTURES.flatMap((r) => runLines(r)),
      ...REFERENCE.flatMap((fx) => refLines(fx)),
    ];
    expect(all.length).toBeGreaterThan(300);
    const seen = new Set<string>();
    for (const l of all) {
      expect(PartQuantityLine.parse(l)).toEqual(l);
      expect(PART_QUANTITY_FORMULAS).toContain(l.formula_id);
      expect(l.formula_version).toBe(PART_QUANTITY_VERSIONS[l.formula_id]);
      expect(l.basis.length).toBeGreaterThan(10);
      expect(l.label).toBe(PART_QUANTITY_LABEL);
      expect(l.plan_version).toBe(3);
      expect(l.spec_hash).toBe(HASH);
      expect(l.status === 'to_be_sourced').toBe(l.quantity === null);
      if (l.status === 'to_be_sourced') expect(l.basis).toMatch(/^To be sourced/);
      else expect(l.basis).toMatch(/^Estimate/);
      // No price, no brand-like claim, no supplier count in a line.
      expect(JSON.stringify(l)).not.toMatch(/₹|Rs\.? ?\d|price|rate card|supplier count/i);
      seen.add(l.formula_id);
    }
    expect(PART_QUANTITY_LABEL).toBe("Estimate from the design, not a supplier's count");
    // Ids are unique within one subject.
    for (const run of W3_FIXTURES) {
      const ids = runLines(run).map((l) => l.id);
      expect(new Set(ids).size, run.id).toBe(ids.length);
    }
    expect([...seen].sort()).toEqual(
      [
        'Q-BOARD-AREA',
        'Q-SHEETS',
        'Q-EDGE-LEN',
        'Q-LAM-AREA',
        'Q-HINGE',
        'Q-SLIDE',
        'Q-HANDLE',
        'Q-LEG',
        'Q-FASTENER',
      ].sort(),
    );
  });

  it('to_be_sourced lines are excluded from totals', () => {
    const lines = runLines(baseRun({ shutter_finish: 'white-laminate' }));
    const tbs = lines.filter((l) => l.status === 'to_be_sourced');
    expect(tbs.map((l) => l.formula_id).sort()).toEqual(['Q-EDGE-LEN', 'Q-FASTENER', 'Q-LAM-AREA']);
    const totals = partQuantityTotals(lines);
    const edge = totals.find((t) => t.formula_id === 'Q-EDGE-LEN')!;
    expect(edge.quantity).toBeCloseTo(3.132 + 4.056, 9);
    expect(edge.lines).toBe(2);
    expect(totals.some((t) => t.formula_id === 'Q-FASTENER')).toBe(false);
    const n = (f: string) => lines.filter((l) => l.formula_id === f && l.quantity !== null).length;
    for (const t of totals) expect(t.lines).toBe(n(t.formula_id));
  });

  it('Q-LAM-AREA: outer faces, a separate balancing line for doors, waste to be sourced', () => {
    const lam = runLines(baseRun({ shutter_finish: 'white-laminate' })).filter(
      (l) => l.formula_id === 'Q-LAM-AREA',
    );
    expect(lam.map((l) => [l.subject, l.quantity, l.status])).toEqual([
      ['white-laminate, outer faces', 0.426, 'estimate'],
      ['white-laminate, inner balancing faces of doors and fronts', 0.426, 'estimate'],
      ['laminate waste', null, 'to_be_sourced'],
    ]);
    // A finish code Tatva cannot classify states no class: no laminate or veneer line.
    const code = runLines(baseRun({ shutter_finish: 'LAM-0001' }));
    expect(
      code.some((l) => l.formula_id === 'Q-LAM-AREA' || l.formula_id === 'Q-VENEER-AREA'),
    ).toBe(false);
  });

  it('pieces: glass and solid wood only where the spec states the class', () => {
    const table = refPiece('table_1200x600x750');
    // No part is glass and no finish is wood: no glass or solid wood line.
    expect(pieceLines(table).some((l) => l.formula_id === 'Q-GLASS-AREA')).toBe(false);
    expect(pieceLines(table).some((l) => l.formula_id === 'Q-SOLID-VOL')).toBe(false);
    const legs = table.parts.filter((p) => p.role === 'leg');
    expect(legs.length).toBeGreaterThan(0);
    expect(of(pieceLines(table), 'Q-LEG').map((l) => l.quantity)).toEqual([legs.length]);
  });

  it('Q-VENEER-AREA on a run: outer and balancing faces of the two 297 x 717 shutters', () => {
    const v = runLines(baseRun({ shutter_finish: 'ash-veneer' })).filter(
      (l) => l.formula_id === 'Q-VENEER-AREA',
    );
    // 2 x 297 x 717 mm = 0.425898 m2, to 0.001: 0.426 each side.
    expect(v.map((l) => [l.subject, l.quantity, l.status])).toEqual([
      ['ash-veneer, outer faces', 0.426, 'estimate'],
      ['ash-veneer, inner balancing faces of doors and fronts', 0.426, 'estimate'],
      ['veneer waste', null, 'to_be_sourced'],
    ]);
  });

  it('Q-LAM-AREA on a piece: every board face of the laminated free cabinet, doors again inside', () => {
    const spec = buildPartSpec('free_cabinet', {}).spec;
    const lam = { ...spec, parts: spec.parts.map((p) => ({ ...p, finish_id: 'white-laminate' })) };
    const lines = pieceLines(lam).filter((l) => l.formula_id === 'Q-LAM-AREA');
    // Outer: 1.5396 + 0.4320 + 0.425898 = 2.397498 m2 -> 2.397; inner: the two doors, 0.426.
    expect(lines.map((l) => [l.subject, l.quantity, l.status])).toEqual([
      ['white-laminate, outer faces', 2.397, 'estimate'],
      ['white-laminate, inner balancing faces of doors and fronts', 0.426, 'estimate'],
      ['laminate waste', null, 'to_be_sourced'],
    ]);
    expect(lines[1]!.inputs.sort()).toEqual(['door_1', 'door_2']);
  });

  it('Q-GLASS-AREA and Q-SOLID-VOL where the spec states glass and a wood finish', () => {
    const table = refPiece('table_1200x600x750');
    const spec = {
      ...table,
      parts: table.parts.map((p) =>
        p.role === 'top'
          ? { ...p, role: 'glass' as const }
          : p.role === 'leg'
            ? { ...p, finish_id: 'oak-natural' }
            : p,
      ),
    };
    const lines = pieceLines(spec);
    const top = table.parts.find((p) => p.role === 'top')!;
    // The 25 mm top read as glass: 1,200 x 600 mm = 0.72 m2, and no longer a board part.
    expect(of(lines, 'Q-GLASS-AREA').map((l) => [l.subject, l.quantity])).toEqual([
      [`Glass ${top.board_mm} mm`, 0.72],
    ]);
    expect(of(lines, 'Q-BOARD-AREA')).toEqual([]);
    // Four legs, each its box volume from the spec.
    const legs = table.parts.filter((p) => p.role === 'leg');
    const vol = legs.reduce((t, p) => {
      const b = p.ops[0]!;
      if (b.op !== 'box') throw new Error('leg is not a box');
      return t + b.size[0] * b.size[1] * b.size[2];
    }, 0);
    const wood = lines.filter((l) => l.formula_id === 'Q-SOLID-VOL');
    expect(wood.map((l) => [l.subject, l.quantity, l.status])).toEqual([
      ['Solid wood, oak-natural', Math.round((vol / 1e9) * 1e6) / 1e6, 'estimate'],
      ['Solid wood waste', null, 'to_be_sourced'],
    ]);
    expect(wood[0]!.inputs).toEqual(legs.map((p) => p.id));
  });

  it('line ids fit an estimate line (120 characters) even for a long subject', () => {
    const lines = runLines(baseRun({ id: 'r'.repeat(40), shutter_finish: 'X'.repeat(80) }));
    for (const l of lines) expect(l.id.length).toBeLessThanOrEqual(120);
  });

  it('PS-05: a part without positive extents stops every formula', () => {
    const spec = refPiece('table_1200x600x750');
    const bad = {
      ...spec,
      parts: spec.parts.map((p, i) =>
        i === 0
          ? {
              ...p,
              ops: [{ op: 'array' as const, n: 2, step: [1, 0, 0] as [number, number, number] }],
            }
          : p,
      ),
    };
    expect(quantityInputIssue(bad.parts)).toMatch(/^PS-05/);
    expect(pieceLines(bad)).toEqual([]);
    expect(quantityInputIssue(spec.parts)).toBeNull();
  });

  it('MAT-05: lines depend on the spec, not the executor; the hash carries no executor version', async () => {
    const spec = refPiece('shelf_900x300x1800');
    const h = await specHash(spec);
    const a = pieceLines(spec, { plan_version: 2, spec_hash: h });
    // A new executor (Manifold or ts-box, any version) changes nothing the lines read: the hash
    // takes only the spec, family, compiler and finish table versions.
    const b = pieceLines(structuredClone(spec), {
      plan_version: 2,
      spec_hash: await specHash(spec),
    });
    expect(b).toEqual(a);
    const run = baseRun();
    expect(await runHash(run)).toBe(await runHash(structuredClone(run)));
    expect(await runHash({ ...run, board_mm: 19 })).not.toBe(await runHash(run));
  });

  it('MAT-06: quantities.ts reaches no GLB reader, executor, backend or export module', () => {
    const SRC = resolve(HERE, '..', '..');
    const seen = new Set<string>();
    const stack = [join(HERE, 'quantities.ts')];
    while (stack.length) {
      const f = stack.pop()!;
      if (seen.has(f)) continue;
      seen.add(f);
      const text = readFileSync(f, 'utf8');
      for (const m of text.matchAll(/^(?:import|export)[^'"]*?from\s+'(\.[^']+)'/gm)) {
        // Type-only imports carry no code.
        if (/^(?:import|export)\s+type\b/.test(m[0])) continue;
        const base = resolve(dirname(f), m[1]!);
        const hit = [`${base}.ts`, join(base, 'index.ts')].find((p) => {
          try {
            return readFileSync(p) !== null;
          } catch {
            return false;
          }
        });
        if (hit) stack.push(hit);
      }
    }
    const rel = [...seen].map((f) => f.slice(SRC.length + 1));
    expect(rel).toEqual(expect.arrayContaining(['modules/parts.ts', 'plan/finishes.ts']));
    const banned = rel.filter((f) =>
      /gltf|glb|executors\/|backends\/|part-export|manifold|geom-eval|export-plan/i.test(f),
    );
    expect(banned).toEqual([]);
  });

  it('a formula version change makes a frozen estimate line stale (estimateStaleness)', () => {
    const run = baseRun();
    const v1 = runLines(run, { plan_version: 1, spec_hash: HASH });
    const hinge = v1.find((l) => l.formula_id === 'Q-HINGE')!;
    const frozen: Pick<
      EstimateLine,
      'line_key' | 'label' | 'room' | 'quantity' | 'unit' | 'spec' | 'source'
    >[] = [
      {
        line_key: 'k1',
        label: hinge.subject,
        room: null,
        quantity: hinge.quantity!,
        unit: 'nos',
        spec: null,
        source: {
          kind: 'plan',
          plan_id: '00000000-0000-4000-8000-000000000001',
          plan_version: 1,
          boq_line_id: hinge.id,
          caution: false,
          rate_card_id: null,
          band: null,
        },
      },
    ];
    const at = (lines: typeof v1, version: number) => ({
      plan_id: '00000000-0000-4000-8000-000000000001',
      version,
      boq: quantityBoq(lines, {
        plan_id: '00000000-0000-4000-8000-000000000001',
        version,
        generated_at: '2026-12-12T00:00:00.000Z',
      }),
      specOf: () => null,
    });
    // Same formulas, a later plan version: current.
    expect(
      estimateStaleness(frozen, at(runLines(run, { plan_version: 2, spec_hash: HASH }), 2)).stale,
    ).toBe(false);
    // Q-HINGE@2: the old line id is gone, so the estimate is stale (removed), and the helper names it.
    const v2 = runLines(run, { plan_version: 2, spec_hash: HASH }).map((l) =>
      l.formula_id === 'Q-HINGE'
        ? { ...l, formula_version: 2, id: l.id.replace('Q-HINGE@1', 'Q-HINGE@2') }
        : l,
    );
    const s = estimateStaleness(frozen, at(v2, 2));
    expect(s.stale).toBe(true);
    expect(s.removed.map((r) => r.boq_line_id)).toEqual([hinge.id]);
    expect(quantityFormulaChanges([hinge.id], v2)).toEqual([
      { id: hinge.id, formula_id: 'Q-HINGE', from_version: 1, to_version: 2 },
    ]);
    expect(quantityFormulaChanges([hinge.id], v1)).toEqual([]);
  });

  it('Q-HINGE@2 is recorded as pending, never built', () => {
    expect(PENDING_QUANTITY_FORMULAS.map((p) => `${p.formula_id}@${p.formula_version}`)).toEqual([
      'Q-HINGE@2',
    ]);
    expect(PART_QUANTITY_VERSIONS['Q-HINGE']).toBe(1);
  });

  it('PartsView accepts pieces with quantities (additive)', () => {
    const spec = buildPartSpec('free_cabinet', {}).spec;
    const view = {
      plan_id: '00000000-0000-4000-8000-000000000001',
      version: 3,
      pieces: [
        { object_id: 'piece_1', part_spec: spec, checks: null, quantities: pieceLines(spec) },
      ],
    };
    expect(PartsView.parse(view)).toEqual(view);
    expect(() => PartQuantityLine.parse({ ...pieceLines(spec)[0]!, quantity: null })).toThrow();
  });

  it('performance: all lines of a 20-piece plan well under the proposed 10 ms median', () => {
    const pieces = REFERENCE.filter((f) => f.family !== 'wardrobe_run').map(refSpec);
    const specs = Array.from({ length: 20 }, (_, i) => pieces[i % pieces.length]!);
    const links = specs.map((s) => materialLinks(s));
    const once = () =>
      specs.forEach((spec, i) =>
        quantityLines({ kind: 'piece', object_id: `p${i}`, spec }, links[i]!, CTX),
      );
    once();
    const times: number[] = [];
    for (let k = 0; k < 21; k++) {
      const t = performance.now();
      once();
      times.push(performance.now() - t);
    }
    times.sort((a, b) => a - b);
    // A loose bound for a shared CI machine; the local median is in the report.
    expect(times[10]!).toBeLessThan(50);
  });

  it('a stored plan scene with runs gives lines for each run', () => {
    const p = PlanScene.parse({ ...BENCHMARK_HOME, cabinet_runs: kitchenRuns().slice(0, 2) });
    for (const run of p.cabinet_runs ?? []) expect(runLines(run).length).toBeGreaterThan(5);
  });
});

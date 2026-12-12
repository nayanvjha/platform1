import {
  BOQ_DISCLAIMER,
  BOQ_SCHEMA,
  PART_QUANTITY_LABEL,
  partOpBoxMm,
  type BoqLine,
  type CabinetEdges,
  type CabinetHardwareLine,
  type CabinetPart,
  type PartMaterialLink,
  type PartQuantityFormula,
  type PartQuantityLine,
  type PartQuantityUnit,
  type PartRole,
  type PartSpec,
  type PartSpecPart,
  type PlanBoq,
  type PlanCabinetRun,
  type QuotationUnit,
} from '@tatva/contracts';
import { cabinetHardware, hingesFor } from '../../modules/hardware';
import { moduleParts, runParts, sheetCounts, shutterMaterial } from '../../modules/parts';
import { CODE_FINISHES, finishById, type FinishInfo } from '../finishes';
import { cabinetPartRole } from './cabinet';
import { freeCabinetFamily, freeCabinetRun, freeCabinetSize } from './families/free-cabinet';
import { partGeometryKey } from './spec-hash';

/**
 * AHS-P09.2: quantity lines for a modelled piece or a cabinet run, from the formulas of doc 22
 * section 3. Inputs are the part spec, the cabinet cut list (`moduleParts`) and the hardware list
 * (`cabinetHardware`), never the executor mesh: faceted curves would understate areas (doc 11), so
 * this module imports no GLB reader, executor or export code (MAT-06, tested on the import graph).
 *
 * Every line is an estimate and says so (`PART_QUANTITY_LABEL`). A figure Tatva has not sourced (an
 * edge allowance, a waste factor, a fastener count per joint, a board density) is a separate line
 * with status `to_be_sourced` and a null quantity; totals never count it, and no placeholder number
 * is ever multiplied in. No price, no yield beyond the existing `sheetCounts` assumption, no nesting,
 * no supplier's count, no manufacturing or structural claim.
 *
 * Q-BOARD-AREA@1 and Q-SHEETS@1 are `sheetCounts` output, unchanged (MAT-01). Hinges, runners,
 * handles and legs of a cabinet are `cabinetHardware` lines (counts are decided there, once).
 */

/** The version of each formula. A bump changes the line id, so an estimate frozen earlier goes stale. */
export const PART_QUANTITY_VERSIONS: Readonly<Record<PartQuantityFormula, number>> = {
  'Q-BOARD-AREA': 1,
  'Q-SHEETS': 1,
  'Q-EDGE-LEN': 1,
  'Q-LAM-AREA': 1,
  'Q-VENEER-AREA': 1,
  'Q-HINGE': 1,
  'Q-SLIDE': 1,
  'Q-HANDLE': 1,
  'Q-LEG': 1,
  'Q-FASTENER': 1,
  'Q-GLASS-AREA': 1,
  'Q-SOLID-VOL': 1,
};

/** Formulas written down but not built, with the figure they wait for. */
export const PENDING_QUANTITY_FORMULAS = [
  {
    formula_id: 'Q-HINGE',
    formula_version: 2,
    waits_for:
      'a sourced board density, to turn a door area into a door weight (doc 22 section 3); until then Q-HINGE@1 counts by door height',
  },
] as const;

/** What the lines are for: a modelled piece (its spec) or a cabinet or wardrobe run. */
export type QuantitySubject =
  { kind: 'piece'; object_id: string; spec: PartSpec } | { kind: 'run'; run: PlanCabinetRun };

export interface QuantityContext {
  plan_version: number;
  /** The piece's `specHash`, or a run's `runHash`. Never an executor version (MAT-05). */
  spec_hash: string;
  /** The finish list (the catalogue's, else the code list), for a finish's family. */
  finishes?: readonly FinishInfo[];
}

const NOT_BOARD: ReadonlySet<PartRole> = new Set([
  'handle',
  'hanging_rod',
  'hinge',
  'slide',
  'dowel',
  'glass',
  // A drawer box is one solid tray, not a cut panel (AHS-P04.7 decision 6).
  'drawer_box',
]);
const NOT_SOLID: ReadonlySet<PartRole> = new Set([
  'handle',
  'hanging_rod',
  'hinge',
  'slide',
  'dowel',
  'glass',
]);
const FRONT_ROLES: ReadonlySet<PartRole> = new Set(['door', 'front']);
const NO_EDGES: CabinetEdges = { l1: false, l2: false, w1: false, w2: false };

const r3 = (v: number) => Math.round(v * 1000) / 1000;
const r6 = (v: number) => Math.round(v * 1e6) / 1e6;
const uniq = (xs: readonly string[]) => [...new Set(xs)];
const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

const EDGE_ALLOWANCE_BASIS =
  'To be sourced: the extra band length per edge for trimming; no figure is sourced, so none is added.';
const WASTE_BASIS = (what: string) =>
  `To be sourced: a waste factor for ${what}; no figure is sourced, so none is added.`;
const FASTENER_BASIS =
  'To be sourced: screws, cams and dowels per joint are to be confirmed by the maker; no count per joint is sourced (doc 22 section 3).';

/** The input check (PS-05): every part has a solid with positive extents. Null when all pass. */
export function quantityInputIssue(parts: readonly PartSpecPart[]): string | null {
  for (const p of parts) {
    const s = copyBox(p);
    if (!s || s.size.some((v) => !(v > 0)))
      return `PS-05 part ${p.id} has no solid with positive extents`;
  }
  return null;
}

/** One copy's box size (solid ops only; cuts never grow it) and the copies its arrays make. */
function copyBox(p: PartSpecPart): { size: [number, number, number]; copies: number } | null {
  let min: number[] | null = null;
  let max: number[] | null = null;
  let copies = 1;
  for (const op of p.ops) {
    if (op.op === 'array') {
      copies *= op.n;
      continue;
    }
    const b = partOpBoxMm(op);
    if (!b) continue;
    min = min ? min.map((v, i) => Math.min(v, b.min[i]!)) : [...b.min];
    max = max ? max.map((v, i) => Math.max(v, b.max[i]!)) : [...b.max];
  }
  if (!min || !max) return null;
  return { size: [max[0]! - min[0]!, max[1]! - min[1]!, max[2]! - min[2]!], copies };
}

/** The face of a board part (the box without the board side), longer side first, or null. */
function boardFace(p: PartSpecPart): { length: number; width: number; copies: number } | null {
  const b = copyBox(p);
  if (!b || p.board_mm === null) return null;
  const k = b.size.indexOf(p.board_mm);
  if (k < 0) return null;
  const [length, width] = b.size.filter((_, a) => a !== k).sort((x, y) => y - x);
  return { length: length!, width: width!, copies: b.copies };
}

class Lines {
  readonly out: PartQuantityLine[] = [];
  constructor(
    private readonly object: string,
    private readonly ctx: QuantityContext,
  ) {}
  add(
    formula_id: PartQuantityFormula,
    subject: string,
    quantity: number | null,
    unit: PartQuantityUnit,
    basis: string,
    inputs: readonly string[],
  ) {
    const formula_version = PART_QUANTITY_VERSIONS[formula_id];
    const head = `q|${this.object}|${formula_id}@${formula_version}|`;
    this.out.push({
      // At most 120 characters: an estimate line's `boq_line_id` takes no more.
      id: head + slug(subject).slice(0, Math.max(0, 120 - head.length)),
      formula_id,
      formula_version,
      subject: subject.slice(0, 200),
      quantity,
      unit,
      basis: basis.slice(0, 600),
      inputs: uniq(inputs).slice(0, 500),
      plan_version: this.ctx.plan_version,
      spec_hash: this.ctx.spec_hash,
      status: quantity === null ? 'to_be_sourced' : 'estimate',
      label: PART_QUANTITY_LABEL,
    });
  }
}

/** Q-BOARD-AREA@1 and Q-SHEETS@1: `sheetCounts` rows, verbatim (MAT-01). */
function boardLines(
  L: Lines,
  cut: readonly CabinetPart[],
  inputsOf: (rows: readonly CabinetPart[]) => string[],
) {
  for (const s of sheetCounts(cut)) {
    const rows = cut.filter((p) => p.material === s.material && p.thickness_mm === s.thickness_mm);
    const subject = `${s.material}, ${s.thickness_mm} mm`;
    L.add('Q-BOARD-AREA', subject, s.parts_area_m2, 'sq_m', s.basis, inputsOf(rows));
    L.add('Q-SHEETS', subject, s.sheets, 'sheet', s.basis, inputsOf(rows));
  }
}

/** Q-EDGE-LEN@1 from the banded-edge flags a cut list stores, one line per band (it follows the face). */
function edgeLines(
  L: Lines,
  cut: readonly CabinetPart[],
  inputsOf: (rows: readonly CabinetPart[]) => string[],
) {
  const by = new Map<string, { mm: number; rows: CabinetPart[] }>();
  for (const p of cut) {
    const n = (e: boolean) => (e ? 1 : 0);
    const mm =
      ((n(p.edges.l1) + n(p.edges.l2)) * p.length_mm +
        (n(p.edges.w1) + n(p.edges.w2)) * p.width_mm) *
      p.quantity;
    if (mm <= 0) continue;
    const row = by.get(p.material) ?? { mm: 0, rows: [] };
    row.mm += mm;
    row.rows.push(p);
    by.set(p.material, row);
  }
  for (const [material, { mm, rows }] of by)
    L.add(
      'Q-EDGE-LEN',
      `Edge band on ${material}`,
      r3(mm / 1000),
      'running_m',
      'Estimate: (l1 + l2) x length + (w1 + w2) x width per banded part, times quantity, from the cut list flags; no allowance per edge.',
      inputsOf(rows),
    );
  if (by.size)
    L.add(
      'Q-EDGE-LEN',
      'Edge band allowance per edge',
      null,
      'running_m',
      EDGE_ALLOWANCE_BASIS,
      [],
    );
}

const HW_FORMULA: Partial<
  Record<CabinetHardwareLine['item'], [PartQuantityFormula, PartQuantityUnit]>
> = {
  hinge: ['Q-HINGE', 'nos'],
  drawer_channel: ['Q-SLIDE', 'pair'],
  handle: ['Q-HANDLE', 'nos'],
  leg: ['Q-LEG', 'nos'],
};
const HW_BASIS: Record<string, string> = {
  'Q-HINGE':
    'Estimate (Tatva assumption): hingesFor by shutter height, two up to 900 mm, three up to 1,600 mm, else four.',
  'Q-SLIDE':
    'Estimate (Tatva assumption): one runner pair per drawer, length the next 50 mm step at least 50 mm short of the carcass depth.',
  'Q-HANDLE': 'Estimate (Tatva assumption): one handle per shutter or drawer front.',
  'Q-LEG': 'Estimate (Tatva assumption): four legs per floor carcass, six from 900 mm wide.',
};

/** Q-HINGE, Q-SLIDE, Q-HANDLE and Q-LEG from the cabinet hardware list (other items are not formulas). */
function hardwareLines(L: Lines, hw: readonly CabinetHardwareLine[], inputs: readonly string[]) {
  for (const h of hw) {
    const f = HW_FORMULA[h.item];
    if (f) L.add(f[0], h.description, h.quantity, f[1], HW_BASIS[f[0]]!, inputs);
  }
}

/** The family a finish id belongs to (laminate, veneer, wood, ...), or null when not in the list. */
const familyOf = (id: string | null, ctx: QuantityContext) =>
  id ? (finishById(id, ctx.finishes ?? CODE_FINISHES)?.family ?? null) : null;

interface Face {
  part: string;
  role: PartRole;
  finish: string | null;
  area_mm2: number;
}

/**
 * Q-LAM-AREA@1 and Q-VENEER-AREA@1: the outer face of every board part whose finish is a laminate
 * (or veneer); a door or drawer front adds its inner face as a separate balancing line. The finish
 * family comes from the finish list; a part with no finish, or a code the list does not hold, has
 * no line (its class is not stated).
 */
function faceLines(L: Lines, faces: readonly Face[], ctx: QuantityContext) {
  for (const [formula, family, word] of [
    ['Q-LAM-AREA', 'laminate', 'laminate'],
    ['Q-VENEER-AREA', 'veneer', 'veneer'],
  ] as const) {
    const by = new Map<string, { outer: number; inner: number; parts: string[]; inn: string[] }>();
    for (const f of faces) {
      if (familyOf(f.finish, ctx) !== family) continue;
      const row = by.get(f.finish!) ?? { outer: 0, inner: 0, parts: [], inn: [] };
      row.outer += f.area_mm2;
      row.parts.push(f.part);
      if (FRONT_ROLES.has(f.role)) {
        row.inner += f.area_mm2;
        row.inn.push(f.part);
      }
      by.set(f.finish!, row);
    }
    for (const [finish, r] of by) {
      L.add(
        formula,
        `${finish}, outer faces`,
        r3(r.outer / 1e6),
        'sq_m',
        `Estimate: the outer face of each board part finished in this ${word}, from the part sizes; no waste added.`,
        r.parts,
      );
      if (r.inner > 0)
        L.add(
          formula,
          `${finish}, inner balancing faces of doors and fronts`,
          r3(r.inner / 1e6),
          'sq_m',
          `Estimate: the inside face of each door and drawer front in this ${word}, as a balancing sheet; no waste added.`,
          r.inn,
        );
    }
    if (by.size) L.add(formula, `${word} waste`, null, 'sq_m', WASTE_BASIS(`${word} sheets`), []);
  }
}

/** Q-GLASS-AREA@1 (role glass: the two larger sides, by thickness) and Q-SOLID-VOL@1 (wood finish, no board). */
function pieceOnlyLines(
  L: Lines,
  parts: readonly PartSpecPart[],
  links: ReadonlyMap<string, PartMaterialLink>,
  ctx: QuantityContext,
) {
  const glass = new Map<number, { mm2: number; parts: string[] }>();
  const wood = new Map<string, { mm3: number; parts: string[] }>();
  for (const p of parts) {
    const b = copyBox(p)!;
    const s = [...b.size].sort((x, y) => x - y);
    if (p.role === 'glass') {
      const row = glass.get(s[0]!) ?? { mm2: 0, parts: [] };
      row.mm2 += s[1]! * s[2]! * b.copies;
      row.parts.push(p.id);
      glass.set(s[0]!, row);
      continue;
    }
    if (p.board_mm !== null || NOT_SOLID.has(p.role)) continue;
    const finish = links.get(p.id)?.face_finish ?? null;
    if (familyOf(finish, ctx) !== 'wood') continue;
    const row = wood.get(finish!) ?? { mm3: 0, parts: [] };
    row.mm3 += s[0]! * s[1]! * s[2]! * b.copies;
    row.parts.push(p.id);
    wood.set(finish!, row);
  }
  for (const [t, r] of glass)
    L.add(
      'Q-GLASS-AREA',
      `Glass ${t} mm`,
      r3(r.mm2 / 1e6),
      'sq_m',
      'Estimate: the face of each glass part (its two larger sides) from the part sizes.',
      r.parts,
    );
  for (const [finish, r] of wood)
    L.add(
      'Q-SOLID-VOL',
      `Solid wood, ${finish}`,
      r6(r.mm3 / 1e9),
      'cu_m',
      'Estimate: the box volume of each solid part finished in wood, from the part spec, never the mesh; no waste added.',
      r.parts,
    );
  if (wood.size)
    L.add('Q-SOLID-VOL', 'Solid wood waste', null, 'cu_m', WASTE_BASIS('solid wood'), []);
}

/** True when the stored free cabinet is exactly what its generator writes for its params. */
function freeCabinetMatch(spec: PartSpec) {
  if (spec.family !== 'free_cabinet' || spec.family_version !== freeCabinetFamily.version)
    return null;
  const { params } = freeCabinetFamily.resolve(spec.params);
  if (!params) return null;
  const gen = freeCabinetFamily.parts(params);
  const key = (p: PartSpecPart) => `${p.id}|${p.role}|${p.board_mm}|${partGeometryKey(p)}`;
  const want = gen.map(key).sort().join('\n');
  return spec.parts.map(key).sort().join('\n') === want ? params : null;
}

function pieceLines(
  object_id: string,
  spec: PartSpec,
  linkList: readonly PartMaterialLink[],
  ctx: QuantityContext,
): PartQuantityLine[] {
  if (quantityInputIssue(spec.parts)) return [];
  const L = new Lines(object_id, ctx);
  const links = new Map(linkList.map((l) => [l.part_id, l]));
  const faces: Face[] = [];
  const cut: CabinetPart[] = [];
  const unmeasured: string[] = [];
  for (const p of spec.parts) {
    if (NOT_BOARD.has(p.role) || p.board_mm === null) continue;
    const f = boardFace(p);
    if (!f) {
      unmeasured.push(p.id);
      continue;
    }
    faces.push({
      part: p.id,
      role: p.role,
      finish: links.get(p.id)?.face_finish ?? null,
      area_mm2: f.length * f.width * f.copies,
    });
    const label = links.get(p.id)?.board_label ?? 'Board, kind not chosen';
    cut.push({
      run_id: object_id,
      module_id: p.id,
      name: p.role,
      material: `${label} ${p.board_mm} mm`,
      thickness_mm: p.board_mm,
      length_mm: f.length,
      width_mm: f.width,
      quantity: f.copies,
      // The cut list knows length grain or none; a width grain is read as length (the face is turned).
      grain: p.grain === 'none' ? 'none' : 'length',
      edges: NO_EDGES,
    });
  }

  const fc = freeCabinetMatch(spec);
  if (fc) {
    // The piece is the kitchen base module at typed sizes: its cut list, flags and hardware are the
    // cabinet's own (`moduleParts`, `cabinetHardware` with the typed size).
    const run = freeCabinetRun(fc);
    const size = freeCabinetSize(fc);
    const cabinetCut = moduleParts(run, run.modules[0]!, size);
    const idsOf = (rows: readonly CabinetPart[]) => {
      const roles = new Set(rows.map((r) => cabinetPartRole(r.name)));
      return spec.parts.filter((p) => roles.has(p.role)).map((p) => p.id);
    };
    boardLines(L, cabinetCut, idsOf);
    edgeLines(L, cabinetCut, idsOf);
    hardwareLines(
      L,
      cabinetHardware([run], () => size),
      spec.parts.filter((p) => FRONT_ROLES.has(p.role)).map((p) => p.id),
    );
  } else {
    boardLines(L, cut, (rows) => rows.map((r) => r.module_id));
    if (cut.length)
      L.add(
        'Q-EDGE-LEN',
        'Edge band, banded edges not recorded',
        null,
        'running_m',
        'To be sourced: this family does not record which edges are banded, so no length is computed.',
        cut.map((r) => r.module_id),
      );
    const doors = spec.parts.filter((p) => p.role === 'door');
    const fronts = spec.parts.filter((p) => FRONT_ROLES.has(p.role));
    const count = (ps: readonly PartSpecPart[], each: (p: PartSpecPart) => number) =>
      ps.reduce((t, p) => t + each(p) * copyBox(p)!.copies, 0);
    const hinges = count(doors, (p) => hingesFor(copyBox(p)!.size[2]));
    if (hinges > 0)
      L.add(
        'Q-HINGE',
        'Concealed hinge',
        hinges,
        'nos',
        `${HW_BASIS['Q-HINGE']} Each door part is taken as hinged, its height its vertical size.`,
        doors.map((p) => p.id),
      );
    const drawers = spec.parts.filter((p) => p.role === 'drawer_box');
    const pairs = count(drawers, () => 1);
    if (pairs > 0)
      L.add(
        'Q-SLIDE',
        'Drawer runner pair',
        pairs,
        'pair',
        'Estimate (Tatva assumption): one runner pair per drawer box; the length follows the drawer and is not snapped to a maker range.',
        drawers.map((p) => p.id),
      );
    const handles = count(fronts, () => 1);
    if (handles > 0)
      L.add(
        'Q-HANDLE',
        'Handle',
        handles,
        'nos',
        HW_BASIS['Q-HANDLE']!,
        fronts.map((p) => p.id),
      );
    const legs = spec.parts.filter((p) => p.role === 'leg');
    const legN = count(legs, () => 1);
    if (legN > 0)
      L.add(
        'Q-LEG',
        'Leg',
        legN,
        'nos',
        'Estimate: the leg parts the spec draws, counted.',
        legs.map((p) => p.id),
      );
  }
  if (unmeasured.length)
    L.add(
      'Q-BOARD-AREA',
      'Board parts with no side equal to their board',
      null,
      'sq_m',
      'To be sourced: these parts have no side equal to their board thickness, so their face is not known.',
      unmeasured,
    );
  faceLines(L, faces, ctx);
  pieceOnlyLines(L, spec.parts, links, ctx);
  L.add(
    'Q-FASTENER',
    'Screws, cams and dowels',
    null,
    'nos',
    FASTENER_BASIS,
    spec.parts.map((p) => p.id),
  );
  return L.out;
}

function runLines(run: PlanCabinetRun, ctx: QuantityContext): PartQuantityLine[] {
  const L = new Lines(run.id, ctx);
  const cut = runParts(run);
  const modulesOf = (rows: readonly CabinetPart[]) => rows.map((r) => r.module_id);
  boardLines(L, cut, modulesOf);
  edgeLines(L, cut, modulesOf);
  hardwareLines(
    L,
    cabinetHardware([run]),
    run.modules.map((m) => m.id),
  );
  const shutter = shutterMaterial(run);
  const faces: Face[] = cut
    .filter((p) => p.material === shutter)
    .map((p) => ({
      part: p.module_id,
      role: cabinetPartRole(p.name) ?? 'other',
      finish: run.shutter_finish,
      area_mm2: p.length_mm * p.width_mm * p.quantity,
    }));
  faceLines(L, faces, ctx);
  if (cut.length)
    L.add(
      'Q-FASTENER',
      'Screws, cams and dowels',
      null,
      'nos',
      FASTENER_BASIS,
      run.modules.map((m) => m.id),
    );
  return L.out;
}

/**
 * The quantity lines of a modelled piece (with its AHS-P09.1 material links, in any order) or of a
 * cabinet or wardrobe run (its links are not needed: the run names its board and shutter finish).
 * A piece that fails the PS-05 input check has no lines.
 */
export function quantityLines(
  subject: QuantitySubject,
  links: readonly PartMaterialLink[],
  ctx: QuantityContext,
): PartQuantityLine[] {
  return subject.kind === 'piece'
    ? pieceLines(subject.object_id, subject.spec, links, ctx)
    : runLines(subject.run, ctx);
}

export interface PartQuantityTotal {
  formula_id: PartQuantityFormula;
  unit: PartQuantityUnit;
  quantity: number;
  lines: number;
}

/** Totals per formula and unit over `estimate` lines only; `to_be_sourced` lines never count. */
export function partQuantityTotals(lines: readonly PartQuantityLine[]): PartQuantityTotal[] {
  const by = new Map<string, PartQuantityTotal>();
  for (const l of lines) {
    if (l.status !== 'estimate' || l.quantity === null) continue;
    const k = `${l.formula_id}|${l.unit}`;
    const t = by.get(k) ?? { formula_id: l.formula_id, unit: l.unit, quantity: 0, lines: 0 };
    t.quantity = r6(t.quantity + l.quantity);
    t.lines += 1;
    by.set(k, t);
  }
  return [...by.values()];
}

const BOQ_UNIT: Partial<Record<PartQuantityUnit, QuotationUnit>> = {
  sq_m: 'sq_m',
  running_m: 'running_m',
  nos: 'nos',
  sheet: 'nos',
  pair: 'set',
};

/**
 * The estimate lines as BOQ home lines, so `estimateStaleness` (W3.07) can compare an estimate
 * frozen from them with today's lines: a formula version is part of the line id, so a bumped
 * formula reads as the old line removed and a new one added once the plan version moves. Volume
 * lines have no quotation unit and are left out.
 */
export function quantityBoq(
  lines: readonly PartQuantityLine[],
  at: { plan_id: string; version: number; generated_at: string },
): PlanBoq {
  const home_lines: BoqLine[] = [];
  for (const l of lines) {
    const unit = BOQ_UNIT[l.unit];
    if (l.status !== 'estimate' || l.quantity === null || !unit) continue;
    home_lines.push({
      id: l.id,
      category: 'furniture',
      item: l.subject.slice(0, 120),
      quantity: l.quantity,
      unit,
      formula: `${l.formula_id}@${l.formula_version}: ${l.basis}`.slice(0, 600),
      depends_on_state: null,
      source_counts: {
        user: 0,
        ai_estimate: 0,
        extracted: 0,
        calibrated: 0,
        sensor: 0,
        site_verified: 0,
      },
      caution: false,
    });
  }
  return {
    schema: BOQ_SCHEMA,
    plan_id: at.plan_id,
    version: at.version,
    title: 'Quantity estimate',
    generated_at: at.generated_at,
    unit_preference: 'metric',
    rooms: [],
    home_lines: home_lines.slice(0, 200),
    notes: [PART_QUANTITY_LABEL],
    disclaimer: BOQ_DISCLAIMER,
  };
}

/**
 * Frozen quantity line ids whose formula now has another version (same object, formula and
 * subject). This catches a formula bump even at the same plan version, which `estimateStaleness`
 * does not look at (it skips lines at the current version).
 */
export function quantityFormulaChanges(
  frozenIds: readonly string[],
  now: readonly PartQuantityLine[],
): { id: string; formula_id: string; from_version: number; to_version: number }[] {
  const parse = (id: string) => {
    const m = /^q\|(.*)\|(Q-[A-Z-]+)@(\d+)\|(.*)$/.exec(id);
    return m ? { object: m[1]!, formula: m[2]!, version: Number(m[3]), key: m[4]! } : null;
  };
  const current = new Map<string, number>();
  for (const l of now) {
    const p = parse(l.id);
    if (p) current.set(`${p.object}|${p.formula}|${p.key}`, p.version);
  }
  const out: { id: string; formula_id: string; from_version: number; to_version: number }[] = [];
  for (const id of frozenIds) {
    const p = parse(id);
    const v = p ? current.get(`${p.object}|${p.formula}|${p.key}`) : undefined;
    if (p && v !== undefined && v !== p.version)
      out.push({ id, formula_id: p.formula, from_version: p.version, to_version: v });
  }
  return out;
}

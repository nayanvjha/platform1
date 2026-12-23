import type { PlanScene } from '@tatva/contracts';
import {
  analysePlan,
  canonicalGeometry,
  planBounds,
  planDxfByLevel,
  planIfc,
  planSvg,
  planToGlb,
  sceneGeometryHash,
  wallFaces,
  type CanonicalElement,
} from '@tatva/design';
import { readDxf } from './readers/read-dxf';
import { readGlb } from './readers/read-glb';
import { readIfc } from './readers/read-ifc';
import { readSvg } from './readers/read-svg';

/**
 * PS-04 (FR-6, FR-9): `checkConsistency(scene)` writes the GLB, IFC, DXF and SVG of a plan, reads
 * each file back with a reader that is not the writer, and compares it with `canonicalGeometry`,
 * both ways: every corner of the plan's element is on what the file draws for that element, and
 * every corner the file draws is on or in the plan's element. One entry per format: ids expected and
 * found, missing and extra ids, the largest difference in millimetres, and the failures in words
 * with the element they are about. TEST FIXTURE only (never imported by production code).
 *
 * What each format says about an element:
 * - GLB: wall, floor and furniture ids in the node extras, with their solids.
 * - IFC: wall, opening and floor ids as the Tag. The bodies of walls; a slab follows the room's
 *   centre-line outline (an IFC drawing convention here), so a floor is checked by id.
 * - DXF: wall piece, floor and column ids with their lines; furniture ids at their centre.
 * - SVG: wall ids with their polygons.
 * - GLB, IFC and DXF name the scene's `sceneGeometryHash` (AC-8); a drawing has nowhere to.
 */

export interface FormatReport {
  elements_expected: number;
  elements_found: number;
  missing_ids: string[];
  extra_ids: string[];
  /** The largest distance found, to a tenth of a millimetre. */
  max_vertex_diff_mm: number;
  hash_in_file: boolean | null;
  failures: string[];
}
export interface ConsistencyReport {
  plan: string;
  geometry_hash: string;
  glb: FormatReport;
  ifc: FormatReport;
  dxf: FormatReport;
  svg: FormatReport;
  ok: boolean;
}

type Pt = [number, number];
type Seg = [Pt, Pt];
/** Keyed `<kind>:<element id>`. */
type Shapes = Map<string, Seg[]>;
const NOW = '2026-12-19T00:00:00.000Z';
const LIMIT_MM = 1;

function toSegment([x, y]: Pt, [[ax, ay], [bx, by]]: Seg): number {
  const dx = bx - ax;
  const dy = by - ay;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(x - (ax + t * dx), y - (ay + t * dy));
}
/** Even-odd over the element's outlines (pieces of one wall touch, never overlap). */
function inside([x, y]: Pt, segs: Seg[]): boolean {
  let odd = false;
  for (const [[ax, ay], [bx, by]] of segs)
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) odd = !odd;
  return odd;
}
const sides = (poly: Pt[]): Seg[] => poly.map((a, k) => [a, poly[(k + 1) % poly.length]!]);
const add = (m: Shapes, key: string, segs: Seg[]) => m.set(key, [...(m.get(key) ?? []), ...segs]);
const cutsOf = (canon: CanonicalElement[]): Pt[] =>
  canon.filter((c) => c.kind === 'opening').flatMap((c) => c.polygon_mm);
const wallOf = (pieceId: string) => pieceId.split('#')[0]!;

/** Pieces lying wholly inside their openings: a drawing at floor height has nothing to draw. */
function hollowPieces(scene: PlanScene): Set<string> {
  return new Set(
    scene.levels.flatMap((l) =>
      wallFaces(scene, analysePlan(scene, l.id), l.id)
        .faces.filter((f) => f.solids.length === 0)
        .map((f) => `${f.wall_id}#${f.piece}`),
    ),
  );
}

function compare(
  label: string,
  want: Shapes,
  got: Shapes,
  hashInFile: boolean | null,
  options: {
    idOnly?: (key: string) => boolean;
    may_miss?: Set<string>;
    solids?: boolean;
    /** Where a solid is cut at an opening. */
    at?: Pt[];
    cuts?: Pt[];
  } = {},
): FormatReport {
  const missing = [...want.keys()].filter((k) => !got.has(k) && !options.may_miss?.has(k)).sort();
  const extra = [...got.keys()].filter((k) => !want.has(k)).sort();
  const failures: string[] = [];
  let worst = 0;
  for (const [key, plan] of [...want].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const file = got.get(key);
    if (!file?.length || options.idOnly?.(key)) continue;
    const near = (p: Pt, segs: Seg[]) => Math.min(...segs.map((q) => toSegment(p, q)));
    // A solid cut at an opening or a join has corners inside its wall; that is still its wall. A cut
    // at an opening is at the plan's own opening corner: both are whole millimetres, so on an angled
    // wall that corner can stand a little off the wall's drawn line.
    const cut = (p: Pt) =>
      Math.min(Infinity, ...(options.at ?? []).map((q) => Math.hypot(p[0] - q[0], p[1] - q[1])));
    const stray = (p: Pt) =>
      options.solids && inside(p, plan) ? 0 : Math.min(near(p, plan), cut(p));
    // A drawing has corners only where the plan has one: its own, or where an opening is cut.
    const known = options.cuts ? [...plan.flat(), ...options.cuts] : null;
    const placed = (p: Pt) =>
      known ? Math.min(...known.map((q) => Math.hypot(p[0] - q[0], p[1] - q[1]))) : stray(p);
    const off = Math.max(
      ...plan.flat().map((p) => near(p, file)),
      ...file.flat().map((p) => placed(p)),
    );
    worst = Math.max(worst, off);
    if (off > LIMIT_MM)
      failures.push(`${label}: ${key} is ${off.toFixed(1)} mm off (limit ${LIMIT_MM} mm)`);
  }
  if (missing.length) failures.push(`${label}: ids missing: ${missing.join(', ')}`);
  if (extra.length) failures.push(`${label}: ids not in the plan: ${extra.join(', ')}`);
  if (hashInFile === false)
    failures.push(`${label}: the file does not name the scene's geometry hash`);
  return {
    elements_expected: want.size,
    elements_found: got.size,
    missing_ids: missing,
    extra_ids: extra,
    max_vertex_diff_mm: Math.round(worst * 10) / 10,
    hash_in_file: hashInFile,
    failures,
  };
}

const own = (e: Record<string, unknown>, key: string) =>
  typeof e[key] === 'string' ? e[key] : null;

async function checkGlb(scene: PlanScene, hash: string): Promise<FormatReport> {
  const bytes = planToGlb(scene, new Map(), new Map(), hash).glb;
  const got: Shapes = new Map();
  for (const e of await readGlb(bytes)) {
    const [wall, room, piece] = ['wall_id', 'room_id', 'furniture_id'].map((k) => own(e.extras, k));
    if (wall) add(got, `wall:${wall}`, e.edges);
    else if (room) add(got, `floor:${room}`, e.edges);
    else if (piece) add(got, `furniture:${piece}`, e.edges);
  }
  const want: Shapes = new Map();
  for (const c of canonicalGeometry(scene)) {
    if (c.kind === 'wall_piece') add(want, `wall:${wallOf(c.id)}`, sides(c.polygon_mm));
    else if (c.kind === 'floor' || c.kind === 'furniture')
      add(want, `${c.kind}:${c.id}`, sides(c.polygon_mm));
  }
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const json = JSON.parse(
    new TextDecoder().decode(bytes.subarray(20, 20 + dv.getUint32(12, true))),
  );
  return compare('GLB', want, got, json.asset?.extras?.geometry_hash === hash, {
    solids: true,
    at: cutsOf(canonicalGeometry(scene)),
  });
}

async function checkIfc(
  scene: PlanScene,
  hash: string,
  mutate?: (text: string) => string,
): Promise<FormatReport> {
  const written = planIfc(scene, { generated_at: NOW, geometry_hash: hash });
  const text = mutate ? mutate(written) : written;
  const KIND = { wall: 'wall', opening: 'opening', slab: 'floor' } as const;
  const got: Shapes = new Map();
  for (const e of await readIfc(text))
    if (e.tag && e.type in KIND)
      add(got, `${KIND[e.type as keyof typeof KIND]}:${e.tag}`, e.outlines.flatMap(sides));
  const want: Shapes = new Map();
  for (const c of canonicalGeometry(scene)) {
    if (c.kind === 'wall_piece') add(want, `wall:${wallOf(c.id)}`, sides(c.polygon_mm));
    else if (c.kind === 'opening' || c.kind === 'floor')
      add(want, `${c.kind}:${c.id}`, sides(c.polygon_mm));
  }
  return compare(
    'IFC',
    want,
    got,
    text.split('\nENDSEC;')[0]!.includes(`geometry_hash ${hash}`),
    // The void is cut deeper than its wall so it always passes through; a slab: see above.
    { idOnly: (k) => !k.startsWith('wall:'), solids: true, at: cutsOf(canonicalGeometry(scene)) },
  );
}

function checkDxf(scene: PlanScene, hash: string, mutate?: (text: string) => string): FormatReport {
  const want: Shapes = new Map();
  const got: Shapes = new Map();
  let hashed = true;
  const maxY = planBounds(scene).maxY;
  const canon = canonicalGeometry(scene);
  const LAYER: Record<string, string> = {
    WALLS: 'wall_piece',
    ROOMS: 'floor',
    STRUCTURE: 'column',
    FURNITURE: 'furniture',
  };
  for (const f of planDxfByLevel(scene, { geometry_hash: hash }).filter((x) => !x.empty)) {
    const read = readDxf(mutate ? mutate(f.dxf) : f.dxf, maxY);
    hashed &&= read.comments.some((c) => c.includes(`geometry_hash ${hash}`));
    for (const c of canon.filter((e) => e.level_id === f.level_id)) {
      if (!Object.values(LAYER).includes(c.kind)) continue;
      if (c.kind === 'furniture') {
        // Drawn as a block of its size placed at the middle of its box.
        const [a, , b] = c.polygon_mm;
        const mid: Pt = [(a![0] + b![0]) / 2, (a![1] + b![1]) / 2];
        add(want, `furniture:${c.id}`, [[mid, mid]]);
      } else add(want, `${c.kind}:${c.id}`, sides(c.polygon_mm));
    }
    for (const e of read.entities) {
      const kind = LAYER[e.layer];
      if (e.id === null || !kind || e.points.length === 0) continue;
      add(got, `${kind}:${e.id}`, [[e.points[0]!, e.points[1] ?? e.points[0]!]]);
    }
  }
  return compare('DXF', want, got, hashed, {
    may_miss: new Set([...hollowPieces(scene)].map((id) => `wall_piece:${id}`)),
    cuts: cutsOf(canon),
  });
}

function checkSvg(scene: PlanScene, mutate?: (text: string) => string): FormatReport {
  const want: Shapes = new Map();
  const got: Shapes = new Map();
  const all = canonicalGeometry(scene);
  const canon = all.filter((c) => c.kind === 'wall_piece');
  const hollow = hollowPieces(scene);
  for (const c of canon) {
    if (hollow.has(c.id)) continue;
    add(want, `wall:${wallOf(c.id)}`, sides(c.polygon_mm));
  }
  for (const level of scene.levels) {
    const text = planSvg(scene, { levelId: level.id });
    for (const p of readSvg(mutate ? mutate(text) : text).polygons)
      if (p.wall_id && p.className.includes('wall-face'))
        add(got, `wall:${p.wall_id}`, sides(p.points));
  }
  return compare('SVG', want, got, null, { cuts: cutsOf(all) });
}

/** `mutate` changes a written file before it is read back: the tests use it to prove a defect is caught. */
export interface Mutations {
  ifc?: (text: string) => string;
  dxf?: (text: string) => string;
  svg?: (text: string) => string;
}

export async function checkConsistency(
  scene: PlanScene,
  name = scene.name,
  mutate: Mutations = {},
): Promise<ConsistencyReport> {
  const geometry_hash = await sceneGeometryHash(scene);
  const glb = await checkGlb(scene, geometry_hash);
  const ifc = await checkIfc(scene, geometry_hash, mutate.ifc);
  const dxf = checkDxf(scene, geometry_hash, mutate.dxf);
  const svg = checkSvg(scene, mutate.svg);
  return {
    plan: name,
    geometry_hash,
    glb,
    ifc,
    dxf,
    svg,
    ok: [glb, ifc, dxf, svg].every((f) => f.failures.length === 0),
  };
}

import type { PlanScene } from '@tatva/contracts';
import {
  canonicalGeometry,
  planDxfByLevel,
  planIfc,
  planToGlb,
  sceneGeometryHash,
} from '@tatva/design';
import { readGlb } from './readers/read-glb';
import { readIfc } from './readers/read-ifc';

/**
 * PS-04 (FR-6): `checkConsistency(scene)` writes the GLB, IFC and DXF of a plan with the geometry
 * hash on, reads each file back with a reader that is not the writer, and compares it with
 * `canonicalGeometry`. One entry per format: ids expected and found, missing and extra ids, the
 * largest vertex difference in whole millimetres, and the failures in words. TEST FIXTURE only (it
 * is never imported by production code).
 *
 * - GLB: wall ids from node extras; every canonical wall corner on an edge of that wall's solids.
 * - IFC: wall Tags; every canonical wall corner on that wall's body outline.
 * - DXF: the TATVA ids on WALLS, ROOMS and STRUCTURE (a plain group reader; corners are checked by
 *   `packages/design/src/plan/export-consistency-dxf.test.ts`, which has the DXF parser).
 * - All three: the file names the scene's `sceneGeometryHash` (AC-8).
 */

export interface FormatReport {
  elements_expected: number;
  elements_found: number;
  missing_ids: string[];
  extra_ids: string[];
  /** Whole millimetres; 0 when the format has no corner check here. */
  max_vertex_diff_mm: number;
  hash_in_file: boolean;
  failures: string[];
}
export interface ConsistencyReport {
  plan: string;
  geometry_hash: string;
  glb: FormatReport;
  ifc: FormatReport;
  dxf: FormatReport;
  ok: boolean;
}

type Pt = [number, number];
const NOW = '2026-12-19T00:00:00.000Z';

function toSegment([x, y]: Pt, [[ax, ay], [bx, by]]: [Pt, Pt]): number {
  const dx = bx - ax;
  const dy = by - ay;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(x - (ax + t * dx), y - (ay + t * dy));
}
const toPolygon = (p: Pt, poly: Pt[]): number =>
  Math.min(...poly.map((a, k) => toSegment(p, [a, poly[(k + 1) % poly.length]!])));

const diff = (want: Set<string>, got: Set<string>) => ({
  missing: [...want].filter((x) => !got.has(x)).sort(),
  extra: [...got].filter((x) => !want.has(x)).sort(),
});

function finish(
  want: Set<string>,
  got: Set<string>,
  worst: number,
  hashInFile: boolean,
  label: string,
): FormatReport {
  const { missing, extra } = diff(want, got);
  const failures: string[] = [];
  if (missing.length) failures.push(`${label}: ids missing: ${missing.join(', ')}`);
  if (extra.length) failures.push(`${label}: ids not in the plan: ${extra.join(', ')}`);
  if (worst > 1) failures.push(`${label}: a vertex is ${worst} mm off (limit 1 mm)`);
  if (!hashInFile) failures.push(`${label}: the file does not name the scene's geometry hash`);
  return {
    elements_expected: want.size,
    elements_found: got.size,
    missing_ids: missing,
    extra_ids: extra,
    max_vertex_diff_mm: Math.round(worst),
    hash_in_file: hashInFile,
    failures,
  };
}

async function checkGlb(scene: PlanScene, hash: string): Promise<FormatReport> {
  const bytes = planToGlb(scene, new Map(), new Map(), hash).glb;
  const els = await readGlb(bytes);
  const edges = new Map<string, [Pt, Pt][]>();
  for (const e of els) {
    const id = e.extras.wall_id;
    if (typeof id === 'string') edges.set(id, [...(edges.get(id) ?? []), ...e.edges]);
  }
  const pieces = canonicalGeometry(scene).filter((c) => c.kind === 'wall_piece');
  let worst = 0;
  for (const c of pieces) {
    const own = edges.get(c.id.split('#')[0]!);
    if (own)
      for (const p of c.polygon_mm)
        worst = Math.max(worst, Math.min(...own.map((s) => toSegment(p, s))));
  }
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const json = JSON.parse(
    new TextDecoder().decode(bytes.subarray(20, 20 + dv.getUint32(12, true))),
  );
  return finish(
    new Set(pieces.map((c) => c.id.split('#')[0]!)),
    new Set(edges.keys()),
    worst,
    json.asset?.extras?.geometry_hash === hash,
    'GLB',
  );
}

async function checkIfc(
  scene: PlanScene,
  hash: string,
  mutate?: (text: string) => string,
): Promise<FormatReport> {
  const written = planIfc(scene, { generated_at: NOW, geometry_hash: hash });
  const text = mutate ? mutate(written) : written;
  const els = await readIfc(text);
  const bodies = new Map<string, Pt[][]>();
  for (const e of els)
    if (e.type === 'wall' && e.tag)
      bodies.set(e.tag, [...(bodies.get(e.tag) ?? []), ...e.outlines]);
  const pieces = canonicalGeometry(scene).filter((c) => c.kind === 'wall_piece');
  let worst = 0;
  for (const c of pieces) {
    const own = bodies.get(c.id.split('#')[0]!);
    if (own)
      for (const p of c.polygon_mm)
        worst = Math.max(worst, Math.min(...own.map((o) => toPolygon(p, o))));
  }
  return finish(
    new Set(pieces.map((c) => c.id.split('#')[0]!)),
    new Set(bodies.keys()),
    worst,
    text.split('\nENDSEC;')[0]!.includes(`geometry_hash ${hash}`),
    'IFC',
  );
}

/** The TATVA ids of one DXF, by layer, read as plain group-code pairs. */
function dxfIds(dxf: string): Map<string, Set<string>> {
  const lines = dxf.split(/\r?\n/);
  const out = new Map<string, Set<string>>();
  let layer = '';
  let app = '';
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = Number(lines[i]);
    const value = lines[i + 1]!;
    if (code === 0) {
      layer = '';
      app = '';
    } else if (code === 8) layer = value;
    else if (code === 1001) app = value;
    else if (code === 1000 && app === 'TATVA') {
      const set = out.get(layer) ?? new Set<string>();
      set.add(value);
      out.set(layer, set);
    }
  }
  return out;
}

function checkDxf(scene: PlanScene, hash: string, mutate?: (text: string) => string): FormatReport {
  const want = new Set<string>();
  const got = new Set<string>();
  let hashed = true;
  const canon = canonicalGeometry(scene);
  const layers = [
    ['WALLS', 'wall_piece'],
    ['ROOMS', 'floor'],
    ['STRUCTURE', 'column'],
  ] as const;
  for (const f of planDxfByLevel(scene, { geometry_hash: hash }).filter((x) => !x.empty)) {
    const dxf = mutate ? mutate(f.dxf) : f.dxf;
    hashed &&= dxf.split('\n')[1]?.includes(`geometry_hash ${hash}`) === true;
    const ids = dxfIds(dxf);
    for (const [layer, kind] of layers) {
      for (const c of canon.filter((e) => e.level_id === f.level_id && e.kind === kind))
        want.add(`${layer}:${c.id}`);
      for (const id of ids.get(layer) ?? []) got.add(`${layer}:${id}`);
    }
  }
  return finish(want, got, 0, hashed, 'DXF');
}

/** `mutate` changes a written file before it is read back: the tests use it to prove a defect is caught. */
export interface Mutations {
  ifc?: (text: string) => string;
  dxf?: (text: string) => string;
}

export async function checkConsistency(
  scene: PlanScene,
  name = scene.name,
  mutate: Mutations = {},
): Promise<ConsistencyReport> {
  const geometry_hash = await sceneGeometryHash(scene);
  const [glb, ifc] = [
    await checkGlb(scene, geometry_hash),
    await checkIfc(scene, geometry_hash, mutate.ifc),
  ];
  const dxf = checkDxf(scene, geometry_hash, mutate.dxf);
  return {
    plan: name,
    geometry_hash,
    glb,
    ifc,
    dxf,
    ok: [glb, ifc, dxf].every((f) => f.failures.length === 0),
  };
}

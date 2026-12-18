import DxfParser from 'dxf-parser';
import { describe, expect, it } from 'vitest';
import { goldenPlanFixtures } from './baseline/plan-fixtures';
import { canonicalGeometry } from './canonical-geometry';
import { planDxfByLevel } from './dxf';
import { planBounds } from './outputs';

/**
 * PS-04 part 2a (FR-5, FR-6, AC-1): every DXF Tatva writes, read back by an independent parser
 * (`dxf-parser`, never the writer), turned back into plan coordinates by the format's documented
 * convention (millimetres; y flipped about the plan's largest y), and compared with the canonical
 * geometry. Room floors must match exactly; every canonical wall corner must be drawn (openings add
 * corners, never remove one). 0 vertex differences above 1 mm. TEST FIXTURES only.
 */

type Vertex = { x: number; y: number };
type Entity = { type: string; layer: string; vertices?: Vertex[] };

type Seg = [[number, number], [number, number]];

/** The LINE entities of one layer, back in plan coordinates. */
function lines(dxf: string, layer: string, maxY: number): Seg[] {
  const parsed = new DxfParser().parseSync(dxf) as unknown as { entities: Entity[] } | null;
  if (!parsed) throw new Error('The parser returned nothing');
  return parsed.entities
    .filter((e) => e.type === 'LINE' && e.layer === layer && (e.vertices?.length ?? 0) >= 2)
    .map((e) => e.vertices!.slice(0, 2).map((v) => [v.x, maxY - v.y]) as Seg);
}
const endpoints = (segs: Seg[]) => new Set(segs.flatMap((s) => s.map(([x, y]) => key(x, y))));

/** Distance from a point to a segment (mm). */
function toSegment([x, y]: [number, number], [[ax, ay], [bx, by]]: Seg): number {
  const dx = bx - ax;
  const dy = by - ay;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(x - (ax + t * dx), y - (ay + t * dy));
}
const key = (x: number, y: number) => `${Math.round(x)},${Math.round(y)}`;
const parseKey = (k: string) => k.split(',').map(Number) as [number, number];

/** The largest distance from a canonical vertex to the nearest drawn one (mm). */
function maxDiff(expected: Set<string>, drawn: Set<string>): number {
  const pts = [...drawn].map(parseKey);
  let worst = 0;
  for (const k of expected) {
    if (drawn.has(k)) continue;
    const [x, y] = parseKey(k);
    worst = Math.max(worst, Math.min(...pts.map(([a, b]) => Math.hypot(a - x, b - y))));
  }
  return worst;
}

interface DxfCheck {
  level: string;
  floors_missing: number;
  floors_extra: number;
  walls_missing: number;
  max_vertex_diff_mm: number;
}

function checkDxf(
  scene: Parameters<typeof canonicalGeometry>[0],
  tamper?: (walls: Seg[]) => Seg[],
): DxfCheck[] {
  const maxY = planBounds(scene).maxY;
  const canon = canonicalGeometry(scene);
  return planDxfByLevel(scene)
    .filter((f) => !f.empty)
    .map((f) => {
      const dxf = f.dxf;
      const mine = canon.filter((e) => e.level_id === f.level_id);
      const floors = new Set(
        mine
          .filter((e) => e.kind === 'floor')
          .flatMap((e) => e.polygon_mm.map(([x, y]) => key(x, y))),
      );
      const walls = new Set(
        mine
          .filter((e) => e.kind === 'wall_piece')
          .flatMap((e) => e.polygon_mm.map(([x, y]) => key(x, y))),
      );
      const drawnFloors = endpoints(lines(dxf, 'ROOMS', maxY));
      const read = lines(dxf, 'WALLS', maxY);
      const wallSegs = tamper ? tamper(read) : read;
      // A wall corner is drawn when it lies on a drawn wall line: a mitred piece's centre-line
      // corner sits on the mitre, which the writer draws as one line.
      const wallGap = (k: string) =>
        Math.min(Infinity, ...wallSegs.map((s) => toSegment(parseKey(k), s)));
      const wallDiffs = [...walls].map(wallGap);
      return {
        level: f.level_name,
        floors_missing: [...floors].filter((k) => !drawnFloors.has(k)).length,
        floors_extra: [...drawnFloors].filter((k) => !floors.has(k)).length,
        walls_missing: wallDiffs.filter((d) => d > 1).length,
        max_vertex_diff_mm: Math.max(maxDiff(floors, drawnFloors), ...wallDiffs, 0),
      };
    });
}

describe('DXF export against the canonical geometry (PS-04 part 2a)', () => {
  const fixtures = goldenPlanFixtures().filter((f) => f.scene.walls.length > 0);

  it.each(fixtures.map((f) => [f.name, f.scene] as const))(
    '%s: floors exact, every wall corner drawn, 0 differences above 1 mm',
    (name, scene) => {
      for (const r of checkDxf(scene)) {
        expect(r, `${name} ${r.level}`).toMatchObject({
          floors_missing: 0,
          floors_extra: 0,
          walls_missing: 0,
        });
        expect(r.max_vertex_diff_mm, `${name} ${r.level}`).toBeLessThanOrEqual(1);
      }
    },
  );

  it('catches a 2 mm error in one wall line (mutation, AC-4)', () => {
    const scene = fixtures.find((f) => f.name === 'one-room')!.scene;
    // Every line through the first drawn corner moves 2 mm, as a writer bug would move it.
    const shift = (walls: Seg[]) => {
      const [[x0, y0]] = walls[0]!;
      return walls.map(
        (s) => s.map(([x, y]) => (x === x0 && y === y0 ? [x + 2, y] : [x, y])) as Seg,
      );
    };
    const r = checkDxf(scene, shift);
    expect(r.some((l) => l.walls_missing > 0)).toBe(true);
    expect(Math.max(...r.map((l) => l.max_vertex_diff_mm))).toBeGreaterThan(1);
  });
});

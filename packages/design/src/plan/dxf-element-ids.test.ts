import DxfParser from 'dxf-parser';
import { describe, expect, it } from 'vitest';
import { BENCHMARK_HOME } from './benchmark-home';
import { goldenPlanFixtures } from './baseline/plan-fixtures';
import { canonicalGeometry } from './canonical-geometry';
import { planDxfByLevel } from './dxf';

/**
 * PS-04 part 8 (FR-4, AC-2): element ids survive in the DXF. Wall pieces, room floors, columns and
 * furniture inserts carry their canonical id as extended data (application TATVA, group 1000),
 * read back with an independent parser. R12 writes none.
 */
type Ent = {
  type: string;
  layer: string;
  extendedData?: { applicationName?: string; customStrings?: string[] };
};
const idsOn = (dxf: string, layer: string): Set<string> => {
  const parsed = new DxfParser().parseSync(dxf) as unknown as { entities: Ent[] };
  const out = new Set<string>();
  for (const e of parsed.entities)
    if (e.layer === layer && e.extendedData?.applicationName === 'TATVA')
      for (const id of e.extendedData.customStrings ?? []) out.add(id);
  return out;
};

describe('DXF element ids (PS-04 part 8)', () => {
  const fixtures = goldenPlanFixtures().filter((f) => f.scene.walls.length > 0);

  it.each(fixtures.map((f) => [f.name, f.scene] as const))(
    '%s: every canonical wall piece, floor and column id is on its layer, nothing extra',
    (name, scene) => {
      const canon = canonicalGeometry(scene);
      for (const f of planDxfByLevel(scene).filter((x) => !x.empty)) {
        const mine = canon.filter((e) => e.level_id === f.level_id);
        const want = (kind: string) =>
          new Set(mine.filter((e) => e.kind === kind).map((e) => e.id));
        expect(idsOn(f.dxf, 'WALLS'), `${name} walls`).toEqual(want('wall_piece'));
        expect(idsOn(f.dxf, 'ROOMS'), `${name} rooms`).toEqual(want('floor'));
        expect(idsOn(f.dxf, 'STRUCTURE'), `${name} columns`).toEqual(want('column'));
        // Furniture: the canonical ids are the furniture ids; every INSERT carries one of them.
        for (const id of idsOn(f.dxf, 'FURNITURE')) expect(want('furniture').has(id)).toBe(true);
      }
    },
  );

  it('furniture inserts carry their furniture id (benchmark home)', () => {
    const canon = canonicalGeometry(BENCHMARK_HOME).filter((e) => e.kind === 'furniture');
    expect(canon.length).toBeGreaterThan(0);
    const found = new Set<string>();
    for (const f of planDxfByLevel(BENCHMARK_HOME))
      for (const id of idsOn(f.dxf, 'FURNITURE')) found.add(id);
    expect(found).toEqual(new Set(canon.map((e) => e.id)));
  });

  it('R12 writes no extended data', () => {
    const scene = fixtures[0]!.scene;
    for (const f of planDxfByLevel(scene, { version: 'R12' })) expect(f.dxf).not.toContain('TATVA');
  });
});

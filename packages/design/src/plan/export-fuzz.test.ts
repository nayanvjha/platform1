import DxfParser from 'dxf-parser';
import fc from 'fast-check';
import { describe, it } from 'vitest';
import { analysePlan } from './analyse';
import { canonicalGeometry, sceneGeometryHash } from './canonical-geometry';
import { planDxfByLevel } from './dxf';
import { planToGlb } from './export-plan-gltf';
import { wallFaces } from './faces';
import { planIfc } from './ifc';
import { anyPlanWithOpeningsArb, failWith, fcOptions } from './robustness/arbitraries';

/**
 * PS-04 part 10 (FR-8, AC-3): random plans of every family (grids, polygons, angled, near
 * degenerate, with openings). For each: the DXF read by `dxf-parser` carries exactly the canonical
 * wall piece, floor and column ids, and the GLB, IFC and DXF each name the scene's geometry hash.
 * 5 runs by default; CI sets `PLAN_FUZZ_RUNS=200`. A failure prints the seed and the plan.
 */
type Ent = { layer: string; extendedData?: { applicationName?: string; customStrings?: string[] } };

const LAYERS = [
  ['WALLS', 'wall_piece'],
  ['ROOMS', 'floor'],
  ['STRUCTURE', 'column'],
] as const;

describe('export consistency on random plans (PS-04 part 10)', () => {
  it('DXF ids equal the canonical ids and every export names the geometry hash', async () => {
    await fc.assert(
      fc.asyncProperty(anyPlanWithOpeningsArb, async ({ plan, family }) => {
        const hash = await sceneGeometryHash(plan);
        const canon = canonicalGeometry(plan);
        for (const f of planDxfByLevel(plan, { geometry_hash: hash }).filter((x) => !x.empty)) {
          if (f.dxf.split('\n')[1]?.includes(`geometry_hash ${hash}`) !== true)
            failWith(`${family}: the DXF does not name the geometry hash`, plan);
          const parsed = new DxfParser().parseSync(f.dxf) as unknown as { entities: Ent[] };
          for (const [layer, kind] of LAYERS) {
            const want = new Set(
              canon.filter((e) => e.level_id === f.level_id && e.kind === kind).map((e) => e.id),
            );
            const got = new Set<string>();
            for (const e of parsed.entities)
              if (e.layer === layer && e.extendedData?.applicationName === 'TATVA')
                for (const id of e.extendedData.customStrings ?? []) got.add(id);
            // A wall piece entirely inside its openings (a door wider than the wall) has no solid
            // to draw: the plan shows the opening only, so no line carries its id.
            const hollow = new Set(
              wallFaces(plan, analysePlan(plan, f.level_id), f.level_id)
                .faces.filter((x) => x.solids.length === 0)
                .map((x) => `${x.wall_id}#${x.piece}`),
            );
            const missing = [...want].filter((x) => !got.has(x) && !hollow.has(x));
            const extra = [...got].filter((x) => !want.has(x));
            if (missing.length || extra.length)
              failWith(`${family}: DXF ${layer} ids differ from the plan`, plan, {
                missing,
                extra,
              });
          }
        }
        const glb = planToGlb(plan, new Map(), new Map(), hash).glb;
        const dv = new DataView(glb.buffer, glb.byteOffset, glb.byteLength);
        const json = JSON.parse(
          new TextDecoder().decode(glb.subarray(20, 20 + dv.getUint32(12, true))),
        );
        if (json.asset?.extras?.geometry_hash !== hash)
          failWith(`${family}: the GLB does not name the geometry hash`, plan);
        const ifc = planIfc(plan, { generated_at: '2026-12-19T00:00:00Z', geometry_hash: hash });
        if (!ifc.split('\nENDSEC;')[0]!.includes(`geometry_hash ${hash}`))
          failWith(`${family}: the IFC does not name the geometry hash`, plan);
      }),
      fcOptions(4401, 5),
    );
  }, 600_000);
});

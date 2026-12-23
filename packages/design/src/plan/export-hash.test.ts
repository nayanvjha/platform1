import DxfParser from 'dxf-parser';
import { describe, expect, it } from 'vitest';
import { goldenPlanFixtures } from './baseline/plan-fixtures';
import { sceneGeometryHash } from './canonical-geometry';
import { planDxfByLevel } from './dxf';
import { planToGlb } from './export-plan-gltf';
import { planIfc } from './ifc';
import { PLAN_RULES_VERSION } from './validate';

/**
 * PS-04 part 6 (FR-2, `mvx_plan_export_hash`): each export names the geometry hash of the scene it
 * was made from, in a place every reader ignores. Absent hash: the bytes are what they were.
 */
const scene = goldenPlanFixtures().find((f) => f.name === 'gen-3bhk-A')!.scene;
const NOW = '2026-12-19T00:00:00Z';

/** The JSON chunk of a GLB, read straight from the container (never through the writer). */
function glbJson(glb: Uint8Array): { asset: { extras?: Record<string, unknown> } } {
  const dv = new DataView(glb.buffer, glb.byteOffset, glb.byteLength);
  const len = dv.getUint32(12, true);
  return JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + len))) as {
    asset: { extras?: Record<string, unknown> };
  };
}

describe('geometry_hash in the exports (PS-04 part 6)', () => {
  it('GLB: asset.extras carries the hash and the rules version; absent gives the same bytes', async () => {
    const hash = await sceneGeometryHash(scene);
    const off = planToGlb(scene).glb;
    expect(glbJson(off).asset.extras).toBeUndefined();
    const on = planToGlb(scene, new Map(), new Map(), hash).glb;
    expect(glbJson(on).asset.extras).toEqual({
      geometry_hash: hash,
      rules_version: PLAN_RULES_VERSION,
    });
    expect(
      Buffer.from(planToGlb(scene, new Map(), new Map(), undefined).glb).equals(Buffer.from(off)),
    ).toBe(true);
  });

  it('IFC: the header description names the hash; absent gives the same text', async () => {
    const hash = await sceneGeometryHash(scene);
    const off = planIfc(scene, { generated_at: NOW });
    const on = planIfc(scene, { generated_at: NOW, geometry_hash: hash });
    expect(off).not.toContain('geometry_hash');
    expect(on.split('\nENDSEC;')[0]).toContain(
      `Tatva geometry_hash ${hash} rules ${PLAN_RULES_VERSION}`,
    );
    expect(on.replace(` Tatva geometry_hash ${hash} rules ${PLAN_RULES_VERSION}.`, '')).toBe(off);
  });

  it.each(['R2000', 'R12'] as const)(
    'DXF %s: a 999 comment before the first section; the parser still reads the drawing',
    async (version) => {
      const hash = await sceneGeometryHash(scene);
      const off = planDxfByLevel(scene, { version });
      const on = planDxfByLevel(scene, { version, geometry_hash: hash });
      for (const [i, f] of on.entries()) {
        expect(off[i]!.dxf).not.toContain('geometry_hash');
        const lines = f.dxf.split('\n');
        expect(lines[0]).toBe('999');
        expect(lines[1]).toBe(`Tatva geometry_hash ${hash} rules ${PLAN_RULES_VERSION}`);
        expect(lines[2]).toBe('0');
        expect(lines[3]).toBe('SECTION');
        expect(f.dxf.slice(f.dxf.indexOf('0\nSECTION'))).toBe(off[i]!.dxf);
        const parsed = new DxfParser().parseSync(f.dxf);
        expect(parsed?.entities.length).toBeGreaterThan(0);
      }
    },
  );
});

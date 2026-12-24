import { describe, expect, it } from 'vitest';
import { geometryHashLine, sceneGeometryHash } from './canonical-geometry';
import { BENCHMARK_HOME } from './benchmark-home';
import { planSvg } from './outputs';

/** PS-04 (FR-2): the SVG's hash is one comment; the drawing itself is byte for byte the same. */
describe('planSvg geometry_hash', () => {
  it('adds exactly one comment line, and nothing when not given', async () => {
    const hash = await sceneGeometryHash(BENCHMARK_HOME);
    const plain = planSvg(BENCHMARK_HOME, { title: true });
    const hashed = planSvg(BENCHMARK_HOME, { title: true, geometry_hash: hash });
    const comment = `<!-- ${geometryHashLine(hash)} -->`;
    expect(plain).not.toContain('geometry_hash');
    expect(hashed.split(comment)).toHaveLength(2);
    expect(hashed.replace(new RegExp(`\\n?${comment}`), '')).toBe(plain);
  });
});

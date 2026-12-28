import type { PlanScene } from '@tatva/contracts';
import { describe, expect, it } from 'vitest';
import { DEFAULT_BRIEF, generateHome, wallGeoms, validatePlan } from '../../index';

/** The outside of the outer walls: how wide and deep the home is on the ground. */
function outside(scene: PlanScene) {
  const outer = [...wallGeoms(scene).values()].filter((g) => g.wall.kind === 'exterior');
  const half = (g: (typeof outer)[number]) => g.wall.thickness_mm / 2;
  const xs = outer.flatMap((g) => [
    g.a.x - half(g),
    g.a.x + half(g),
    g.b.x - half(g),
    g.b.x + half(g),
  ]);
  const ys = outer.flatMap((g) => [
    g.a.y - half(g),
    g.a.y + half(g),
    g.b.y - half(g),
    g.b.y + half(g),
  ]);
  return {
    width: Math.max(...xs) - Math.min(...xs),
    depth: Math.max(...ys) - Math.min(...ys),
    left: Math.min(...xs),
    top: Math.min(...ys),
  };
}

describe('a home drawn from a plot size alone', () => {
  it.each([
    [9_144, 15_240],
    [12_192, 18_288],
  ])('%s by %s mm is exactly that size outside, on every option and floor count', (w, d) => {
    for (const floors of [1, 2]) {
      const r = generateHome(
        {
          ...DEFAULT_BRIEF,
          bedrooms: 2,
          bathrooms: 2,
          plot_width_mm: w,
          plot_depth_mm: d,
          ...(floors === 2
            ? {
                floors: [
                  { bedrooms: 1, bathrooms: 1, kitchen: 'closed' as const, extras: [] },
                  { bedrooms: 2, bathrooms: 2, kitchen: 'none' as const, extras: [] },
                ],
              }
            : {}),
        },
        null,
        { engine: 'v2' },
      );
      if (!r.ok) throw new Error('refused');
      for (const o of r.options) {
        expect(outside(o.scene)).toEqual({ width: w, depth: d, left: 0, top: 0 });
        expect(o.scene.plot?.width.value_mm).toBe(w);
        expect(o.scene.plot?.depth.value_mm).toBe(d);
        expect(validatePlan(o.scene).filter((f) => f.rule_id === 'PL-GEO-05')).toEqual([]);
      }
    }
  });
});

import type { PlanScene } from '@tatva/contracts';
import { applyPlanCommand, PlanCommandError, provenance, type PlanCommand } from '@tatva/design';
import { planFrom, type Seg } from '@tatva/design/dist/plan/fixtures/angled-plans.js';
import { expect, it } from 'vitest';
import { checkConsistency } from './export-consistency';

/**
 * PS-04 (FR-8, AC-3): random homes through the whole checker: GLB, IFC, DXF and SVG written, read
 * back and compared. A grid of 1 to 9 rooms, turned by any angle, with walls of mixed thickness,
 * doors, windows, columns and furniture. 5 runs here; CI sets `PLAN_FUZZ_RUNS=200`. A failure
 * prints its seed: `PLAN_FUZZ_SEED=<seed> PLAN_FUZZ_RUNS=1` runs that home alone.
 */
const RUNS = Number(process.env.PLAN_FUZZ_RUNS ?? 5);
const FIRST = Number(process.env.PLAN_FUZZ_SEED ?? 4_401);

function randomHome(seed: number): PlanScene {
  let state = (seed * 7_919 + 13) % 2_147_483_647;
  const int = (lo: number, hi: number) => {
    state = (state * 48_271) % 2_147_483_647;
    return lo + (state % (hi - lo + 1));
  };
  const line = (n: number) => {
    const at = [0];
    for (let i = 0; i < n; i++) at.push(at[i]! + int(2_400, 5_500));
    return at;
  };
  const [xs, ys] = [line(int(1, 3)), line(int(1, 3))];
  const turn = int(0, 2) === 0 ? 0 : (int(0, 359) * Math.PI) / 180;
  const P = (x: number, y: number) =>
    [
      Math.round(x * Math.cos(turn) - y * Math.sin(turn)),
      Math.round(x * Math.sin(turn) + y * Math.cos(turn)),
    ] as const;
  const segs: Seg[] = [];
  for (const y of ys)
    for (let i = 0; i + 1 < xs.length; i++) segs.push([...P(xs[i]!, y), ...P(xs[i + 1]!, y)]);
  for (const x of xs)
    for (let j = 0; j + 1 < ys.length; j++) segs.push([...P(x, ys[j]!), ...P(x, ys[j + 1]!)]);
  const rooms = xs.slice(1).flatMap((x, i) =>
    ys.slice(1).map((y, j) => ({
      name: `Room ${i}${j}`,
      at: P((xs[i]! + x) / 2, (ys[j]! + y) / 2),
    })),
  );
  let plan = planFrom(segs, rooms, `Random ${seed}`);
  // The editor's own refusals (a door too near a corner) simply leave that piece out.
  const run = (c: PlanCommand) => {
    try {
      plan = applyPlanCommand(plan, c);
    } catch (e) {
      if (!(e instanceof PlanCommandError)) throw e;
    }
  };
  for (const w of [...plan.walls]) {
    run({ type: 'set_wall', id: w.id, thickness_mm: [100, 115, 150, 230][int(0, 3)]! });
    const pick = int(0, 2);
    if (pick < 2)
      run({
        type: 'add_opening',
        opening: {
          wall_id: w.id,
          kind: pick === 0 ? 'door' : 'window',
          offset_mm: int(700, 1_700),
          width_mm: int(600, 1_200),
          height_mm: pick === 0 ? 2_100 : 1_200,
          sill_mm: pick === 0 ? 0 : 900,
          swing: pick === 0 ? 'left' : 'none',
          side: 1,
        },
      });
  }
  return {
    ...plan,
    columns: rooms.slice(0, 3).map((r, i) => ({
      id: `column${i}`,
      level_id: plan.levels[0]!.id,
      x_mm: r.at[0] + 600,
      y_mm: r.at[1] + 300,
      width_mm: 230,
      depth_mm: 300,
      rotation_deg: int(0, 359),
      provenance: provenance('user', 230),
    })),
  };
}

it(`${RUNS} random homes read the same from every format`, async () => {
  let openings = 0;
  let columns = 0;
  for (let i = 0; i < RUNS; i++) {
    const seed = FIRST + i;
    const plan = randomHome(seed);
    openings += plan.openings.length;
    columns += plan.columns.length;
    const r = await checkConsistency(plan);
    const failures = [r.glb, r.ifc, r.dxf, r.svg].flatMap((f) => f.failures);
    expect(failures, `PLAN_FUZZ_SEED=${seed}`).toEqual([]);
  }
  expect(openings).toBeGreaterThan(0);
  expect(columns).toBeGreaterThan(0);
}, 600_000);

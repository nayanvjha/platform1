import { PlanCabinetRun, type CabinetModuleKind } from '@tatva/contracts';
import { MODULE_LIBRARY } from '../../../modules/library';
import { runsFromCandidate } from '../../../modules/from-candidate';
import { analysePlan } from '../../analyse';
import { blank, rect, wallAt } from '../../fixtures/wet-plans';
import { kitchenLayoutCandidates } from '../../kitchen';

/**
 * The Scenario 2 W3.03 and W3.04 run fixtures, shared by the AHS-P09.2 quantity tests and the
 * AHS-P09.3 cut list tests (moved here from `quantities.test.ts`, never copied).
 */
export const baseRun = (over: Partial<PlanCabinetRun> = {}): PlanCabinetRun => ({
  id: 'r',
  level_id: 'l',
  wall_id: 'w',
  side: 'left',
  tier: 'base',
  start_mm: 0,
  length_mm: 600,
  modules: [{ id: 'm1', kind: 'base', width_mm: 600 }],
  carcass: 'bwp_ply',
  board_mm: 18,
  shutter_finish: null,
  hardware: 'standard',
  ...over,
});

// ---- the W3.03 and W3.04 fixtures -----------------------------------------------------------

/** Every module kind at every library width, in its own tier, both hardware grades. */
function moduleRuns(): PlanCabinetRun[] {
  const out: PlanCabinetRun[] = [];
  for (const kind of Object.keys(MODULE_LIBRARY) as CabinetModuleKind[]) {
    if (kind === 'wardrobe') continue;
    for (const width of MODULE_LIBRARY[kind].widths_mm)
      for (const hardware of ['standard', 'soft_close'] as const)
        out.push(
          baseRun({
            id: `${kind}_${width}_${hardware}`,
            tier: MODULE_LIBRARY[kind].tier,
            length_mm: width,
            modules: [{ id: 'm1', kind, width_mm: width }],
            hardware,
            // A W3.01 code on one grade, a laminate finish id on the other.
            shutter_finish: hardware === 'standard' ? 'LAM-0001' : 'white-laminate',
          }),
        );
  }
  return out;
}

/** The kitchen layout candidates of a 3,600 by 2,400 kitchen, as runs (cabinet-pin's fixture). */
export function kitchenRuns(): PlanCabinetRun[] {
  const p = rect(blank(), 0, 0, 3_600, 2_400, 'Kitchen', 'kitchen');
  const an = analysePlan(p);
  return kitchenLayoutCandidates(p, an, p.rooms[0]!.id)
    .candidates.filter((c) => c.fits)
    .flatMap((c, i) => runsFromCandidate(c, an, p.levels[0]!.id, `k${i}`).runs);
}

/** Hinged and sliding wardrobes with every inside (wardrobe-pin's fixture). */
function wardrobeRuns(): PlanCabinetRun[] {
  const p = rect(blank(), 0, 0, 3_600, 3_000, 'Bedroom', 'bedroom');
  const w = wallAt(p, 1_800, 0);
  const insides = ['long_hanging', 'double_hanging', 'shelves', 'drawers'] as const;
  return (['hinged', 'sliding'] as const).map((shutter) =>
    PlanCabinetRun.parse({
      ...baseRun({ id: `wr_${shutter}`, level_id: p.levels[0]!.id, wall_id: w.id }),
      side: 'right',
      family: 'wardrobe',
      shutter,
      length_mm: 2_400,
      modules: insides.map((inside, i) => ({
        id: `s${i + 1}`,
        kind: 'wardrobe',
        width_mm: 600,
        inside,
        ...(i % 2 === 0 ? { loft_mm: 450 } : {}),
      })),
    }),
  );
}

export const W3_FIXTURES = [...moduleRuns(), ...kitchenRuns(), ...wardrobeRuns()];

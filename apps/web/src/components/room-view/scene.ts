import type { PlanCabinetRun, PlanScene } from '@tatva/contracts';
import { CODE_FINISHES, DEFAULT_RULES, moduleSize } from '@tatva/design';

export const wardrobesOf = (scene: PlanScene): PlanCabinetRun[] =>
  (scene.cabinet_runs ?? []).filter((r) => r.family === 'wardrobe');
/** The colour of a finish, for a drawing. */
export const swatchOf = (id: string | null): string | null =>
  CODE_FINISHES.find((f) => f.id === id)?.hex ?? null;

/** The free floor in front of a wardrobe, to open its doors and to stand at a drawer. */
export function frontOf(run: PlanCabinetRun): number {
  const doors =
    DEFAULT_RULES[run.shutter === 'sliding' ? 'wardrobe_sliding' : 'wardrobe_hinged'].value_mm;
  if (!run.modules.some((m) => m.kind === 'wardrobe' && m.inside === 'drawers')) return doors;
  const { depth_mm } = moduleSize('wardrobe', run.tier, run);
  return Math.max(doors, depth_mm + DEFAULT_RULES.drawer_standing.value_mm);
}

/** What that floor is for: sliding doors need none to open, but drawers behind them do. */
export function frontFor(run: PlanCabinetRun): string {
  const drawers = run.modules.some((m) => m.kind === 'wardrobe' && m.inside === 'drawers');
  if (run.shutter === 'sliding') return drawers ? 'to pull out drawers' : 'to stand';
  return 'to open';
}

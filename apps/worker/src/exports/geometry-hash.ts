import type { PlanScene } from '@tatva/contracts';
import { sceneGeometryHash } from '@tatva/design';
import type { Sql } from 'postgres';
import { switchOn } from '../switch-on';

/** PS-04: the geometry hash a finished drawing carries, only while `mvx_plan_export_hash` is on. */
export async function exportGeometryHash(
  sql: Sql,
  scene: PlanScene,
): Promise<{ geometryHash?: string }> {
  if (!(await switchOn(sql, 'mvx_plan_export_hash'))) return {};
  // As on the web: a drawing without the hash is better than no drawing.
  try {
    return { geometryHash: await sceneGeometryHash(scene) };
  } catch {
    return {};
  }
}

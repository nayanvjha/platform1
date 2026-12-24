import type { PlanScene } from '@tatva/contracts';
import { sceneGeometryHash } from '@tatva/design';
import type { Sql } from 'postgres';
import { switchOn } from '../switch-on';

/** PS-04: the geometry hash a finished drawing carries, only while `mvx_plan_export_hash` is on. */
export async function exportGeometryHash(
  sql: Sql,
  scene: PlanScene,
): Promise<{ geometryHash?: string }> {
  return (await switchOn(sql, 'mvx_plan_export_hash'))
    ? { geometryHash: await sceneGeometryHash(scene) }
    : {};
}

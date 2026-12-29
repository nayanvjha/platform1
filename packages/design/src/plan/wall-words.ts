import type { PlanScene } from '@tatva/contracts';
import { analysePlan } from './analyse';

/** "The wall of Bedroom and Kitchen", or "A wall" when it bounds no room on this plan any more. */
export function wallWords(scene: PlanScene, wallId: string): string {
  const rooms = new Set<string>();
  for (const level of scene.levels) {
    const an = analysePlan(scene, level.id);
    for (const e of an.edges)
      if (e.wall_id === wallId)
        for (const f of e.faces) {
          const id = f >= 0 ? an.roomOfFace.get(f) : undefined;
          const name = scene.rooms.find((r) => r.id === id)?.name;
          if (name) rooms.add(name);
        }
  }
  return rooms.size ? `The wall of ${[...rooms].sort().join(' and ')}` : 'A wall';
}

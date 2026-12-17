import type { DesignSceneAny, SceneObject } from '@tatva/contracts';
import {
  doorSweep,
  footprint,
  libraryItem,
  overlaps,
  pieceReach,
  polygonOnUsableFloor,
} from '@tatva/design';

const STEP_MM = 100;

/**
 * Where a new piece lands: the free spot nearest the middle of the room (a copy: nearest its
 * original, turned the same way), clear of the other pieces and of the doors. A rug goes to the middle, under what stands there. Null when nothing is free
 * (the piece then lands in the middle, and the checks say what it touches).
 */
export function freeSpot(
  scene: DesignSceneAny,
  piece: string | SceneObject,
): { x_mm: number; y_mm: number } | null {
  const item = typeof piece === 'string' ? libraryItem(piece) : piece;
  if (!item || item.category === 'rug') return null;
  const W = scene.room.width.value_mm;
  const D = scene.room.depth.value_mm;
  const copy = typeof piece === 'string' ? null : piece;
  const near = copy ? { x: copy.x_mm, y: copy.y_mm } : { x: W / 2, y: D / 2 };
  const turned = copy?.rotation_deg ?? 0;
  const { across, down } = pieceReach({ ...item, rotation_deg: turned });
  const taken = [
    ...scene.objects.filter((o) => !o.floor_layer).map(footprint),
    ...scene.room.openings.map((o) => doorSweep(o, W, D)).filter((p) => p !== null),
  ];
  const spots: { x_mm: number; y_mm: number; away: number }[] = [];
  for (let x = across / 2; x <= W - across / 2; x += STEP_MM)
    for (let y = down / 2; y <= D - down / 2; y += STEP_MM)
      spots.push({
        x_mm: Math.round(x),
        y_mm: Math.round(y),
        away: Math.hypot(x - near.x, y - near.y),
      });
  spots.sort((a, b) => a.away - b.away);
  const free = spots.find((s) => {
    const at = footprint({
      ...s,
      rotation_deg: turned,
      width_mm: item.width_mm,
      depth_mm: item.depth_mm,
    });
    return polygonOnUsableFloor(at, scene) && !taken.some((t) => overlaps(at, t));
  });
  return free ? { x_mm: free.x_mm, y_mm: free.y_mm } : null;
}

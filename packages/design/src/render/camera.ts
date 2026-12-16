import type { DesignSceneAny } from '@tatva/contracts';
import { footprint, pointInPolygon, distanceToPolygon, type Point } from '../geometry';
import { pointOnUsableFloor, rectPolygon, columnRect, columnsOf } from '../outline';
import type { V3 } from './solid';

/** A camera in room millimetres (x east, y south, z up), with a vertical field of view. */
export interface RoomCamera {
  id: RoomCameraId;
  label: string;
  eye: V3;
  target: V3;
  fov_deg: number;
}

/** `free` is a view the person turned to in the 3D view. */
export const ROOM_CAMERA_IDS = [
  'door',
  'top_left',
  'top_right',
  'bottom_left',
  'bottom_right',
  'above',
  'free',
] as const;
export type RoomCameraId = (typeof ROOM_CAMERA_IDS)[number];

const EYE_MM = 1500;
const FOV = 58;
const INSET = 180;
const ABOVE_FOV = 34;

export const ROOM_CAMERA_LABEL: Record<RoomCameraId, string> = {
  door: 'From the door',
  top_left: 'From the top left corner',
  top_right: 'From the top right corner',
  bottom_left: 'From the bottom left corner',
  bottom_right: 'From the bottom right corner',
  above: 'From above',
  free: 'Your own view',
};

/** Whether a person could stand there: on the floor, clear of columns and of anything tall. */
function clear(scene: DesignSceneAny, p: Point): boolean {
  if (!pointOnUsableFloor(p, scene)) return false;
  for (const c of columnsOf(scene)) if (pointInPolygon(p, rectPolygon(columnRect(c)))) return false;
  return scene.objects.every((o) => {
    if (o.elevation_mm + o.height_mm < 1000 || o.elevation_mm > EYE_MM + 200) return true;
    const f = footprint(o);
    return !pointInPolygon(p, f) && distanceToPolygon(p, f) > 350;
  });
}

/**
 * The named views of a room, each inside it at a standing person's eye height, plus one from above.
 * A corner blocked by something tall is left out rather than moved to a different place. The same
 * scene always gives the same views.
 */
export function roomCameras(scene: DesignSceneAny): RoomCamera[] {
  const W = scene.room.width.value_mm;
  const D = scene.room.depth.value_mm;
  const H = scene.room.ceiling_height.value_mm;
  const eyeZ = Math.min(EYE_MM, H - 300);
  const aim: V3 = [W / 2, D / 2, Math.min(900, H / 3)];
  const out: RoomCamera[] = [];
  const add = (id: RoomCameraId, x: number, y: number, target: V3 = aim) => {
    if (!clear(scene, { x, y })) return;
    out.push({
      id,
      label: ROOM_CAMERA_LABEL[id],
      eye: [Math.round(x), Math.round(y), Math.round(eyeZ)],
      target: [Math.round(target[0]), Math.round(target[1]), Math.round(target[2])],
      fov_deg: FOV,
    });
  };
  const door = scene.room.openings.find((o) => o.kind === 'door');
  if (door) {
    const t = door.offset_mm + door.width.value_mm / 2;
    const [x, y] =
      door.wall === 'north'
        ? [t, INSET]
        : door.wall === 'south'
          ? [t, D - INSET]
          : door.wall === 'west'
            ? [INSET, t]
            : [W - INSET, t];
    // Looking into the room: across it, leaning to the side with more of it.
    const across = door.wall === 'north' || door.wall === 'south';
    add(
      'door',
      x,
      y,
      across
        ? [(x + W) / 3, door.wall === 'north' ? D : 0, 700]
        : [door.wall === 'west' ? W : 0, (y + D) / 3, 700],
    );
  }
  add('top_left', INSET, INSET);
  add('top_right', W - INSET, INSET);
  add('bottom_left', INSET, D - INSET);
  add('bottom_right', W - INSET, D - INSET);
  // From above and in front: the whole room with the near walls left open.
  const ball = Math.hypot(W, D, H) / 2;
  const back = (ball / Math.sin((ABOVE_FOV * Math.PI) / 360)) * 0.94;
  const mid: V3 = [W / 2, D / 2, H * 0.36];
  out.push({
    id: 'above',
    label: ROOM_CAMERA_LABEL.above,
    eye: [
      Math.round(mid[0] + back * 0.36),
      Math.round(mid[1] + back * 0.56),
      Math.round(mid[2] + back * 0.746),
    ],
    target: [Math.round(mid[0]), Math.round(mid[1]), Math.round(mid[2])],
    fov_deg: ABOVE_FOV,
  });
  return out;
}

/** A view the person chose is used only when it is inside the room at a height a person could hold
 * a camera, looking somewhere. */
export function freeCameraProblem(scene: DesignSceneAny, c: RoomCamera): string | null {
  const H = scene.room.ceiling_height.value_mm;
  if (![...c.eye, ...c.target, c.fov_deg].every(Number.isFinite)) return 'not_a_view';
  if (!pointOnUsableFloor({ x: c.eye[0], y: c.eye[1] }, scene)) return 'outside_room';
  if (c.eye[2] < 300 || c.eye[2] > H - 100) return 'height';
  if (c.fov_deg < 25 || c.fov_deg > 90) return 'lens';
  const d = Math.hypot(c.target[0] - c.eye[0], c.target[1] - c.eye[1], c.target[2] - c.eye[2]);
  return d < 50 ? 'not_a_view' : null;
}

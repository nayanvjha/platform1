import type { DesignSceneAny, Opening } from '@tatva/contracts';
import { outlineSegments } from '../export-dxf';
import { triangulate } from '../export-gltf';
import { rectPolygon, beamRect, beamsOf, columnRect, columnsOf, upgradeScene } from '../outline';
import { STRUCTURE_FILL } from '../view3d';
import { paintOf, pieceSolids, tint } from './shapes';
import { roundedRect, SolidBuilder, type Paint, type SolidPatch, type V3 } from './solid';

/**
 * The room as solids, from the stored scene only: walls with their doors and windows cut out, the
 * ceiling as designed, columns, beams and every piece at its own size, place and turn. The same
 * model is drawn on the phone, pictured for Tatva AI and used to check the picture that comes back.
 */
export type RoomPartKind =
  'floor' | 'wall' | 'ceiling' | 'door' | 'window' | 'outside' | 'column' | 'beam' | 'piece';

export interface RoomPart {
  /** Scene id for a door, window, column, beam or piece; a made id for a surface. */
  id: string;
  kind: RoomPartKind;
  label: string;
  patches: SolidPatch[];
  /** Seen only from its front (walls and ceiling), so a view from outside looks in. */
  oneSided: boolean;
  /** For a door or window, the wall it is in. */
  wall?: Opening['wall'];
}

export interface RoomModel {
  width_mm: number;
  depth_mm: number;
  height_mm: number;
  parts: RoomPart[];
  /** Sizes the scene does not hold that had to be assumed to draw it, in plain words. */
  assumptions: string[];
}

const FRAME: Paint = { fill: '#EFEDE8', finish: 'matte' };
const GLASS: Paint = { fill: '#DCE9F2', finish: 'sky' };
const DOOR: Paint = { fill: '#A88058', finish: 'wood' };
const HANDLE: Paint = { fill: '#8E8B85', finish: 'metal' };
const REVEAL_MM = 110;

/** Points on a wall: `t` along it, `out` away from the room, `z` up. */
function wallFrame(wall: Opening['wall'], W: number, D: number) {
  return (t: number, out: number, z: number): V3 =>
    wall === 'north'
      ? [t, -out, z]
      : wall === 'south'
        ? [t, D + out, z]
        : wall === 'west'
          ? [-out, t, z]
          : [W + out, t, z];
}

function openingPart(
  o: Opening,
  room: { W: number; D: number; H: number; thickness: number },
  wallPaint: Paint,
  floorPaint: Paint,
): RoomPart {
  const { W, D, H, thickness } = room;
  const at = wallFrame(o.wall, W, D);
  // Local axes: x along the wall, y out of the room, z up; `at` turns them into the room.
  const b = new SolidBuilder(([x, y, z]) => at(x, y, z));
  const [t0, t1] = [o.offset_mm, o.offset_mm + o.width.value_mm];
  const z0 = o.kind === 'door' ? 0 : o.sill_mm;
  const z1 = Math.min(H, o.sill_mm + o.height_mm);
  const depth = Math.max(40, Math.min(thickness, REVEAL_MM));
  // The cut through the wall: sides, top, and the sill or the floor carried through.
  const cut = tint(wallPaint, 0.97);
  b.quad([t0, 0, z0], [t0, depth, z0], [t0, depth, z1], [t0, 0, z1], [1, 0, 0], cut);
  b.quad([t1, 0, z0], [t1, depth, z0], [t1, depth, z1], [t1, 0, z1], [-1, 0, 0], cut);
  b.quad([t0, 0, z1], [t1, 0, z1], [t1, depth, z1], [t0, depth, z1], [0, 0, -1], cut);
  const under = o.kind === 'window' ? cut : floorPaint;
  b.quad([t0, 0, z0], [t1, 0, z0], [t1, depth, z0], [t0, depth, z0], [0, 0, 1], under);
  if (o.kind === 'window') {
    const f = 45;
    const [y0, y1] = [depth - 50, depth];
    b.box(t0, t0 + f, y0, y1, z0, z1, FRAME);
    b.box(t1 - f, t1, y0, y1, z0, z1, FRAME);
    b.box(t0 + f, t1 - f, y0, y1, z0, z0 + f, FRAME);
    b.box(t0 + f, t1 - f, y0, y1, z1 - f, z1, FRAME);
    const panes = Math.max(1, Math.round((t1 - t0) / 750));
    for (let i = 1; i < panes; i++) {
      const x = t0 + ((t1 - t0) * i) / panes;
      b.box(x - 20, x + 20, y0, y1, z0 + f, z1 - f, FRAME);
    }
    b.box(t0 + f, t1 - f, depth - 24, depth - 18, z0 + f, z1 - f, GLASS);
    b.box(t0 - 20, t1 + 20, -25, depth, z0 - 25, z0, FRAME);
  } else {
    const f = 55;
    b.box(t0, t0 + f, -12, depth, 0, z1, tint(DOOR, 0.9));
    b.box(t1 - f, t1, -12, depth, 0, z1, tint(DOOR, 0.9));
    b.box(t0 + f, t1 - f, -12, depth, z1 - f, z1, tint(DOOR, 0.9));
    const sliding = o.swing === 'sliding';
    const leaves = sliding || t1 - t0 > 1300 ? 2 : 1;
    const w = (t1 - t0 - 2 * f) / leaves;
    for (let i = 0; i < leaves; i++) {
      const a = t0 + f + i * w + 2;
      const e = a + w - 4;
      const y = sliding ? 10 + i * 35 : 10;
      b.box(a, e, y, y + 32, 0, z1 - f, DOOR);
      const hx =
        leaves === 2 ? (i === 0 ? e - 60 : a + 40) : o.swing === 'in_left' ? e - 80 : a + 60;
      if (o.height_mm > 1300) b.box(hx, hx + 20, y - 40, y, 980, 1100, HANDLE);
    }
  }
  return {
    id: o.id,
    kind: o.kind,
    label: o.kind === 'window' ? 'Window' : 'Door',
    patches: b.patches,
    oneSided: false,
    wall: o.wall,
  };
}

/** The dropped ceiling band, or the flat ceiling. */
function ceilingPart(scene: ReturnType<typeof upgradeScene>, outline: V3[]): RoomPart {
  const H = scene.room.ceiling_height.value_mm;
  const W = scene.room.width.value_mm;
  const D = scene.room.depth.value_mm;
  const { style, drop_mm: drop, band_mm: band, corner_radius_mm: radius } = scene.ceiling;
  const paint = paintOf(scene.ceiling.material_id, '#F6F4EF');
  const b = new SolidBuilder();
  const flat = (z: number) => {
    const pts = outline.map((p) => ({ x: p[0], y: p[1] }));
    for (const [i, j, k] of triangulate(pts))
      b.tri(
        [pts[i]!.x, pts[i]!.y, z],
        [pts[j]!.x, pts[j]!.y, z],
        [pts[k]!.x, pts[k]!.y, z],
        [0, 0, -1],
        paint,
      );
  };
  flat(H);
  const rectangular = scene.room.notches.length === 0;
  if (style !== 'none' && drop > 0 && band > 0 && rectangular && band * 2 < Math.min(W, D)) {
    const ring = (inset: number, z: number, up: number) => {
      const r = style === 'rounded_corners' || style === 'cove' ? Math.max(0, radius) : 0;
      const inner = roundedRect(inset, W - inset, inset, D - inset, r);
      const clampOut = (p: readonly [number, number]): [number, number] => [
        p[0] <= inset + r + 0.5 ? 0 : p[0] >= W - inset - r - 0.5 ? W : p[0],
        p[1] <= inset + r + 0.5 ? 0 : p[1] >= D - inset - r - 0.5 ? D : p[1],
      ];
      inner.forEach((a, i) => {
        const c = inner[(i + 1) % inner.length]!;
        const [oa, oc] = [clampOut(a), clampOut(c)];
        b.quad([...oa, z], [...a, z], [...c, z], [...oc, z], [0, 0, -1], paint);
        b.quad(
          [...a, z],
          [...c, z],
          [...c, up],
          [...a, up],
          [W / 2 - (a[0] + c[0]) / 2, D / 2 - (a[1] + c[1]) / 2, 0],
          tint(paint, 0.97),
        );
      });
    };
    ring(band, H - drop, style === 'layered' ? H - drop / 2 : H);
    if (style === 'layered' && band * 3 < Math.min(W, D)) ring(band * 1.5, H - drop / 2, H);
  }
  return { id: 'ceiling', kind: 'ceiling', label: 'Ceiling', patches: b.patches, oneSided: true };
}

export function roomModel(input: DesignSceneAny): RoomModel {
  const scene = upgradeScene(input);
  const { room } = scene;
  const W = room.width.value_mm;
  const D = room.depth.value_mm;
  const H = room.ceiling_height.value_mm;
  const thickness = room.wall_thickness_mm ?? 150;
  const assumptions: string[] = [];
  if (room.wall_thickness_mm === null)
    assumptions.push('Wall thickness is not recorded, so walls are drawn 150 mm thick.');
  const unmeasured = (
    [
      ['Room width', room.width],
      ['Room depth', room.depth],
      ['Ceiling height', room.ceiling_height],
    ] as const
  ).filter(([, m]) => m.state === 'estimated');
  for (const [name, m] of unmeasured)
    assumptions.push(`${name} (${m.value_mm.toLocaleString('en-IN')} mm) is an estimate.`);

  const parts: RoomPart[] = [];
  const segments = outlineSegments(scene);
  const outline: V3[] = segments.map((s) => [s.a.x, s.a.y, 0]);

  const floor = new SolidBuilder();
  const floorPaint = paintOf(room.floor_material_id, '#D9CFBF');
  const pts = outline.map((p) => ({ x: p[0], y: p[1] }));
  for (const [i, j, k] of triangulate(pts))
    floor.tri(outline[i]!, outline[j]!, outline[k]!, [0, 0, 1], floorPaint);
  parts.push({
    id: 'floor',
    kind: 'floor',
    label: 'Floor',
    patches: floor.patches,
    oneSided: true,
  });

  const wallPaint = paintOf(room.wall_material_id, '#F2ECDF');
  segments.forEach((s, i) => {
    const horizontal = s.a.y === s.b.y;
    const wall: Opening['wall'] | null = horizontal
      ? s.a.y === 0
        ? 'north'
        : s.a.y === D
          ? 'south'
          : null
      : s.a.x === 0
        ? 'west'
        : s.a.x === W
          ? 'east'
          : null;
    const t0 = Math.min(horizontal ? s.a.x : s.a.y, horizontal ? s.b.x : s.b.y);
    const t1 = Math.max(horizontal ? s.a.x : s.a.y, horizontal ? s.b.x : s.b.y);
    const fixed = horizontal ? s.a.y : s.a.x;
    const len = s.length_mm || 1;
    // The room lies to the left of each outline edge (x east, y south).
    const inward: V3 = [-(s.b.y - s.a.y) / len, (s.b.x - s.a.x) / len, 0];
    const at = (t: number, out: number, z: number): V3 =>
      horizontal ? [t, fixed - inward[1] * out, z] : [fixed - inward[0] * out, t, z];
    const b = new SolidBuilder();
    const face = (a: number, e: number, z0: number, z1: number) => {
      if (e > a && z1 > z0)
        b.quad(at(a, 0, z0), at(e, 0, z0), at(e, 0, z1), at(a, 0, z1), inward, wallPaint);
    };
    const holes = wall
      ? room.openings
          .filter((o) => o.wall === wall)
          .map((o) => ({
            o,
            a: Math.max(t0, o.offset_mm),
            e: Math.min(t1, o.offset_mm + o.width.value_mm),
          }))
          .filter((x) => x.e > x.a)
          .sort((x, y) => x.a - y.a || x.e - y.e)
      : [];
    let cursor = t0;
    for (const { o, a, e } of holes) {
      const start = Math.max(cursor, a);
      const sill = o.kind === 'door' ? 0 : Math.min(H, o.sill_mm);
      const top = Math.min(H, o.sill_mm + o.height_mm);
      face(cursor, start, 0, H);
      face(start, e, 0, sill);
      face(start, e, top, H);
      cursor = Math.max(cursor, e);
    }
    face(cursor, t1, 0, H);
    parts.push({
      id: wall
        ? `wall-${wall}${wall && parts.some((x) => x.id === `wall-${wall}`) ? `-${i}` : ''}`
        : `wall-${i}`,
      kind: 'wall',
      label: 'Wall',
      patches: b.patches,
      oneSided: true,
    });
  });
  for (const o of room.openings)
    parts.push(openingPart(o, { W, D, H, thickness }, wallPaint, floorPaint));
  parts.push(ceilingPart(scene, outline));

  const solid = (
    id: string,
    kind: 'column' | 'beam',
    poly: ReturnType<typeof rectPolygon>,
    z0: number,
  ) => {
    const b = new SolidBuilder();
    b.prism(
      poly.map((p) => [p.x, p.y] as const),
      z0,
      H,
      { fill: room.wall_material_id ? wallPaint.fill : STRUCTURE_FILL, finish: 'matte' },
    );
    parts.push({
      id,
      kind,
      label: kind === 'column' ? 'Column' : 'Beam',
      patches: b.patches,
      oneSided: false,
    });
  };
  for (const c of columnsOf(scene)) solid(c.id, 'column', rectPolygon(columnRect(c)), 0);
  for (const b of beamsOf(scene))
    solid(b.id, 'beam', rectPolygon(beamRect(scene, b)), Math.max(0, H - b.depth_below.value_mm));
  for (const o of scene.objects)
    parts.push({
      id: o.id,
      kind: 'piece',
      label: o.label,
      patches: pieceSolids(o),
      oneSided: false,
    });
  return { width_mm: W, depth_mm: D, height_mm: H, parts, assumptions };
}

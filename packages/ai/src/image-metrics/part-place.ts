import { EDGE_MIN_MAGNITUDE, edgeMap, round, sobel } from './edge';
import type { GreyRaster } from './raster';

/**
 * Room to real: is each wall, door, window and piece of the exact drawing still where the drawing
 * has it, in the picture made from it? For the outline points of one part, `match` is the share with
 * a picture edge within the tolerance that runs the same way. The same outline is then slid over
 * the picture: `chance` is the middle score of the wrong places, and `shift` says where it fits
 * clearly better, if anywhere. Code only, no model. A picture has edges of its own, so a match is
 * read against chance, never alone. It says a picture follows the drawing; it never measures a room.
 */
export const PART_PLACE_METHOD = 'part_place_v1';
/** The width both are compared at; the tolerance is set for it. */
export const PART_PLACE_WIDTH = 384;
const TOLERANCE_PX = 3;
const COS_MIN = Math.cos((32 * Math.PI) / 180);
/** Fewer points than this is too little of a part to judge. */
export const PART_PLACE_MIN_POINTS = 36;
/** How far a part is slid, and the distance that counts as moved (shares of the width). */
const SEARCH = 0.11;
const MOVED = 0.028;

export interface PartPlaceInput {
  id: string;
  /** x, y and the direction across the edge (unit), four numbers a point, in picture pixels. */
  points: readonly number[];
}
export interface PartPlace {
  id: string;
  points: number;
  match: number | null;
  chance: number | null;
  /** Share of the width the outline fits better at; 0 when it fits best where it should be. */
  shift: number | null;
  state: 'in_place' | 'moved' | 'unclear' | 'out_of_view';
}

/** Cells saying that an edge running in one of eight directions is near, for a quick lookup. */
function directionMaps(picture: GreyRaster): Uint8Array {
  const { width: w, height: h } = picture;
  const edges = edgeMap(picture);
  const { gx, gy, mag } = sobel(picture);
  const near = new Uint8Array(w * h);
  const BINS = 8;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const p = y * w + x;
      const m = mag[p]!;
      if (!edges[p] || m < EDGE_MIN_MAGNITUDE) continue;
      let bits = 0;
      for (let b = 0; b < BINS; b++) {
        const a = (b * Math.PI) / BINS;
        if (Math.abs((gx[p]! * Math.cos(a) + gy[p]! * Math.sin(a)) / m) >= COS_MIN) bits |= 1 << b;
      }
      for (let j = -TOLERANCE_PX; j <= TOLERANCE_PX; j++)
        for (let i = -TOLERANCE_PX; i <= TOLERANCE_PX; i++) {
          if (i * i + j * j > TOLERANCE_PX * TOLERANCE_PX) continue;
          const u = x + i;
          const v = y + j;
          if (u >= 0 && v >= 0 && u < w && v < h) near[v * w + u]! |= bits;
        }
    }
  return near;
}

export function partPlaces(parts: readonly PartPlaceInput[], picture: GreyRaster): PartPlace[] {
  const { width: w, height: h } = picture;
  const near = directionMaps(picture);
  const reach = Math.round(SEARCH * w);
  return parts.map(({ id, points }) => {
    const n = points.length / 4;
    if (n < PART_PLACE_MIN_POINTS)
      return { id, points: n, match: null, chance: null, shift: null, state: 'out_of_view' };
    const xs = new Int16Array(n);
    const ys = new Int16Array(n);
    const bit = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      xs[i] = Math.round(points[i * 4]!);
      ys[i] = Math.round(points[i * 4 + 1]!);
      const a = Math.atan2(points[i * 4 + 3]!, points[i * 4 + 2]!);
      bit[i] = 1 << (((Math.round((a * 8) / Math.PI) % 8) + 8) % 8);
    }
    const at = (dx: number, dy: number): number | null => {
      let hit = 0;
      let seen = 0;
      for (let i = 0; i < n; i++) {
        const x = xs[i]! + dx;
        const y = ys[i]! + dy;
        if (x < 0 || y < 0 || x >= w || y >= h) continue;
        seen += 1;
        if (near[y * w + x]! & bit[i]!) hit += 1;
      }
      return seen < n * 0.6 ? null : hit / seen;
    };
    const match = at(0, 0) ?? 0;
    let best = { score: match, d: 0 };
    const wrong: number[] = [];
    for (let dy = -reach; dy <= reach; dy += 3)
      for (let dx = -reach; dx <= reach; dx += 3) {
        const s = at(dx, dy);
        if (s === null) continue;
        const d = Math.hypot(dx, dy) / w;
        if (d > MOVED) wrong.push(s);
        // A clearly better fit only; a small gain is the picture's own texture.
        if (s > best.score + 0.02 * (d > best.d ? 1 : 0)) best = { score: s, d };
      }
    wrong.sort((a, b) => a - b);
    const chance = wrong.length ? wrong[Math.floor(wrong.length / 2)]! : 0;
    const moved = best.d > MOVED && best.score - match > 0.16 && best.score > 0.55;
    const state = moved
      ? ('moved' as const)
      : match >= 0.55 && match - chance > 0.12
        ? ('in_place' as const)
        : ('unclear' as const);
    return {
      id,
      points: n,
      match: round(match, 3),
      chance: round(chance, 3),
      shift: round(moved ? best.d : 0, 3),
      state,
    };
  });
}

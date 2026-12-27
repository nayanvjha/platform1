/**
 * Collects the shapes of a room. Each surface is kept twice: as triangles to draw, and as a chart, a
 * small rectangle of points on it whose light is worked out one by one (`light.ts`).
 * Metres, x east, y up, z south.
 */
export type V3 = readonly [number, number, number];
export const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const by = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const unit = (a: V3): V3 => by(a, 1 / (Math.hypot(...a) || 1));

/** What a surface is made of. Surfaces of one stuff are drawn together. */
export type Stuff =
  'floor' | 'paint' | 'smooth' | 'wood' | 'cloth' | 'metal' | 'shade' | 'art' | 'leaf';
/** Colour of a surface as "#rrggbb", and in light, from 0 to 1. */
export const light = (hex: string): V3 =>
  [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as unknown as V3;

/** Four numbers a chart: where it lies in the atlas and its size, in points. */
interface Chart {
  x: number;
  y: number;
  w: number;
  h: number;
  at: (s: number, t: number) => V3;
  normal: (s: number, t: number) => V3;
  owner: number;
}
export interface Box {
  lo: V3;
  hi: V3;
  owner: number;
  /** Stands in for a soft shape, whose own points may lie a little inside it. */
  hidden?: boolean;
}
class Batch {
  readonly at: number[] = [];
  readonly normal: number[] = [];
  readonly uv: number[] = [];
  readonly color: number[] = [];
  /** Chart, and where in it from 0 to 1. */
  readonly spot: number[] = [];
}
export interface Drawn {
  stuff: Stuff;
  position: Float32Array;
  normal: Float32Array;
  uv: Float32Array;
  color: Float32Array;
  lit: Float32Array;
}
/** Everything the light needs, as plain numbers, so that it can be sent to a worker. */
export interface LitScene {
  width: number;
  height: number;
  /** Three corners a triangle. */
  corners: Float32Array;
  /** Atlas points of the corners. */
  spots: Float32Array;
  /** Share of light each triangle gives back, red, green and blue. */
  colors: Float32Array;
  /** One where both sides are seen. */
  open: Uint8Array;
  /** Where every point of the atlas is, which way it faces, and whether it is in use. */
  points: Float32Array;
  normals: Float32Array;
  used: Uint8Array;
  /** x, y, width and height of each chart. */
  charts: Int32Array;
}

interface Give {
  /** Share of light given back, when the picture on it is not one colour. */
  color?: string;
  uv?: (p: V3, s: number, t: number) => [number, number];
  /** Drawn, but light passes through it. */
  thin?: boolean;
  /** Not drawn: stands in for a fine shape while the light is worked out. */
  hidden?: boolean;
  open?: boolean;
  /** Finer or coarser than the rest. */
  step?: number;
}

export class Maker {
  owner = 0;
  readonly boxes: Box[] = [];
  private readonly charts: Chart[] = [];
  private readonly batches = new Map<Stuff, Batch>();
  private readonly corners: number[] = [];
  private readonly spots: number[] = [];
  private readonly colors: number[] = [];
  private readonly open: number[] = [];
  constructor(private readonly step: number) {}

  private chart(
    long: number,
    high: number,
    step: number,
    at: Chart['at'],
    normal: Chart['normal'],
  ): number {
    const n = (l: number) => Math.min(400, Math.max(2, Math.round(l / step) + 1));
    this.charts.push({ x: 0, y: 0, w: n(long), h: n(high), at, normal, owner: this.owner });
    return this.charts.length - 1;
  }

  private batch(stuff: Stuff) {
    let b = this.batches.get(stuff);
    if (!b) this.batches.set(stuff, (b = new Batch()));
    return b;
  }

  /** One corner of a drawn triangle. */
  private corner(
    b: Batch,
    p: V3,
    n: V3,
    uv: readonly number[],
    c: V3,
    k: number,
    s: number,
    t: number,
  ) {
    // prettier-ignore
    b.at.push(...p);
    b.normal.push(...n);
    b.uv.push(uv[0]!, uv[1]!);
    b.color.push(...c);
    b.spot.push(k, s, t);
  }

  /** Flat shapes that lie in one plane, given as triangles that turn left seen from the front. */
  flat(stuff: Stuff, hex: string, tris: readonly (readonly [V3, V3, V3])[], give: Give = {}) {
    if (!tris.length) return;
    const n = unit(cross(sub(tris[0]![1], tris[0]![0]), sub(tris[0]![2], tris[0]![0])));
    // Up the wall is up in the picture; on a floor, north is.
    const v: V3 = Math.abs(n[1]) > 0.9 ? [0, 0, -1] : unit(sub([0, 1, 0], by(n, n[1])));
    const u = cross(v, n);
    let [u0, u1, v0, v1] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const p of tris.flat()) {
      [u0, u1] = [Math.min(u0, dot(p, u)), Math.max(u1, dot(p, u))];
      [v0, v1] = [Math.min(v0, dot(p, v)), Math.max(v1, dot(p, v))];
    }
    const [w, h] = [Math.max(1e-4, u1 - u0), Math.max(1e-4, v1 - v0)];
    const flat = by(n, dot(tris[0]![0], n));
    // The points stand a little in from the edges, so that none is in the next wall.
    const inset = (x: number, long: number) => Math.min(Math.max(x * long, 0.004), long - 0.004);
    const at = (s: number, t: number) =>
      add(flat, add(by(u, u0 + (wideOne(w) ? inset(s, w) : w / 2)), by(v, v0 + (wideOne(h) ? inset(t, h) : h / 2)))); // prettier-ignore
    const k = this.chart(w, h, give.step ?? this.step, at, () => n);
    const c = light(hex);
    const back = light(give.color ?? hex);
    const b = give.hidden ? null : this.batch(stuff);
    for (const tri of tris) {
      const st = tri.map((p) => [(dot(p, u) - u0) / w, (dot(p, v) - v0) / h] as const);
      if (b)
        tri.forEach((p, i) =>
          this.corner(b, p, n, give.uv?.(p, ...st[i]!) ?? [dot(p, u), dot(p, v)], c, k, ...st[i]!),
        );
      if (!give.thin) this.stop(tri, k, st, back, give.open);
    }
  }

  private stop(
    tri: readonly V3[],
    k: number,
    st: readonly (readonly [number, number])[],
    c: V3,
    open = false,
  ) {
    // prettier-ignore
    tri.forEach((p, i) => {
      this.corners.push(...p);
      this.spots.push(k, ...st[i]!);
    });
    this.colors.push(...c);
    this.open.push(open ? 1 : 0);
  }

  /** A box with its own direction along x. `skip` leaves out faces nobody can see. */
  box(stuff: Stuff, hex: string, lo: V3, hi: V3, place: Place = still, give: Give = {}) {
    const p = (i: number, j: number, k: number): V3 =>
      place.to([i ? hi[0] : lo[0], j ? hi[1] : lo[1], k ? hi[2] : lo[2]]);
    const quad = (a: V3, b: V3, c: V3, d: V3) =>
      this.flat(stuff, hex, [[a, b, c], [a, c, d]], give); // prettier-ignore
    quad(p(0, 0, 1), p(1, 0, 1), p(1, 1, 1), p(0, 1, 1));
    quad(p(1, 0, 0), p(0, 0, 0), p(0, 1, 0), p(1, 1, 0));
    quad(p(1, 0, 1), p(1, 0, 0), p(1, 1, 0), p(1, 1, 1));
    quad(p(0, 0, 0), p(0, 0, 1), p(0, 1, 1), p(0, 1, 0));
    quad(p(0, 1, 1), p(1, 1, 1), p(1, 1, 0), p(0, 1, 0));
    quad(p(0, 0, 0), p(1, 0, 0), p(1, 0, 1), p(0, 0, 1));
    this.boxes.push({ ...span([p(0, 0, 0), p(1, 1, 1), p(0, 0, 1), p(1, 1, 0)]), owner: this.owner, hidden: give.hidden });
  } // prettier-ignore

  /** A soft or round shape from a formula, `n` by `m` pieces. Light goes past it, so give it a hidden box. */
  curved(
    stuff: Stuff,
    hex: string,
    n: number,
    m: number,
    f: (s: number, t: number) => V3,
    give: Give = {},
  ) {
    // prettier-ignore
    const e = 1e-3;
    const normal = (s: number, t: number) => {
      const du = sub(f(Math.min(1, s + e), t), f(Math.max(0, s - e), t));
      const dv = sub(f(s, Math.min(1, t + e)), f(s, Math.max(0, t - e)));
      return unit(cross(du, dv));
    };
    let [across, along] = [0, 0];
    for (let i = 0; i < 8; i++) {
      across += Math.hypot(...sub(f((i + 1) / 8, 0.5), f(i / 8, 0.5)));
      along += Math.hypot(...sub(f(0.5, (i + 1) / 8), f(0.5, i / 8)));
    }
    const k = this.chart(across, along, give.step ?? this.step, f, normal);
    const b = this.batch(stuff);
    const c = light(hex);
    const at = Array.from({ length: (n + 1) * (m + 1) }, (_, q) => {
      const [s, t] = [(q % (n + 1)) / n, Math.floor(q / (n + 1)) / m];
      const p = f(s, t);
      return { p, s, t, n: normal(s, t), uv: give.uv?.(p, s, t) ?? [s * across, t * along] };
    });
    for (let j = 0; j < m; j++)
      for (let i = 0; i < n; i++) {
        const q = j * (n + 1) + i;
        for (const o of [q, q + 1, q + n + 2, q, q + n + 2, q + n + 1]) {
          const v = at[o]!;
          this.corner(b, v.p, v.n, v.uv, c, k, v.s, v.t);
        }
      }
  }

  /** Lays the charts out in one atlas and gives the numbers for the picture and for the light. */
  done(): { drawn: Drawn[]; lit: LitScene } {
    const { charts } = this;
    const area = charts.reduce((a, c) => a + c.w * c.h, 0);
    const width = Math.max(256, Math.ceil(Math.sqrt(area * 1.08) / 64) * 64, ...charts.map((c) => c.w)); // prettier-ignore
    let [x, y, tall] = [0, 0, 0];
    for (const c of [...charts].sort((a, b) => b.h - a.h || b.w - a.w)) {
      if (x + c.w > width) [x, y, tall] = [0, y + tall, 0];
      [c.x, c.y] = [x, y];
      x += c.w;
      tall = Math.max(tall, c.h);
    }
    const height = y + tall;
    const points = new Float32Array(width * height * 3);
    const normals = new Float32Array(width * height * 3);
    const used = new Uint8Array(width * height);
    for (const c of charts)
      for (let j = 0; j < c.h; j++)
        for (let i = 0; i < c.w; i++) {
          const q = (c.y + j) * width + c.x + i;
          const [s, t] = [i / (c.w - 1), j / (c.h - 1)];
          const n = c.normal(s, t);
          const p = add(c.at(s, t), by(n, 0.003));
          points.set(p, q * 3);
          normals.set(n, q * 3);
          // Inside another piece it is always dark, so it takes its light from its neighbours.
          // So is what stands exactly on the floor.
          const sunk = p[1] < 0.004 && n[1] < 0.9;
          used[q] =
            sunk || this.boxes.some((b) => (b.hidden || b.owner !== c.owner) && inside(b, p))
              ? 2
              : 1;
        }
    // From chart, s and t to a point of the atlas, in the middle of the first and last points.
    const spot = (from: number[]) => {
      const out = new Float32Array((from.length / 3) * 2);
      for (let i = 0; i < from.length / 3; i++) {
        const c = charts[from[i * 3]!]!;
        out[i * 2] = c.x + 0.5 + from[i * 3 + 1]! * (c.w - 1);
        out[i * 2 + 1] = c.y + 0.5 + from[i * 3 + 2]! * (c.h - 1);
      }
      return out;
    };
    const drawn = [...this.batches].map(([stuff, b]) => {
      const lit = spot(b.spot);
      for (let i = 0; i < lit.length; i += 2) {
        lit[i]! /= width;
        lit[i + 1]! /= height;
      }
      return {
        stuff,
        position: new Float32Array(b.at),
        normal: new Float32Array(b.normal),
        uv: new Float32Array(b.uv),
        color: new Float32Array(b.color),
        lit,
      };
    });
    return {
      drawn,
      lit: {
        width,
        height,
        corners: new Float32Array(this.corners),
        spots: spot(this.spots),
        colors: new Float32Array(this.colors),
        open: new Uint8Array(this.open),
        points,
        normals,
        used,
        charts: new Int32Array(charts.flatMap((c) => [c.x, c.y, c.w, c.h])),
      },
    };
  }
}
const wideOne = (l: number) => l > 0.01;
const inside = (b: Box, p: V3) =>
  [0, 1, 2].every((i) => p[i]! > b.lo[i]! + 0.001 && p[i]! < b.hi[i]! - 0.001);
export function span(ps: readonly V3[]): { lo: V3; hi: V3 } {
  const of = (f: (...n: number[]) => number) =>
    [0, 1, 2].map((i) => f(...ps.map((p) => p[i]!))) as unknown as V3;
  return { lo: of(Math.min), hi: of(Math.max) };
}

/** Where a piece stands and which way it is turned: its own x, y up and z to the room's. */
export interface Place {
  to: (p: V3) => V3;
}
const still: Place = { to: (p) => p };
export const placed = (x: number, z: number, turn_deg = 0, y = 0): Place => {
  const a = (turn_deg * Math.PI) / 180;
  const [c, s] = [Math.cos(a), Math.sin(a)];
  return { to: (p) => [x + p[0] * c - p[2] * s, y + p[1], z + p[0] * s + p[2] * c] };
};

import type { LitScene, V3 } from './make';

/**
 * How bright every point of a room is. First what comes straight from the window, the sun and the
 * lamps, then what the walls, the floor and the furniture hand on, a few times over. No library and
 * no page here, so it runs the same in a worker, on the page and in a test.
 */
export interface Lights {
  /** Openings to the sky: a corner, two sides, and the way into the room. */
  windows: { at: V3; u: V3; v: V3; into: V3 }[];
  /** Towards the sun, and how strong it is. Null when no sun comes in. */
  sun: { to: V3; strength: number } | null;
  /** Small round lamps for the evening. */
  lamps: { at: V3; radius: number; color: V3 }[];
}
const SKY: V3 = [3.4, 3.9, 4.6];
const GROUND: V3 = [0.95, 0.96, 0.74];

/** A tree of boxes over the triangles, so that a ray looks at few of them. */
export class Rays {
  private readonly order: Uint32Array;
  /** Six numbers a box, and for each: first triangle and how many, or the second child and 0. */
  private readonly box: Float32Array;
  private readonly node: Int32Array;
  private readonly tri: Float32Array;
  private readonly stack = new Int32Array(512);
  private readonly begin = new Float64Array(512);
  hit = -1;
  far = 0;
  a = 0;
  b = 0;
  back = false;
  constructor(corners: Float32Array) {
    const n = corners.length / 9;
    const order = (this.order = Uint32Array.from({ length: n }, (_, i) => i));
    /** Each triangle's own box. */
    const own = new Float32Array(n * 6);
    for (let i = 0; i < n; i++)
      for (let k = 0; k < 3; k++) {
        const [a, b, c] = [corners[i * 9 + k]!, corners[i * 9 + 3 + k]!, corners[i * 9 + 6 + k]!];
        own[i * 6 + k] = Math.min(a, b, c) - 1e-4;
        own[i * 6 + 3 + k] = Math.max(a, b, c) + 1e-4;
      }
    const mid = (t: number, k: number) => own[t * 6 + k]! + own[t * 6 + 3 + k]!;
    const none = () => [1e9, 1e9, 1e9, -1e9, -1e9, -1e9];
    const take = (b: number[], c: ArrayLike<number>, o = 0) => {
      for (let k = 0; k < 3; k++) {
        if (c[o + k]! < b[k]!) b[k] = c[o + k]!;
        if (c[o + 3 + k]! > b[k + 3]!) b[k + 3] = c[o + 3 + k]!;
      }
    };
    const skin = (b: number[]) => {
      const [x, y, z] = [b[3]! - b[0]!, b[4]! - b[1]!, b[5]! - b[2]!];
      return x < 0 ? 0 : x * y + y * z + z * x;
    };
    const box: number[] = [];
    const node: number[] = [];
    const BINS = 12;
    const grow = (from: number, to: number) => {
      const at = node.length / 2;
      const all = none();
      for (let i = from; i < to; i++) take(all, own, order[i]! * 6);
      box.push(...all);
      node.push(from, to - from);
      if (to - from <= 2) return;
      // The cut that leaves a ray the least to look at, so that one large wall does not make every box large.
      let best = { cost: (to - from) * skin(all), axis: -1, cut: 0 };
      for (let axis = 0; axis < 3; axis++) {
        let [lo, hi] = [1e9, -1e9];
        for (let i = from; i < to; i++) {
          const m = mid(order[i]!, axis);
          if (m < lo) lo = m;
          if (m > hi) hi = m;
        }
        if (hi - lo < 1e-6) continue;
        const bins = Array.from({ length: BINS }, () => ({ n: 0, b: none() }));
        const wide = (hi - lo) * 1.0001;
        for (let i = from; i < to; i++) {
          const t = order[i]!;
          const bin = bins[Math.floor(((mid(t, axis) - lo) / wide) * BINS)]!;
          bin.n++;
          take(bin.b, own, t * 6);
        }
        for (let c = 1; c < BINS; c++) {
          const cost = [bins.slice(0, c), bins.slice(c)].reduce(
            (sum, half) => {
              const b = none();
              let many = 0;
              for (const x of half) {
                many += x.n;
                take(b, x.b);
              }
              return sum + many * skin(b);
            },
            skin(all) * 0.6,
          );
          if (cost < best.cost) best = { cost, axis, cut: lo + (wide * c) / BINS };
        }
      }
      if (best.axis < 0) return;
      const list = order.slice(from, to);
      const left = list.filter((t) => mid(t, best.axis) < best.cut);
      if (!left.length || left.length === list.length) return;
      order.set(left, from);
      order.set(list.filter((t) => mid(t, best.axis) >= best.cut), from + left.length); // prettier-ignore
      grow(from, from + left.length);
      node[at * 2] = node.length / 2;
      node[at * 2 + 1] = 0;
      grow(from + left.length, to);
    };
    grow(0, n);
    this.box = new Float32Array(box);
    this.node = new Int32Array(node);
    this.tri = new Float32Array(n * 9);
    for (let i = 0; i < n; i++) {
      const t = order[i]! * 9;
      for (let k = 0; k < 3; k++) {
        this.tri[i * 9 + k] = corners[t + k]!;
        this.tri[i * 9 + 3 + k] = corners[t + 3 + k]! - corners[t + k]!;
        this.tri[i * 9 + 6 + k] = corners[t + 6 + k]! - corners[t + k]!;
      }
    }
  }

  /** How far along a ray a box begins, or Infinity when it is missed. */
  private enter(
    at: number,
    ox: number,
    oy: number,
    oz: number,
    ix: number,
    iy: number,
    iz: number,
    far: number,
  ) {
    // prettier-ignore
    const { box } = this;
    const o = at * 6;
    const x0 = (box[o]! - ox) * ix;
    const x1 = (box[o + 3]! - ox) * ix;
    const y0 = (box[o + 1]! - oy) * iy;
    const y1 = (box[o + 4]! - oy) * iy;
    const z0 = (box[o + 2]! - oz) * iz;
    const z1 = (box[o + 5]! - oz) * iz;
    let near = x0 < x1 ? x0 : x1;
    let out = x0 < x1 ? x1 : x0;
    const yn = y0 < y1 ? y0 : y1;
    const yf = y0 < y1 ? y1 : y0;
    const zn = z0 < z1 ? z0 : z1;
    const zf = z0 < z1 ? z1 : z0;
    if (yn > near) near = yn;
    if (zn > near) near = zn;
    if (yf < out) out = yf;
    if (zf < out) out = zf;
    return out >= near && out > 0 && near < far ? near : Infinity;
  }

  /**
   * The nearest triangle along a ray, or with `any` whether there is one before `max`. It runs
   * millions of times for a room, so it makes no arrays and looks at the nearer box first.
   */
  cast(
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dy: number,
    dz: number,
    max: number,
    any: boolean,
  ): boolean {
    // prettier-ignore
    const { node, tri, stack, begin } = this;
    const ix = 1 / dx;
    const iy = 1 / dy;
    const iz = 1 / dz;
    this.hit = -1;
    let far = max;
    let top = 0;
    let at = this.enter(0, ox, oy, oz, ix, iy, iz, far) < Infinity ? 0 : -1;
    for (;;) {
      if (at < 0) {
        do {
          if (!top) {
            this.far = far;
            return this.hit >= 0;
          }
          at = stack[--top]!;
        } while (begin[top]! >= far);
      }
      const many = node[at * 2 + 1]!;
      if (!many) {
        const a = at + 1;
        const b = node[at * 2]!;
        const ta = this.enter(a, ox, oy, oz, ix, iy, iz, far);
        const tb = this.enter(b, ox, oy, oz, ix, iy, iz, far);
        const first = ta <= tb ? a : b;
        const near = ta <= tb ? ta : tb;
        const late = ta <= tb ? tb : ta;
        if (late < Infinity) {
          stack[top] = first === a ? b : a;
          begin[top++] = late;
        }
        at = near < Infinity ? first : -1;
        continue;
      }
      const from = node[at * 2]!;
      at = -1;
      for (let i = from; i < from + many; i++) {
        const q = i * 9;
        const e1x = tri[q + 3]!;
        const e1y = tri[q + 4]!;
        const e1z = tri[q + 5]!;
        const e2x = tri[q + 6]!;
        const e2y = tri[q + 7]!;
        const e2z = tri[q + 8]!;
        const px = dy * e2z - dz * e2y;
        const py = dz * e2x - dx * e2z;
        const pz = dx * e2y - dy * e2x;
        const det = e1x * px + e1y * py + e1z * pz;
        if (det > -1e-12 && det < 1e-12) continue;
        const inv = 1 / det;
        const sx = ox - tri[q]!;
        const sy = oy - tri[q + 1]!;
        const sz = oz - tri[q + 2]!;
        const a = (sx * px + sy * py + sz * pz) * inv;
        if (a < 0 || a > 1) continue;
        const qx = sy * e1z - sz * e1y;
        const qy = sz * e1x - sx * e1z;
        const qz = sx * e1y - sy * e1x;
        const b = (dx * qx + dy * qy + dz * qz) * inv;
        if (b < 0 || a + b > 1) continue;
        const t = (e2x * qx + e2y * qy + e2z * qz) * inv;
        if (t < 1e-5 || t >= far) continue;
        if (any) return true;
        far = t;
        this.hit = this.order[i]!;
        this.a = a;
        this.b = b;
        this.back = det < 0;
      }
    }
  }
}

/** A number from 0 to 1 that looks random but is the same every time. */
const noise = (n: number) => {
  let h = Math.imul(n ^ (n >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
};
const [G1, G2] = [0.7548776662466927, 0.5698402909980532];
const part = (v: number) => v - Math.floor(v);

/** Day and evening, red, green and blue: six numbers a point. */
export const SIX = 6;

/** Works on every `of`th point from `start`, so that several workers can share a room. */
export class Lighter {
  private readonly rays: Rays;
  readonly mine: Uint32Array;
  constructor(
    readonly scene: LitScene,
    readonly lights: Lights,
    start: number,
    of: number,
  ) {
    this.rays = new Rays(scene.corners);
    const mine: number[] = [];
    let k = 0;
    for (let i = 0; i < scene.used.length; i++)
      if (scene.used[i] === 1 && k++ % of === start) mine.push(i);
    this.mine = new Uint32Array(mine);
  }

  /** Straight from the lights: day, evening and, apart, the sun, which the page draws itself. */
  direct(): { lit: Float32Array; sun: Float32Array } {
    const { rays, mine } = this;
    const { points, normals } = this.scene;
    const { windows, sun, lamps } = this.lights;
    const lit = new Float32Array(mine.length * SIX);
    const sunny = new Float32Array(mine.length);
    const [across, up] = [5, 4];
    for (let m = 0; m < mine.length; m++) {
      const q = mine[m]! * 3;
      const [x, y, z] = [points[q]!, points[q + 1]!, points[q + 2]!];
      const [nx, ny, nz] = [normals[q]!, normals[q + 1]!, normals[q + 2]!];
      const seed = noise(mine[m]! + 1);
      const more = noise(mine[m]! + 77_777);
      for (const { at, u, v, into } of windows) {
        const area = Math.hypot(...u) * Math.hypot(...v);
        for (let k = 0; k < across * up; k++) {
          const a = ((k % across) + part(seed + k * G1)) / across;
          const b = (Math.floor(k / across) + part(more + k * G2)) / up;
          const dx = at[0] + u[0] * a + v[0] * b - x;
          const dy = at[1] + u[1] * a + v[1] * b - y;
          const dz = at[2] + u[2] * a + v[2] * b - z;
          const far = Math.hypot(dx, dy, dz);
          const here = (dx * nx + dy * ny + dz * nz) / far;
          const there = -(dx * into[0] + dy * into[1] + dz * into[2]) / far;
          if (here <= 0 || there <= 0) continue;
          if (rays.cast(x, y, z, dx / far, dy / far, dz / far, far, true)) continue;
          const g = (here * there * area) / (Math.PI * Math.max(0.02, far * far) * across * up);
          // Sky above, grass below, and a soft line between them.
          const s = Math.min(1, Math.max(0, (dy / far) * 5 + 0.5));
          for (let c = 0; c < 3; c++) lit[m * SIX + c]! += g * (SKY[c]! * s + GROUND[c]! * (1 - s));
        }
      }
      if (sun) {
        const here = sun.to[0] * nx + sun.to[1] * ny + sun.to[2] * nz;
        if (here > 0) {
          let seen = 0;
          for (let k = 0; k < 4; k++) {
            const j = (n: number) => (part(seed + k * (n ? G1 : G2) + n * 0.37) - 0.5) * 0.02;
            if (!rays.cast(x, y, z, sun.to[0] + j(0), sun.to[1] + j(1), sun.to[2] + j(2), 60, true))
              seen++;
          }
          sunny[m] = (here * sun.strength * seen) / 4 / Math.PI;
        }
      }
      for (const l of lamps)
        for (let k = 0; k < 4; k++) {
          const t = 2 * Math.PI * part(seed + k * G1);
          const h = part(more + k * G2) * 2 - 1;
          const r = Math.sqrt(1 - h * h) * l.radius;
          const dx = l.at[0] + r * Math.cos(t) - x;
          const dy = l.at[1] + h * l.radius - y;
          const dz = l.at[2] + r * Math.sin(t) - z;
          const far = Math.hypot(dx, dy, dz);
          const here = (dx * nx + dy * ny + dz * nz) / far;
          if (here <= 0) continue;
          if (rays.cast(x, y, z, dx / far, dy / far, dz / far, far, true)) continue;
          const g = here / (4 * 4 * Math.PI * Math.max(0.01, far * far));
          for (let c = 0; c < 3; c++) lit[m * SIX + 3 + c]! += g * l.color[c]!;
        }
    }
    return { lit, sun: sunny };
  }

  /** What the rest of the room hands on, seen along `many` rays. */
  gather(all: Float32Array, round: number, many: number): Float32Array {
    const { rays, mine } = this;
    const { points, normals, corners, spots, colors, open, width } = this.scene;
    void corners;
    const out = new Float32Array(mine.length * SIX);
    for (let m = 0; m < mine.length; m++) {
      const q = mine[m]! * 3;
      const [x, y, z] = [points[q]!, points[q + 1]!, points[q + 2]!];
      const [nx, ny, nz] = [normals[q]!, normals[q + 1]!, normals[q + 2]!];
      const seed = noise(mine[m]! * 31 + round);
      const more = noise(mine[m]! * 17 + round + 5_000);
      // Two directions across the surface.
      const s = nz >= 0 ? 1 : -1;
      const a = -1 / (s + nz);
      const b = nx * ny * a;
      const [ux, uy, uz] = [1 + s * nx * nx * a, s * b, -s * nx];
      const [vx, vy, vz] = [b, s + ny * ny * a, -ny];
      for (let k = 0; k < many; k++) {
        const r2 = (k + seed) / many;
        const t = 2 * Math.PI * part(more + k * 0.6180339887498949);
        const r = Math.sqrt(r2);
        const c = r * Math.cos(t);
        const d = r * Math.sin(t);
        const e = Math.sqrt(1 - r2);
        if (
          !rays.cast(
            x, y, z,
            ux * c + vx * d + nx * e, uy * c + vy * d + ny * e, uz * c + vz * d + nz * e,
            60, false,
          ) // prettier-ignore
        )
          continue;
        const h = rays.hit;
        if (rays.back && !open[h]) continue;
        const o = h * 6;
        const w0 = 1 - rays.a - rays.b;
        const px = spots[o]! * w0 + spots[o + 2]! * rays.a + spots[o + 4]! * rays.b;
        const py = spots[o + 1]! * w0 + spots[o + 3]! * rays.a + spots[o + 5]! * rays.b;
        const from = (Math.floor(py) * width + Math.floor(px)) * SIX;
        for (let i = 0; i < 6; i++)
          // A lamp's own edge is so bright that one ray to it would leave a spot.
          out[m * SIX + i]! += (Math.min(6, all[from + i]!) * colors[h * 3 + (i % 3)]!) / many;
      }
    }
    return out;
  }
}

/** Points that are inside something else take their light from the ones round them. */
export function fill(scene: LitScene, all: Float32Array, n: number) {
  const { charts, used, width } = scene;
  for (let c = 0; c < charts.length; c += 4) {
    const [x, y, w, h] = [charts[c]!, charts[c + 1]!, charts[c + 2]!, charts[c + 3]!];
    let left: number[] = [];
    const has = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) {
      const lit = used[(y + Math.floor(i / w)) * width + x + (i % w)] === 1;
      if (lit) has[i] = 1;
      else left.push(i);
    }
    if (left.length === w * h) continue;
    while (left.length) {
      const found: number[] = [];
      for (const i of left) {
        const [px, py] = [i % w, Math.floor(i / w)];
        let many = 0;
        const to = ((y + py) * width + x + px) * n;
        for (let k = 0; k < n; k++) all[to + k] = 0;
        for (const [dx, dy] of [
          [-1, 0],
          [1, 0],
          [0, -1],
          [0, 1],
        ] as const) {
          // prettier-ignore
          const [a, b] = [px + dx, py + dy];
          if (a < 0 || b < 0 || a >= w || b >= h || !has[b * w + a]) continue;
          many++;
          for (let k = 0; k < n; k++) all[to + k]! += all[((y + b) * width + x + a) * n + k]!;
        }
        if (!many) continue;
        for (let k = 0; k < n; k++) all[to + k]! /= many;
        found.push(i);
      }
      if (!found.length) break;
      for (const i of found) has[i] = 1;
      left = left.filter((i) => !has[i]);
    }
  }
}

/**
 * Takes the grain out of the handed-on light, without carrying it round corners. A first `rough`
 * look has so much grain that it would be taken for shapes, so there everything is blurred.
 */
export function smooth(
  scene: LitScene,
  all: Float32Array,
  wide: number,
  rough = false,
): Float32Array {
  // prettier-ignore
  const { charts, width } = scene;
  const out = all.slice();
  for (let c = 0; c < charts.length; c += 4) {
    const [x, y, w, h] = [charts[c]!, charts[c + 1]!, charts[c + 2]!, charts[c + 3]!];
    // Along the thin edge of a board light hardly changes, so there its points share it.
    const thin = rough || Math.min(w, h) <= 2 ? 0 : 1;
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++) {
        const q = ((y + j) * width + x + i) * SIX;
        const here = [all[q + 1]!, all[q + 4]!];
        // A single dark point, caught between two cushions, goes by its neighbours.
        const round = [i > 0 ? -1 : 1, i < w - 1 ? 1 : -1, j > 0 ? -width : width, j < h - 1 ? width : -width]; // prettier-ignore
        for (const k of [0, 1]) {
          const mean = round.reduce((a, o) => a + all[q + o * SIX + k * 3 + 1]!, 0) / 4;
          if (here[k]! < mean * 0.4) here[k] = mean;
        }
        const sum = [0, 0, 0, 0, 0, 0];
        const share = [0, 0];
        for (let b = Math.max(0, j - 2 * wide); b <= Math.min(h - 1, j + 2 * wide); b += wide)
          for (let a = Math.max(0, i - 2 * wide); a <= Math.min(w - 1, i + 2 * wide); a += wide) {
            const o = ((y + b) * width + x + a) * SIX;
            const near = Math.exp(-((a - i) ** 2 + (b - j) ** 2) / (3 * wide * wide));
            for (const k of [0, 1]) {
              const there = all[o + k * 3 + 1]!;
              const off = (there - here[k]!) / (0.35 * Math.max(here[k]!, there) + 1e-4);
              const g = near * Math.exp(-off * off * thin);
              share[k]! += g;
              for (let e = 0; e < 3; e++) sum[k * 3 + e]! += g * all[o + k * 3 + e]!;
            }
          }
        for (let e = 0; e < 6; e++) out[q + e] = sum[e]! / share[e < 3 ? 0 : 1]!;
      }
  }
  return out;
}

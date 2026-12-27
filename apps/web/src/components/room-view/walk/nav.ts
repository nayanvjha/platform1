import type { RoomDrawing } from '../types';

/** Where a person can stand and walk in a room, on a grid of 5 cm. Metres, x east, z south. */
export type Spot = readonly [number, number];
export type Flat = readonly [x0: number, z0: number, x1: number, z1: number];
/** Half the width of a person. */
export const BODY = 0.2;
const CELL = 0.05;
const M = 1 / 1_000;

/** Everything of the plan that stands on the floor, as seen from above. */
export function footprints(d: RoomDrawing): Map<string, Flat> {
  const out = new Map<string, Flat>();
  for (const p of d.parts) {
    if (p.kind !== 'piece') continue;
    const at: Spot[] = [];
    let low = Infinity;
    if (p.boards) {
      const { at: o, turn_deg, width_mm: w, depth_mm: h, boxes } = p.boards;
      const a = (turn_deg * Math.PI) / 180;
      for (const x of [-w / 2, w / 2])
        for (const z of [-h / 2, h / 2])
          at.push([
            o.x + (x * Math.cos(a) - z * Math.sin(a)) * M,
            o.z + (x * Math.sin(a) + z * Math.cos(a)) * M,
          ]);
      low = Math.min(...boxes.map((b) => b.at[2]! * M));
    }
    for (const { positions: q } of p.patches)
      for (let i = 0; i < q.length; i += 3) {
        at.push([q[i]! * M, q[i + 1]! * M]);
        low = Math.min(low, q[i + 2]! * M);
      }
    // One walks under what hangs high.
    if (!at.length || low > 1.9) continue;
    const [x, z] = [at.map((v) => v[0]), at.map((v) => v[1])];
    const min = (v: number[]) => v.reduce((a, b) => Math.min(a, b));
    const max = (v: number[]) => v.reduce((a, b) => Math.max(a, b));
    out.set(p.id, [min(x), min(z), max(x), max(z)]);
  }
  return out;
}

export class Ground {
  private readonly nx: number;
  private readonly nz: number;
  /** 1 where one can stand, 2 where one can also walk to from the door. */
  private readonly ok: Uint8Array;
  constructor(
    drawing: RoomDrawing,
    private readonly solid: readonly Flat[],
    from: Spot,
  ) {
    const tris: [Spot, Spot, Spot][] = [];
    for (const p of drawing.parts)
      if (p.kind === 'floor')
        for (const { positions: q } of p.patches)
          for (let i = 0; i < q.length; i += 9)
            tris.push([0, 3, 6].map((k) => [q[i + k]! * M, q[i + k + 1]! * M] as const) as never);
    // An edge that belongs to one triangle only is the edge of the floor.
    const edges = new Map<string, [Spot, Spot] | null>();
    const name = (p: Spot) => p.map((v) => Math.round(v * 1_000)).join();
    for (const t of tris)
      for (const k of [0, 1, 2]) {
        const [a, b] = [t[k]!, t[(k + 1) % 3]!];
        const id = [name(a), name(b)].sort().join('|');
        edges.set(id, edges.has(id) ? null : [a, b]);
      }
    const rim = [...edges.values()].filter((e) => e !== null);
    const { w, d } = drawing.size;
    this.nx = Math.ceil(w / CELL);
    this.nz = Math.ceil(d / CELL);
    this.ok = new Uint8Array(this.nx * this.nz);
    for (let i = 0; i < this.ok.length; i++) {
      const p = this.middle(i);
      const stands =
        tris.some((t) => within(t, p)) &&
        rim.every(([a, b]) => away(p, a, b) >= BODY) &&
        solid.every((b) => beside(b, p) >= BODY);
      this.ok[i] = stands ? 1 : 0;
    }
    const start = this.near(from, 1);
    if (start < 0) return;
    const todo = [start];
    this.ok[start] = 2;
    for (let i = todo.pop(); i !== undefined; i = todo.pop())
      for (const j of this.round(i))
        if (this.ok[j] === 1) {
          this.ok[j] = 2;
          todo.push(j);
        }
  }
  private middle(i: number): Spot {
    return [((i % this.nx) + 0.5) * CELL, (Math.floor(i / this.nx) + 0.5) * CELL];
  }
  private cell(x: number, z: number) {
    const [a, b] = [Math.floor(x / CELL), Math.floor(z / CELL)];
    return a < 0 || b < 0 || a >= this.nx || b >= this.nz ? -1 : b * this.nx + a;
  }
  private round(i: number) {
    const x = i % this.nx;
    return [
      x > 0 ? i - 1 : -1,
      x < this.nx - 1 ? i + 1 : -1,
      i - this.nx,
      i + this.nx < this.ok.length ? i + this.nx : -1,
    ].filter((j) => j >= 0);
  }
  private near(p: Spot, least: number) {
    let [best, far] = [-1, Infinity];
    for (let i = 0; i < this.ok.length; i++) {
      if (this.ok[i]! < least) continue;
      const q = this.middle(i);
      const l = (q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2;
      if (l < far) [best, far] = [i, l];
    }
    return best;
  }
  /** Whether there is anywhere to stand at all. */
  get any() {
    return this.ok.includes(2);
  }
  stands(x: number, z: number) {
    const i = this.cell(x, z);
    return i >= 0 && this.ok[i] === 2;
  }
  /** The nearest place to stand. */
  nearest(p: Spot): Spot {
    return this.stands(...p) ? p : this.middle(this.near(p, 2));
  }
  /** One step, along the wall or the furniture where the straight way is shut. */
  step(from: Spot, dx: number, dz: number): Spot {
    const [x, z] = from;
    for (const [a, b] of [
      [dx, dz],
      [dx, 0],
      [0, dz],
    ] as const)
      // prettier-ignore
      if (this.stands(x + a, z + b)) return [x + a, z + b];
    return this.stands(x, z) ? from : this.nearest(from);
  }
  /** Whether every cell the line from `a` to `b` goes through or touches can be stood in. */
  private straight(a: Spot, b: Spot) {
    const cuts = [0, 1];
    for (const k of [0, 1] as const) {
      const [from, to] = [a[k] / CELL, b[k] / CELL];
      const last = Math.max(from, to);
      for (let line = Math.ceil(Math.min(from, to)); line <= last && from !== to; line++)
        cuts.push((line - from) / (to - from));
    }
    // Where it crosses into the next cell, both are looked at; at a corner, all four.
    const e = 1e-6;
    return cuts.every((t) => {
      const [x, z] = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      return [-e, e].every((dx) => [-e, e].every((dz) => this.stands(x + dx, z + dz)));
    });
  }
  /** A way round the furniture, as few straight lines as it takes. */
  way(from: Spot, to: Spot): Spot[] {
    const [a, b] = [this.near(from, 2), this.near(to, 2)];
    if (a < 0 || b < 0) return [];
    const back = new Int32Array(this.ok.length).fill(-1);
    back[b] = b;
    let ring = [b];
    while (ring.length && back[a]! < 0) {
      const next: number[] = [];
      for (const i of ring)
        for (const j of this.round(i))
          if (this.ok[j] === 2 && back[j]! < 0) {
            back[j] = i;
            next.push(j);
          }
      ring = next;
    }
    const all = [this.middle(a)];
    for (let i = a; i !== b; i = back[i]!) all.push(this.middle(back[i]!));
    const out = [all[0]!];
    for (let i = 0; i < all.length - 1;) {
      let j = all.length - 1;
      while (j > i + 1 && !this.straight(all[i]!, all[j]!)) j--;
      out.push(all[j]!);
      i = j;
    }
    return out;
  }
  /** Where to stand to look at a thing: far enough, in front of it, and nothing tall between. */
  view(of: Flat, front: Spot | null, far = 1.7): Spot {
    const [cx, cz] = [(of[0] + of[2]) / 2, (of[1] + of[3]) / 2];
    let [best, least] = [-1, Infinity];
    for (let i = 0; i < this.ok.length; i++) {
      if (this.ok[i] !== 2) continue;
      const p = this.middle(i);
      const gap = beside(of, p);
      const l = Math.hypot(p[0] - cx, p[1] - cz) || 1;
      const turned = front ? 1 - ((p[0] - cx) * front[0] + (p[1] - cz) * front[1]) / l : 0;
      const room = Math.min(...this.solid.map((b) => beside(b, p)), 0.5);
      const cost = Math.abs(gap - far) + turned * 1.2 - room * 0.6;
      if (cost < least) [best, least] = [i, cost];
    }
    return this.middle(best);
  }
}

function within([a, b, c]: readonly [Spot, Spot, Spot], p: Spot) {
  const side = (u: Spot, v: Spot) =>
    (v[0] - u[0]) * (p[1] - u[1]) - (v[1] - u[1]) * (p[0] - u[0]) >= 0;
  const s = side(a, b);
  return s === side(b, c) && s === side(c, a);
}
function away(p: Spot, a: Spot, b: Spot) {
  const [dx, dz] = [b[0] - a[0], b[1] - a[1]];
  const t = Math.min(1, Math.max(0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (dx * dx + dz * dz || 1))); // prettier-ignore
  return Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dz * t);
}
/** How far a point is from a rectangle; 0 inside it. */
export const beside = (b: Flat, [x, z]: Spot) =>
  Math.hypot(Math.max(b[0] - x, 0, x - b[2]), Math.max(b[1] - z, 0, z - b[3]));
export const meet = (a: Flat, b: Flat, gap = 0) =>
  a[0] < b[2] + gap && b[0] < a[2] + gap && a[1] < b[3] + gap && b[1] < a[3] + gap;

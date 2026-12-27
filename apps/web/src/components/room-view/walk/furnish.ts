import type { RoomDrawing } from '../types';
import type { Lights } from './light';
import {
  add,
  by,
  cross,
  dot,
  Maker,
  placed,
  sub,
  unit,
  type Drawn,
  type LitScene,
  type Place,
  type Stuff,
  type V3,
} from './make';
import { footprints, Ground, meet, type Flat, type Spot } from './nav';

/**
 * A drawn room made liveable: the planned pieces exactly as they were drawn, and round them the
 * things that make a room look like one (bedding, curtains, a rug, lamps, books, a plant). Those
 * are only there for the look and are in no plan and no price; the page says so.
 */
export interface Furnished {
  size: V3;
  drawn: Drawn[];
  lit: LitScene;
  lights: Lights;
  /** What glows in the evening. */
  bulbs: { at: V3; radius: number; flat: boolean }[];
  ground: Ground;
  /** Named places to stand and what to look at from there. The first is the door. */
  places: { name: string; at: Spot; to: V3 }[];
}
const M = 1 / 1_000;
type Part = RoomDrawing['parts'][number];
type Tri = [V3, V3, V3];

/* Colours of things that are not planned. They are cloth and paper, not colours of the page. */
const HUE = {
  linen: '#EFEAE0', // token-lint-ignore, ux-allow-raw: cloth
  sheet: '#F6F3EC', // token-lint-ignore, ux-allow-raw: cloth
  bedframe: '#B9AC9A', // token-lint-ignore, ux-allow-raw: cloth
  throw: '#8C9184', // token-lint-ignore, ux-allow-raw: cloth
  cushion: '#A9785A', // token-lint-ignore, ux-allow-raw: cloth
  curtain: '#DDD3C2', // token-lint-ignore, ux-allow-raw: cloth
  rug: '#D3C7B4', // token-lint-ignore, ux-allow-raw: cloth
  skirting: '#F1EDE4', // token-lint-ignore, ux-allow-raw: paint
  brass: '#B08D57', // token-lint-ignore, ux-allow-raw: metal
  dark: '#3A3530', // token-lint-ignore, ux-allow-raw: metal
  shade: '#F3E7D2', // token-lint-ignore, ux-allow-raw: paper
  pot: '#C9BFB0', // token-lint-ignore, ux-allow-raw: clay
  leaf: '#4F6B45', // token-lint-ignore, ux-allow-raw: leaf
  earth: '#4A3B2F', // token-lint-ignore, ux-allow-raw: earth
  art: '#CFC4B2', // token-lint-ignore, ux-allow-raw: paper
  books: ['#8A4B3A', '#D9CDB8', '#3F5560', '#B99A5E', '#6E7B62', '#EDE6D8', '#59463A', '#A7A299'], // token-lint-ignore, ux-allow-raw: paper
};

/** The plan has y to the south and z up, so swapping them turns every triangle round. */
function trisOf({ positions: q, normals: n }: Part['patches'][number]): Tri[] {
  const at = (i: number): V3 => [q[i]! * M, q[i + 2]! * M, q[i + 1]! * M];
  const out: Tri[] = [];
  for (let i = 0; i < q.length; i += 9) {
    const t: Tri = [at(i), at(i + 6), at(i + 3)];
    // Which side is the front is said by its normal; a few shapes are drawn the other way round.
    const front = dot(cross(sub(t[1], t[0]), sub(t[2], t[0])), [n[i / 3]!, n[i / 3 + 2]!, n[i / 3 + 1]!]); // prettier-ignore
    out.push(front < 0 ? [t[0], t[2], t[1]] : t);
  }
  return out;
}
/** Triangles that lie in one plane, and for furniture also touch, so that each door has its own light. */
export function faces(tris: readonly Tri[], apart: boolean): Tri[][] {
  const planes = new Map<string, Tri[]>();
  for (const t of tris) {
    const c = cross(sub(t[1], t[0]), sub(t[2], t[0]));
    if (Math.hypot(...c) < 1e-9) continue;
    const n = unit(c);
    const key = [...n.map((v) => Math.round(v * 100) + 0), Math.round(dot(n, t[0]) * 1_000)].join();
    planes.set(key, [...(planes.get(key) ?? []), t]);
  }
  if (!apart) return [...planes.values()];
  return [...planes.values()].flatMap((all) => {
    const groups: { names: Set<string>; tris: Tri[] }[] = [];
    for (const t of all) {
      const names = t.map((p) => p.map((v) => Math.round(v * 1_000)).join());
      const met = groups.filter((g) => names.some((n) => g.names.has(n)));
      const one = { names: new Set(names), tris: [t] };
      for (const g of met) {
        g.names.forEach((n) => one.names.add(n));
        one.tris.push(...g.tris);
        groups.splice(groups.indexOf(g), 1);
      }
      groups.push(one);
    }
    return groups.map((g) => g.tris);
  });
}
/** The same every time, so that a room looks the same on every visit. */
const chance = (n: number) => {
  const v = Math.sin(n * 127.1 + 11.7) * 43758.5453;
  return v - Math.floor(v);
};

/** Grain runs up a door and along a board, and starts somewhere else on every piece. */
function grain(tris: readonly Tri[], seed: number, along: 'up' | 'long') {
  const n = unit(cross(sub(tris[0]![1], tris[0]![0]), sub(tris[0]![2], tris[0]![0])));
  const v: V3 = Math.abs(n[1]) > 0.9 ? [0, 0, -1] : unit(sub([0, 1, 0], by(n, n[1])));
  const u = cross(v, n);
  const wide = (a: V3) => {
    const all = tris.flat().map((p) => dot(p, a));
    return Math.max(...all) - Math.min(...all);
  };
  const turn = Math.abs(n[1]) > 0.9 || along === 'long' ? wide(u) > wide(v) : false;
  const [ox, oy] = [chance(seed) * 3, chance(seed + 0.5) * 3];
  return (p: V3): [number, number] =>
    turn ? [dot(p, v) + ox, dot(p, u) + oy] : [dot(p, u) + ox, dot(p, v) + oy];
}

export function furnish(drawing: RoomDrawing, step = 0.05): Furnished {
  const make = new Maker(step);
  const { w, d, h } = drawing.size;
  const prints = footprints(drawing);
  /** How high a piece stands. A bed is counted with its head and its bedding. */
  const topOf = (id: string) => {
    const p = drawing.parts.find((q) => q.id === id)!;
    if (id === 'bed') return 1.06;
    return p.boards ? Math.max(...p.boards.boxes.map((b) => (b.at[2]! + b.size[2]!) * M)) : heights(p)[1]; // prettier-ignore
  };
  let seed = 1;
  const windows: Lights['windows'] = [];

  // The room and the pieces, as they were drawn.
  for (const part of drawing.parts) {
    make.owner++;
    const shell = ['floor', 'wall', 'ceiling'].includes(part.kind);
    if (part.boards) {
      drawBoards(make, part, drawing.made, () => seed++);
      continue;
    }
    if (part.id === 'bed') continue;
    const print = prints.get(part.id);
    if (print && part.kind === 'piece') {
      make.boxes.push({
        lo: [print[0], 0, print[1]],
        hi: [print[2], topOf(part.id), print[3]],
        owner: make.owner,
      });
    }
    for (const p of part.patches) {
      const tris = trisOf(p);
      if (p.finish === 'sky' || p.finish === 'glass') {
        if (part.hole) windows.push(...glass(tris, part.hole.out));
        continue;
      }
      const stuff: Stuff =
        part.kind === 'floor'
          ? 'floor'
          : shell
            ? 'paint'
            : p.finish === 'metal'
              ? 'metal'
              : p.finish === 'wood' && (part.kind !== 'piece' || drawing.made.veneer)
                ? 'wood'
                : p.finish === 'fabric'
                  ? 'cloth'
                  : 'smooth';
      for (const f of faces(tris, !shell))
        make.flat(stuff, p.fill, f, {
          uv: stuff === 'wood' ? grain(f, seed++, 'up') : stuff === 'floor' ? ([x, , z]) => [x, z] : undefined, // prettier-ignore
          open: !part.one_sided && !shell,
        });
    }
  }

  skirting(make, drawing);
  const solid = [...prints.values()];
  const holes = drawing.parts.filter((p) => p.hole).map((p) => ({ ...p, box: extent(p) }));
  const door = holes.find((q) => q.kind === 'door');
  const enter: Spot = door
    ? [door.hole!.at.x - door.hole!.out.x * 0.55, door.hole!.at.z - door.hole!.out.z * 0.55]
    : [drawing.eye.x, drawing.eye.z];
  const lamps: Lights['lamps'] = [];
  const bulbs: Furnished['bulbs'] = [];
  const lamp = (at: V3, radius: number, watts: number, flat = false) => {
    lamps.push({ at, radius, color: by([1, 0.78, 0.52], watts) });
    bulbs.push({ at, radius, flat });
  };

  // One light on the ceiling, flat, over the middle of the floor.
  const mid = centre(drawing);
  make.owner++;
  disc(make, 'smooth', HUE.skirting, mid[0], mid[1], h - 0.05, 0.23, 0.05);
  bulbs.push({ at: [mid[0], h - 0.052, mid[1]], radius: 0.21, flat: true });
  lamps.push({ at: [mid[0], h - 0.16, mid[1]], radius: 0.09, color: [76, 60, 42] });

  const bed = prints.get('bed');
  let bedPlace: Place | null = null;
  let foot: Spot = [0, 1];
  if (bed) {
    const turn = headOf(drawing, bed);
    const a = (turn * Math.PI) / 180;
    foot = [Math.round(-Math.sin(a)), Math.round(Math.cos(a))];
    const [cx, cz] = [(bed[0] + bed[2]) / 2, (bed[1] + bed[3]) / 2];
    const wide = foot[0] ? bed[3] - bed[1] : bed[2] - bed[0];
    const long = foot[0] ? bed[2] - bed[0] : bed[3] - bed[1];
    bedPlace = placed(cx - (foot[0] * long) / 2, cz - (foot[1] * long) / 2, turn);
    drawBed(make, bedPlace, wide, long);
    const free = (p: V3, r: number) =>
      p[0] > r && p[2] > r && p[0] < w - r && p[2] < d - r &&
      !solid.some((b) => b !== bed && meet(b, [p[0] - r, p[2] - r, p[0] + r, p[2] + r])) &&
      !holes.some((q) => q.box && meet(q.box, [p[0] - r, p[2] - r, p[0] + r, p[2] + r], 0.05)); // prettier-ignore
    // A lamp hangs on each side where there is room for one.
    for (const side of [-1, 1]) {
      const p = bedPlace.to([side * (wide / 2 + 0.17), 1.18, 0.24]);
      // Not in the face of somebody who comes in.
      if (!free(p, 0.12) || Math.hypot(p[0] - enter[0], p[2] - enter[1]) < 0.9) continue;
      make.owner++;
      rod(make, HUE.dark, [p[0], p[1] + 0.1, p[2]], [p[0], h - 0.002, p[2]], 0.003);
      round(make, 'metal', HUE.brass, [p[0], p[1], p[2]], [[0.022, 0.15], [0.03, 0.12], [0.075, 0.03], [0.088, -0.03]]); // prettier-ignore
      lamp([p[0], p[1] - 0.02, p[2]], 0.05, 11);
    }
    rug(make, drawing, bed, foot, wide, solid);
    // A picture over the head of the bed, unless a window or a wardrobe is there.
    const over = bedPlace.to([0, 1.55, 0]);
    const wall = Math.min(over[0], over[2], w - over[0], d - over[2]) < 0.06;
    const spot: Flat = [over[0] - 0.75, over[2] - 0.75, over[0] + 0.75, over[2] + 0.75];
    if (wall && !holes.some((q) => q.box && meet(q.box, spot)))
      for (const [k, x] of [-0.36, 0.36].entries()) picture(make, bedPlace, x, 1.62, 0.5, 0.68, k);
  }

  for (const part of drawing.parts)
    if (part.boards && part.id.startsWith('desk')) {
      const l = desk(make, part, solid, prints.get(part.id)!, drawing);
      if (l) lamp(l, 0.045, 14);
    } else if (part.boards && part.id.startsWith('shelf')) books(make, part);

  for (const q of holes) if (q.kind === 'window' && q.box) curtains(make, q, h, prints, topOf);
  const pot = plant(make, drawing, solid, holes, enter);
  if (pot) solid.push(pot);

  const ground = new Ground(drawing, solid, enter);
  const places: Furnished['places'] = [];
  if (ground.any) {
    const middle = (b: Flat, y: number): V3 => [(b[0] + b[2]) / 2, y, (b[1] + b[3]) / 2];
    const start = ground.nearest(enter);
    const ahead = bed ? middle(bed, 0.95) : ([mid[0], 1.1, mid[1]] as V3);
    places.push({ name: 'Door', at: start, to: away(start, ahead) });
    if (bed) places.push({ name: 'Bed', at: ground.view(bed, foot, 0.9), to: middle(bed, 0.75) });
    for (const [id, name] of [
      ['desk', 'Table'],
      ['shelf', 'Shelves'],
      ['wardrobe', 'Wardrobe'],
    ] as const) {
      // prettier-ignore
      const found = drawing.parts.find((p) => p.id.startsWith(id) && prints.has(p.id));
      if (!found) continue;
      const b = prints.get(found.id)!;
      const to = middle(b, id === 'desk' ? 0.85 : 1.25);
      // A wardrobe is tall: from nearer, a phone shows nothing but its doors.
      const far = id === 'desk' ? 1.1 : id === 'shelf' ? 1.8 : 2.8;
      places.push({ name, at: ground.view(b, frontOf(b, w, d), far), to });
    }
  }
  const { drawn, lit } = make.done();
  return {
    size: [w, h, d],
    drawn,
    lit,
    lights: { windows, sun: sunFor(windows), lamps },
    bulbs,
    ground,
    places,
  };
}
/** From very near, one looks past a thing and not at its middle. */
const away = (from: Spot, to: V3): V3 =>
  Math.hypot(to[0] - from[0], to[2] - from[1]) < 0.8 ? [to[0], 1.2, to[2]] : to;

function extent(p: Part): Flat | null {
  const all = p.patches.flatMap((q) => trisOf(q).flat());
  if (!all.length) return null;
  const [x, z] = [all.map((v) => v[0]), all.map((v) => v[2])];
  return [Math.min(...x), Math.min(...z), Math.max(...x), Math.max(...z)];
}
function heights(p: Part): [number, number] {
  const y = p.patches.flatMap((q) => trisOf(q).flat().map((v) => v[1])); // prettier-ignore
  return [Math.min(...y), Math.max(...y)];
}
/** The middle of the floor by area, which for a room with a corner cut out is not the middle of its size. */
function centre(d: RoomDrawing): Spot {
  let [x, z, all] = [0, 0, 0];
  for (const p of d.parts)
    if (p.kind === 'floor')
      for (const [a, b, c] of p.patches.flatMap((q) => trisOf(q))) {
        const k = Math.abs((b[0] - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (b[2] - a[2]));
        x += ((a[0] + b[0] + c[0]) / 3) * k;
        z += ((a[2] + b[2] + c[2]) / 3) * k;
        all += k;
      }
  return all ? [x / all, z / all] : [d.size.w / 2, d.size.d / 2];
}
/** A piece looks into the room from the wall it stands nearest to. */
function frontOf(b: Flat, w: number, d: number): Spot {
  const long = b[2] - b[0] >= b[3] - b[1];
  if (long) return b[1] < d - b[3] ? [0, 1] : [0, -1];
  return b[0] < w - b[2] ? [1, 0] : [-1, 0];
}

function glass(tris: readonly Tri[], out: { x: number; z: number }): Lights['windows'] {
  // The panes of one window together: the bars between them are drawn and keep the light out themselves.
  const all = tris.flat();
  if (!all.length) return [];
  const n: V3 = [out.x, 0, out.z];
  const u: V3 = [out.z, 0, -out.x];
  const span = (a: V3): [number, number] => {
    const s = all.map((p) => dot(p, a));
    return [Math.min(...s), Math.max(...s)];
  };
  const [u0, u1] = span(u);
  const [y0, y1] = span([0, 1, 0]);
  const [, far] = span(n);
  const at = add(add(by(u, u0), [0, y0, 0]), by(n, far + 0.05));
  return [{ at, u: by(u, u1 - u0), v: [0, y1 - y0, 0], into: by(n, -1) }];
}
/** Sun through the largest window, a little from the side, so that it falls well into the room. */
function sunFor(windows: Lights['windows']): Lights['sun'] {
  const size = (w: Lights['windows'][number]) => Math.hypot(...w.u) * Math.hypot(...w.v);
  const big = [...windows].sort((a, b) => size(b) - size(a))[0];
  if (!big) return null;
  const out = by(big.into, -1);
  return { to: unit(add(add(out, by(unit(big.u), 0.62)), [0, 0.8, 0])), strength: 7.5 };
}

function drawBoards(make: Maker, part: Part, made: RoomDrawing['made'], next: () => number) {
  const b = part.boards!;
  const place = placed(b.at.x, b.at.z, b.turn_deg);
  for (const x of b.boxes) {
    const [bw, bd, bh] = x.size as [number, number, number];
    const lo: V3 = [(x.at[0]! - b.width_mm / 2) * M, x.at[2]! * M, (x.at[1]! - b.depth_mm / 2) * M];
    const hi = add(lo, [bw * M, bh * M, bd * M]);
    const [ox, oy] = [chance(next()) * 3, chance(next()) * 3];
    // Along the board, whichever way it lies.
    const long = [bw, bh, bd].indexOf(Math.max(bw, bh, bd));
    const at = (p: V3): V3 => {
      const q = sub(p, [b.at.x, 0, b.at.z]);
      const a = (-b.turn_deg * Math.PI) / 180;
      return [q[0] * Math.cos(a) - q[2] * Math.sin(a), q[1], q[0] * Math.sin(a) + q[2] * Math.cos(a)]; // prettier-ignore
    };
    make.box(made.veneer ? 'wood' : 'smooth', made.hex, lo, hi, place, {
      uv: (p) => {
        const q = at(p);
        const [i, j] = [0, 1, 2].filter((k) => k !== long) as [number, number];
        return [q[i]! + q[j]! + ox, q[long]! + oy];
      },
      open: true,
    });
  }
}

/** Along the foot of every wall. Its edges on the floor leave the doors out by themselves. */
function skirting(make: Maker, drawing: RoomDrawing) {
  const lines = new Map<string, { n: V3; u: V3; c: number; spans: [number, number][] }>();
  for (const part of drawing.parts) {
    if (part.kind !== 'wall') continue;
    for (const t of part.patches.flatMap((p) => trisOf(p))) {
      const n = unit(cross(sub(t[1], t[0]), sub(t[2], t[0])));
      if (Math.abs(n[1]) > 0.1) continue;
      const low = t.filter((p) => p[1] < 0.001);
      if (low.length !== 2) continue;
      const u: V3 = [n[2], 0, -n[0]];
      const c = dot(n, t[0]);
      const key = [n[0], n[2], c].map((v) => Math.round(v * 1_000)).join();
      const line = lines.get(key) ?? { n, u, c, spans: [] };
      const [a, b] = low.map((p) => dot(p, u)) as [number, number];
      line.spans.push([Math.min(a, b), Math.max(a, b)]);
      lines.set(key, line);
    }
  }
  for (const { n, u, c, spans } of lines.values()) {
    const whole: [number, number][] = [];
    for (const s of spans.sort((p, q) => p[0] - q[0])) {
      const last = whole.at(-1);
      if (last && s[0] <= last[1] + 0.002) last[1] = Math.max(last[1], s[1]);
      else whole.push([...s]);
    }
    for (const [a, b] of whole) {
      if (b - a < 0.05) continue;
      make.owner++;
      const place: Place = { to: (p) => add(add(by(u, p[0]), by(n, c + p[2])), [0, p[1], 0]) };
      make.box('smooth', HUE.skirting, [a, 0, 0], [b, 0.08, 0.012], place, { step: 0.08 });
    }
  }
}

/** Which way the bed lies: 0 has its head to the north, 90 to the east, 180 south, 270 west. */
export function headOf(d: RoomDrawing, bed: Flat): number {
  const part = d.parts.find((p) => p.id === 'bed')!;
  // The pillows are the highest things on it.
  const all = part.patches.flatMap((p) => trisOf(p));
  const top = Math.max(...all.flat().map((v) => v[1]));
  const high = all.flat().filter((v) => v[1] > top - 0.03);
  const mean = (k: 0 | 2) => high.reduce((a, v) => a + v[k], 0) / (high.length || 1);
  const x = (mean(0) - (bed[0] + bed[2]) / 2) / (bed[2] - bed[0]);
  const z = (mean(2) - (bed[1] + bed[3]) / 2) / (bed[3] - bed[1]);
  if (Math.max(Math.abs(x), Math.abs(z)) < 0.08) {
    // No pillows to go by: the head is at the nearest wall.
    const near = [bed[1], d.size.w - bed[2], d.size.d - bed[3], bed[0]];
    return near.indexOf(Math.min(...near)) * 90;
  }
  return Math.abs(x) > Math.abs(z) ? (x > 0 ? 90 : 270) : z > 0 ? 180 : 0;
}

const slow = (x: number) => x * x * (3 - 2 * x);
const wave = (x: number, z: number, n: number) =>
  Math.sin(x * 7.3 + n) * Math.sin(z * 5.1 + n * 2.1) * 0.5 +
  Math.sin(x * 15.7 + z * 11.3 + n * 3.7) * 0.3 +
  Math.sin(z * 23.1 - x * 9.7 + n) * 0.2;

function drawBed(make: Maker, at: Place, wide: number, long: number) {
  const x = wide / 2;
  make.owner++;
  const cloth = { step: 0.06 };
  // Head and base in one cloth, the mattress on it.
  cushion(make, HUE.bedframe, at, [-x, 0.02, 0], [x, 1.06, 0.085], 0.025, cloth);
  cushion(make, HUE.bedframe, at, [-x + 0.01, 0.07, 0.08], [x - 0.01, 0.29, long], 0.025, cloth);
  for (const a of [-1, 1])
    for (const z of [0.25, long - 0.18])
      make.box('smooth', HUE.dark, [a * (x - 0.14) - 0.03, 0, z - 0.03], [a * (x - 0.14) + 0.03, 0.08, z + 0.03], at); // prettier-ignore
  make.owner++;
  const [mx, m0, m1, top] = [x - 0.03, 0.09, long - 0.03, 0.5];
  cushion(make, HUE.sheet, at, [-mx, 0.29, m0], [mx, top, m1], 0.05, cloth);
  // The quilt lies over it and hangs down on three sides.
  make.owner++;
  const [fold, hang, r] = [0.72, 0.27, 0.06];
  const over = mx + hang;
  const bend = (u: number, edge: number): [number, number] => {
    // Along the top, round the edge, down the side.
    const a = Math.abs(u) - (edge - r);
    const s = Math.sign(u);
    if (a <= 0) return [u, 0];
    const q = Math.min(a / r, Math.PI / 2);
    const down = Math.max(0, a - (r * Math.PI) / 2);
    return [s * (edge - r + r * Math.sin(q) + 0.02 * slow(Math.min(1, down * 5))), r * (1 - Math.cos(q)) + down]; // prettier-ignore
  };
  const quilt =
    (lift: number, z0: number, z1: number, hangs: boolean) =>
    (s: number, t: number): V3 => {
      // prettier-ignore
      const u = (s * 2 - 1) * over;
      const v = z0 + t * (z1 - z0);
      const [px, dy] = bend(u, mx + 0.022 + lift);
      const [pz, dz] = hangs ? bend(v - m0, m1 - m0 + 0.03 + lift) : [v - m0, 0];
      const fall = Math.min(hang, Math.hypot(dy, dz));
      const soft = 0.011 * wave(u, v, 1.3) * (1 - fall / hang / 2);
      const folds = 0.012 * Math.sin((dy > dz ? v : u) * 21) * slow(fall / hang);
      const out = (Math.sign(u) * (dy > 0.05 ? 1 : 0) || 0) * folds;
      // The turned-down end is thicker.
      const puff = lift + 0.02 * Math.sin(Math.min(1, (v - z0) / 0.12) * (Math.PI / 2));
      return at.to([px + out, top + puff + soft - fall, m0 + pz + (dz > 0.05 ? folds : 0)]);
    };
  make.curved('cloth', HUE.linen, 60, 60, quilt(0.01, fold, m1 + hang, true), cloth);
  make.curved('cloth', HUE.sheet, 50, 10, quilt(0.028, fold - 0.02, fold + 0.2, false), cloth);
  const z = m1 - 0.62;
  make.curved('cloth', HUE.throw, 60, 16, quilt(0.026, z, z + 0.46, false), cloth);
  // Two sleeping pillows a side on a wide bed, and one small cushion.
  make.owner++;
  const two = wide > 1.3;
  const pw = Math.min(0.68, two ? mx - 0.05 : mx * 1.6);
  for (const a of two ? [-1, 1] : [0]) {
    const px = a * (mx / 2);
    pillow(make, HUE.sheet, at, [px, top + 0.06, 0.36], pw, 0.44, 0.075, 0.18, 1 + a);
    pillow(make, HUE.linen, at, [px, top + 0.18, 0.24], pw * 0.96, 0.44, 0.075, 0.95, 3 + a);
  }
  pillow(make, HUE.cushion, at, [0.02, top + 0.16, 0.47], 0.44, 0.3, 0.06, 1.0, 8);
}

/** A box with soft edges. */
function cushion(make: Maker, hex: string, at: Place, lo: V3, hi: V3, r: number, give = {}) {
  const c = by(add(lo, hi), 0.5);
  const half = by(sub(hi, lo), 0.5);
  // Six bent sheets, each a face that rounds off towards its edges.
  const sheet = (k: 0 | 1 | 2, sign: number) => {
    const [i, j] = [(k + 1) % 3, (k + 2) % 3] as [number, number];
    const f = (s: number, t: number): V3 => {
      const p: [number, number, number] = [0, 0, 0];
      p[k] = sign * half[k];
      p[i] = sign * (s * 2 - 1) * half[i]!;
      p[j] = (t * 2 - 1) * half[j]!;
      // Pull back to the inner box, then out again by the radius.
      const inner = p.map((v, q) => Math.max(-(half[q]! - r), Math.min(half[q]! - r, v))) as unknown as V3; // prettier-ignore
      const out = sub(p, inner);
      return at.to(add(c, add(inner, by(unit(out), r))));
    };
    make.curved('cloth', hex, 12, 12, eased(f, half[i]!, half[j]!, r), give);
  };
  for (const k of [0, 1, 2] as const) for (const s of [-1, 1]) sheet(k, s);
  const k = 0.004 + r * 0.45;
  make.box('cloth', hex, add(lo, [k, k, k]), sub(hi, [k, k, k]), at, { hidden: true, step: 9 }); // prettier-ignore
}
/** Spends more of a sheet's pieces on its round edges. */
const eased = (f: (s: number, t: number) => V3, a: number, b: number, r: number) => {
  const e = (s: number, half: number) => {
    const rim = (r * 1.05) / (2 * half);
    if (s < 0.25) return (s / 0.25) * rim;
    if (s > 0.75) return 1 - ((1 - s) / 0.25) * rim;
    return rim + ((s - 0.25) / 0.5) * (1 - 2 * rim);
  };
  return (s: number, t: number) => f(e(s, a), e(t, b));
};

function pillow(
  make: Maker,
  hex: string,
  at: Place,
  c: V3,
  w: number,
  d: number,
  puff: number,
  lean: number,
  n: number,
) {
  // prettier-ignore
  make.owner++;
  const [cs, sn] = [Math.cos(lean), Math.sin(lean)];
  const f =
    (side: number) =>
    (s: number, t: number): V3 => {
      const [u, v] = [(side > 0 ? s : 1 - s) * 2 - 1, t * 2 - 1];
      const fat = Math.max(0, (1 - u ** 4) * (1 - v ** 4)) ** 0.55;
      // The corners stay out and the sides draw in a little.
      const px = (u * w * (1 - 0.07 * (1 - v * v))) / 2;
      const pz = (-v * d * (1 - 0.07 * (1 - u * u))) / 2;
      const py = side * fat * puff + 0.008 * fat * wave(u * 2, v * 2, n);
      // Leaning back against the head: up the slope is away from the sleeper.
      return at.to([c[0] + px, c[1] + py * cs - pz * sn, c[2] + pz * cs + py * sn]);
    };
  for (const side of [1, -1]) make.curved('cloth', hex, 20, 16, f(side), { step: 0.045 });
  const e = lean > 0.6 ? [w * 0.36, d * 0.27, puff * 0.55] : [w * 0.36, puff * 0.4, d * 0.32];
  make.box('cloth', hex, sub(c, e as unknown as V3), add(c, e as unknown as V3), at, { hidden: true, step: 9 }); // prettier-ignore
}

function rug(make: Maker, room: RoomDrawing, bed: Flat, foot: Spot, wide: number, solid: Flat[]) {
  const { w, d } = room.size;
  const [cx, cz] = [(bed[0] + bed[2]) / 2, (bed[1] + bed[3]) / 2];
  const half = wide / 2 + 0.45;
  const long = foot[0] ? bed[2] - bed[0] : bed[3] - bed[1];
  let r: [number, number, number, number] = foot[0]
    ? [cx - foot[0] * long * 0.15, cz - half, cx + foot[0] * (long / 2 + 0.55), cz + half]
    : [cx - half, cz - foot[1] * long * 0.15, cx + half, cz + foot[1] * (long / 2 + 0.55)];
  r = [Math.min(r[0], r[2]), Math.min(r[1], r[3]), Math.max(r[0], r[2]), Math.max(r[1], r[3])];
  // It ends before the walls and before whatever else stands there.
  r = [Math.max(r[0], 0.12), Math.max(r[1], 0.12), Math.min(r[2], w - 0.12), Math.min(r[3], d - 0.12)]; // prettier-ignore
  for (const b of solid) {
    if (b === bed || !meet(r, b, 0.06)) continue;
    const cuts = ([
      [b[2] + 0.06, r[1], r[2], r[3]], [r[0], b[3] + 0.06, r[2], r[3]],
      [r[0], r[1], b[0] - 0.06, r[3]], [r[0], r[1], r[2], b[1] - 0.06],
    ] as (typeof r)[]).filter((q) => q[2] > q[0] && q[3] > q[1]); // prettier-ignore
    const area = (q: typeof r) => (q[2] - q[0]) * (q[3] - q[1]);
    r = cuts.sort((p, q) => area(q) - area(p))[0] ?? r;
  }
  if (r[2] - r[0] < 0.9 || r[3] - r[1] < 0.9) return;
  make.owner++;
  make.box('cloth', HUE.rug, [r[0], 0.001, r[1]], [r[2], 0.014, r[3]], undefined, {
    uv: ([x, , z]) => [x * 0.4, z * 0.4],
  });
}

function rod(make: Maker, hex: string, a: V3, b: V3, r: number, stuff: Stuff = 'metal') {
  const n = unit(sub(b, a));
  const u = unit(cross(n, Math.abs(n[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]));
  const v = cross(n, u);
  make.curved(stuff, hex, 10, 1, (s, t) => {
    const q = s * 2 * Math.PI;
    return add(add(a, by(sub(b, a), t)), add(by(u, r * Math.cos(q)), by(v, r * Math.sin(q))));
  }, { step: 0.1 }); // prettier-ignore
}
/** Turned on a lathe: radius and height, from the top down. */
function round(
  make: Maker,
  stuff: Stuff,
  hex: string,
  at: V3,
  line: readonly (readonly [number, number])[],
) {
  // prettier-ignore
  const n = line.length - 1;
  make.curved(stuff, hex, 24, n * 3, (s, t) => {
    const k = Math.min(n - 1, Math.floor(t * n));
    const f = t * n - k;
    const [r, y] = [0, 1].map((i) => line[k]![i]! + (line[k + 1]![i]! - line[k]![i]!) * f) as [number, number]; // prettier-ignore
    const a = -s * 2 * Math.PI;
    return add(at, [r * Math.cos(a), y, r * Math.sin(a)]);
  }); // prettier-ignore
}
function disc(
  make: Maker,
  stuff: Stuff,
  hex: string,
  x: number,
  z: number,
  y: number,
  r: number,
  tall: number,
) {
  // prettier-ignore
  round(make, stuff, hex, [x, y, z], [[r * 0.96, tall], [r, tall * 0.7], [r, 0], [r * 0.93, -0.001]]); // prettier-ignore
}

function picture(make: Maker, at: Place, x: number, y: number, w: number, h: number, n: number) {
  make.owner++;
  const [a, b] = [w / 2, h / 2];
  const e = 0.018;
  for (const [lo, hi] of [
    [[x - a, y - b, 0.002], [x + a, y - b + e, 0.026]], [[x - a, y + b - e, 0.002], [x + a, y + b, 0.026]],
    [[x - a, y - b, 0.002], [x - a + e, y + b, 0.026]], [[x + a - e, y - b, 0.002], [x + a, y + b, 0.026]],
  ] as [V3, V3][]) make.box('metal', HUE.brass, lo, hi, at, { step: 0.2 }); // prettier-ignore
  const p = (u: number, v: number) => at.to([x + u * a, y + v * b, 0.014]);
  make.flat('art', HUE.sheet, [[p(-1, -1), p(1, -1), p(1, 1)], [p(-1, -1), p(1, 1), p(-1, 1)]], {
    color: HUE.art,
    uv: (_, s, t) => [(s + n) / 2, t],
  }); // prettier-ignore
}

/** A lamp, two books and a chair for a table. Gives the place of the lamp's bulb. */
function desk(make: Maker, part: Part, solid: Flat[], own: Flat, room: RoomDrawing): V3 | null {
  const b = part.boards!;
  const [w, d] = [b.width_mm * M, b.depth_mm * M];
  const top = Math.max(...b.boxes.map((x) => (x.at[2]! + x.size[2]!) * M));
  if (top > 1 || w < 0.7) return null;
  const at = placed(b.at.x, b.at.z, b.turn_deg);
  make.owner++;
  const [lx, lz] = [w / 2 - 0.17, -d / 2 + 0.17];
  const base = at.to([lx, top, lz]);
  round(make, 'metal', HUE.brass, base, [
    [0.012, 0.3],
    [0.011, 0.03],
    [0.07, 0.014],
    [0.072, 0],
  ]);
  round(make, 'shade', HUE.shade, base, [
    [0.085, 0.47],
    [0.13, 0.27],
  ]);
  make.owner++;
  let y = top;
  for (const [k, [bw, bd, bh]] of [
    [0.24, 0.17, 0.028],
    [0.21, 0.15, 0.022],
    [0.17, 0.12, 0.018],
  ].entries()) {
    // prettier-ignore
    const x = -w / 2 + 0.1 + k * 0.012;
    make.box('smooth', HUE.books[[2, 1, 0][k]!]!, [x, y, -d / 2 + 0.09], [x + bw!, y + bh!, -d / 2 + 0.09 + bd!], at, { step: 0.08 }); // prettier-ignore
    y += bh!;
  }
  // The chair is pushed in, so that only its back is in the way.
  make.owner++;
  const [cw, out] = [0.23, 0.13];
  const z1 = d / 2 + out;
  const back = [at.to([-cw, 0, d / 2]), at.to([cw, 0, z1])];
  const print: Flat = [
    Math.min(back[0]![0], back[1]![0]), Math.min(back[0]![2], back[1]![2]),
    Math.max(back[0]![0], back[1]![0]), Math.max(back[0]![2], back[1]![2]),
  ]; // prettier-ignore
  const inside = print[0] > 0 && print[1] > 0 && print[2] < room.size.w && print[3] < room.size.d;
  const legs = b.boxes.some((x) => x.at[0]! * M < w / 2 + cw && (x.at[0]! + x.size[0]!) * M > w / 2 - cw && x.at[2]! < 400 && (x.at[1]! + x.size[1]!) * M > d - 0.4); // prettier-ignore
  if (inside && !legs && top > 0.68 && !solid.some((s) => s !== own && meet(s, print, 0.45))) {
    cushion(make, HUE.curtain, at, [-cw, 0.42, z1 - 0.46], [cw, 0.47, z1 - 0.03], 0.02);
    cushion(make, HUE.curtain, at, [-cw + 0.01, 0.6, z1 - 0.045], [cw - 0.01, 0.84, z1], 0.018);
    for (const a of [-1, 1]) {
      const x = a * (cw - 0.025);
      rod(make, HUE.dark, at.to([x, 0, z1 - 0.012]), at.to([x, 0.7, z1 - 0.03]), 0.011);
      rod(make, HUE.dark, at.to([x, 0, z1 - 0.43]), at.to([x, 0.43, z1 - 0.42]), 0.011);
    }
    solid.push(print);
  }
  return [base[0], base[1] + 0.35, base[2]];
}

/** Books and boxes on some of the shelves, the rest is left free. */
function books(make: Maker, part: Part) {
  const b = part.boards!;
  const at = placed(b.at.x, b.at.z, b.turn_deg);
  const [ox, oz] = [b.width_mm / 2, b.depth_mm / 2];
  const flat = b.boxes.filter((x) => x.size[2]! < 60 && x.size[0]! > 150 && x.size[1]! > 120);
  const up = b.boxes.filter((x) => x.size[0]! < 60 && x.size[2]! > 150 && x.size[1]! > 120);
  make.owner++;
  let n = 5;
  for (const s of flat) {
    const y = s.at[2]! + s.size[2]!;
    const above = flat.filter((q) => q.at[2]! > y + 80 && q.at[0]! < s.at[0]! + s.size[0]! && q.at[0]! + q.size[0]! > s.at[0]!); // prettier-ignore
    if (!above.length) continue;
    const room = Math.min(...above.map((q) => q.at[2]!)) - y;
    const stops = up
      .filter((q) => q.at[2]! < y + 100 && q.at[2]! + q.size[2]! > y + 100)
      .filter((q) => q.at[0]! > s.at[0]! + 40 && q.at[0]! < s.at[0]! + s.size[0]! - 40)
      .map((q) => [q.at[0]!, q.at[0]! + q.size[0]!] as const)
      .sort((p, q) => p[0] - q[0]);
    let from = s.at[0]!;
    for (const [a, c] of [...stops, [s.at[0]! + s.size[0]!, 0] as const]) {
      const [x0, x1] = [from + 12, a - 12];
      from = c;
      n++;
      if (x1 - x0 < 120 || chance(n * 3.3) < 0.18) continue;
      const until = x0 + (x1 - x0) * (0.35 + 0.5 * chance(n * 1.7));
      for (let x = x0; x < until;) {
        n++;
        const t = 18 + 26 * chance(n);
        const tall = Math.min(room - 25, 190 + 80 * chance(n + 0.3));
        const deep = 130 + 50 * chance(n + 0.6);
        if (tall < 90 || x + t > x1) break;
        const front = s.at[1]! + s.size[1]! - 25;
        make.box(
          'smooth',
          HUE.books[Math.floor(chance(n + 0.9) * HUE.books.length)]!,
          [(x - ox) * M, y * M, (front - deep - oz) * M],
          [(x + t - 1.5 - ox) * M, (y + tall) * M, (front - oz) * M],
          at,
          { step: 0.12 },
        );
        x += t;
      }
    }
  }
}

function curtains(
  make: Maker,
  q: Part & { box: Flat | null },
  h: number,
  prints: ReadonlyMap<string, Flat>,
  topOf: (id: string) => number,
) {
  const { at, out } = q.hole!;
  const [low, high] = heights(q);
  const box = q.box!;
  const across: Spot = [Math.abs(out.z), Math.abs(out.x)];
  const wide = across[0] ? box[2] - box[0] : box[3] - box[1];
  const top = Math.min(h - 0.03, high + 0.22);
  // Into the room from the wall, and along it.
  const to = (s: number, y: number, into: number): V3 => [
    at.x + across[0] * s - out.x * into, y, at.z + across[1] * s - out.z * into,
  ]; // prettier-ignore
  const wing = Math.min(0.42, Math.max(0.24, wide * 0.24));
  const wings = [-1, 1].flatMap((side) => {
    const [a, b] = [side * (wide / 2 - 0.1), side * (wide / 2 + wing - 0.06)];
    const [p, r] = [to(Math.min(a, b), 0, 0.15), to(Math.max(a, b), 0, 0.02)];
    const print: Flat = [Math.min(p[0], r[0]), Math.min(p[2], r[2]), Math.max(p[0], r[0]), Math.max(p[2], r[2])]; // prettier-ignore
    // Something stands there: down to the sill if it is lower than that, otherwise no curtain.
    const under = [...prints].filter(([, b]) => meet(b, print, -0.005));
    if (under.some(([id]) => topOf(id) > low - 0.08)) return [];
    return [{ side, a, b, bottom: under.length ? low - 0.06 : 0.015 }];
  });
  make.owner++;
  if (wings.length < 2) {
    // No room for a pair, so a blind, drawn half way up.
    const place: Place = { to: (p) => to(p[0], p[1], p[2]) };
    const e = wide / 2 + 0.05;
    const flip = across[0] ? out.z > 0 : out.x < 0;
    const turned: Place = flip ? { to: (p) => place.to([-p[0], p[1], p[2]]) } : place;
    for (let k = 0; k < 4; k++)
      cushion(make, HUE.curtain, turned, [-e, high - 0.3 + k * 0.09, 0.015], [e, high - 0.18 + k * 0.09, 0.05 - k * 0.006], 0.012); // prettier-ignore
    return;
  }
  rod(make, HUE.brass, to(-wide / 2 - wing, top, 0.09), to(wide / 2 + wing, top, 0.09), 0.011);
  for (const { side, a, b, bottom } of wings) {
    const waves = Math.round(Math.abs(b - a) / 0.075);
    const [s0, s1] = [Math.min(a, b), Math.max(a, b)];
    const turned = out.x + out.z > 0 ? 1 : 0;
    make.curved('cloth', HUE.curtain, waves * 8, 10, (s, t) => {
      const u = turned === (out.x ? 1 : 0) ? s : 1 - s;
      const q = u * waves * 2 * Math.PI + Math.sin(t * 2.2 + side) * 0.35;
      const deep = 0.022 + 0.014 * (1 - t);
      return to(s0 + (s1 - s0) * u + 0.008 * Math.sin(2 * q), bottom + (top - bottom) * t, 0.09 + deep * Math.sin(q)); // prettier-ignore
    }, { step: 0.03 }); // prettier-ignore
    const c = [to(s0, bottom, 0.045), to(s1, bottom, 0.045), to(s1, top, 0.045), to(s0, top, 0.045)] as const; // prettier-ignore
    make.flat('cloth', HUE.curtain, [[c[0], c[1], c[2]], [c[0], c[2], c[3]]], { hidden: true, open: true, step: 0.2 }); // prettier-ignore
  }
}
/** In a corner with room for it, away from the door. Gives where it stands. */
function plant(
  make: Maker,
  { size: { w, d }, parts }: RoomDrawing,
  solid: readonly Flat[],
  holes: readonly { box: Flat | null; kind: string }[],
  enter: Spot,
): Flat | null {
  const r = 0.2;
  const floor = parts.filter((p) => p.kind === 'floor').flatMap((p) => p.patches.flatMap((q) => trisOf(q))); // prettier-ignore
  const on = (x: number, z: number) =>
    floor.some(([a, b, c]) => {
      const s = (p: V3, q: V3) => (q[0] - p[0]) * (z - p[2]) - (q[2] - p[2]) * (x - p[0]) >= 0;
      return s(a, b) === s(b, c) && s(b, c) === s(c, a);
    });
  const e = 0.3;
  const corner = ([[e, e], [w - e, e], [e, d - e], [w - e, d - e]] as Spot[])
    .filter(([x, z]) => on(x, z))
    .filter(([x, z]) => !solid.some((b) => meet(b, [x - r, z - r, x + r, z + r], 0.05)))
    // Not where it would shut the way beside a piece.
    .filter(([x, z]) => solid.every((b) => !meet(b, [x - r, z - r, x + r, z + r], 0.5)))
    .filter(([x, z]) => !holes.some((q) => q.box && meet(q.box, [x - r, z - r, x + r, z + r], q.kind === 'door' ? 0.35 : 0.2))) // prettier-ignore
    .sort((p, q) => Math.hypot(q[0] - enter[0], q[1] - enter[1]) - Math.hypot(p[0] - enter[0], p[1] - enter[1]))[0]; // prettier-ignore
  if (!corner) return null;
  const [x, z] = corner;
  make.owner++;
  round(
    make,
    'smooth',
    HUE.pot,
    [x, 0, z],
    [
      [0.13, 0.3],
      [0.15, 0.31],
      [0.155, 0.28],
      [0.11, 0],
    ],
  );
  round(
    make,
    'smooth',
    HUE.earth,
    [x, 0, z],
    [
      [0.001, 0.285],
      [0.135, 0.28],
    ],
  );
  make.box('smooth', HUE.pot, [x - 0.08, 0.01, z - 0.08], [x + 0.08, 0.27, z + 0.08], undefined, { hidden: true, step: 9 }); // prettier-ignore
  for (let k = 0; k < 15; k++) {
    const a = k * 2.4 + chance(k) * 0.5;
    const tall = 0.65 + 0.6 * chance(k + 20) - (k / 15) * 0.25;
    const lean = 0.08 + 0.24 * (k / 15);
    const wide = 0.05 + 0.03 * chance(k + 40);
    const [ca, sa] = [Math.cos(a), Math.sin(a)];
    make.curved('leaf', HUE.leaf, 4, 14, (s, t) => {
      // A stem for the first half, then a long blade that bends over.
      const out = 0.02 + lean * t * t;
      const y = 0.27 + tall * (t - 0.22 * t * t * t);
      const blade = t < 0.3 ? 0.006 : 0.006 + wide * Math.sin(((t - 0.3) / 0.7) * Math.PI) ** 0.8;
      const u = (s * 2 - 1) * blade;
      const cup = 0.25 * Math.abs(u);
      return [x + ca * out - sa * u, y + cup, z + sa * out + ca * u];
    }, { step: 0.08 }); // prettier-ignore
  }
  return [x - r, z - r, x + r, z + r];
}

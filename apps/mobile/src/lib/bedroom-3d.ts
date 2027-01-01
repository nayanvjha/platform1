import type { RoomDrawingDone } from '@tatva/contracts';
import { z } from 'zod';

/**
 * The room in 3D on the phone. Tatva's server sends the room as shapes and colours
 * (`/room/drawing`); this turns them into flat outlines for one view, drawn far to near. No 3D
 * library and no new native module, so it can ship as an app update.
 */
const Numbers = z.array(z.number());
const Floor = z.looseObject({ x: z.number(), z: z.number() });
const Part = z.looseObject({
  id: z.string(),
  kind: z.string(),
  one_sided: z.boolean(),
  hole: z.looseObject({ out: Floor }).optional(),
  boards: z
    .looseObject({
      at: Floor,
      turn_deg: z.number(),
      width_mm: z.number(),
      depth_mm: z.number(),
      boxes: z.array(z.looseObject({ at: Numbers.length(3), size: Numbers.length(3) })),
    })
    .optional(),
  patches: z.array(z.looseObject({ fill: z.string(), positions: Numbers, normals: Numbers })),
});
const Drawing = z.looseObject({
  size: z.looseObject({ w: z.number(), d: z.number(), h: z.number() }),
  made: z.looseObject({ hex: z.string() }),
  run: Floor.nullable(),
  parts: z.array(Part),
});

type P3 = readonly [number, number, number];
interface Tri {
  fill: string;
  n: P3;
  ps: [P3, P3, P3];
}
/** Triangles of one solid that lie in one plane: drawn as one outline. */
interface Face {
  fill: string;
  n: P3;
  tris: P3[];
}
/** One closed shape: a board, a cushion, a door leaf. Or a wall or the floor, which is one side. */
interface Solid {
  id: string;
  layer: number;
  /** The way out through a door's or window's wall. */
  out: P3 | null;
  min: P3;
  max: P3;
  faces: Face[];
}
export interface RoomShapes {
  solids: Solid[];
  /** Far to near, for each quarter the view can come from: it changes only when a corner is passed. */
  orders: Map<string, Solid[]>;
  centre: P3;
  /** Half the room's longest diagonal: the room stays inside it from every side. */
  reach: number;
  /** Where to look from first: across the room, at the front of the wardrobe. */
  yaw_deg: number;
}
export interface FlatFace {
  id: string;
  d: string;
  fill: string;
}

const dot = (a: P3, b: P3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** The floor lies under everything and the walls stand behind everything. */
const LAYER: Record<string, number> = { floor: 0, wall: 1, door: 2, window: 2 };

function group(tris: readonly Tri[]): Face[] {
  const found = new Map<string, Face>();
  for (const t of tris) {
    const key = `${t.fill}|${t.n.map((v) => Math.round(v * 50)).join()}|${Math.round(dot(t.n, t.ps[0]))}`;
    const f = found.get(key);
    if (f) f.tris.push(...t.ps);
    else found.set(key, { fill: t.fill, n: t.n, tris: [...t.ps] });
  }
  return [...found.values()];
}

/** The shapes come one after the other: a shape ends where each of its edges has met its twin. */
function closed(tris: readonly Tri[]): Tri[][] {
  const all: Tri[][] = [];
  let now: Tri[] = [];
  let open = new Set<string>();
  for (const t of tris) {
    now.push(t);
    const at = t.ps.map((p) => p.map((v) => Math.round(v * 10)).join());
    for (let i = 0; i < 3; i++) {
      const [a, b] = [at[i]!, at[(i + 1) % 3]!];
      if (!open.delete(`${b}>${a}`)) open.add(`${a}>${b}`);
    }
    if (open.size) continue;
    all.push(now);
    now = [];
    open = new Set();
  }
  return now.length ? [...all, now] : all;
}

/** The six sides of a board, as triangles, turned and placed in the room. */
function boardTris(b: NonNullable<z.infer<typeof Part>['boards']>, fill: string) {
  const a = (b.turn_deg * Math.PI) / 180;
  const turn = (x: number, y: number): [number, number] => [
    x * Math.cos(a) - y * Math.sin(a),
    x * Math.sin(a) + y * Math.cos(a),
  ];
  // prettier-ignore
  const sides: [P3, P3, P3][] = [
    [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
    [[0, 1, 0], [0, 0, 1], [1, 0, 0]],
    [[0, 0, 1], [1, 0, 0], [0, 1, 0]],
  ];
  return b.boxes.flatMap((box) =>
    sides.flatMap(([n, u, v]) =>
      [0, 1].flatMap((end) => {
        const at = (p: number, q: number): P3 => {
          const c = [0, 1, 2].map(
            (k) => box.at[k]! + box.size[k]! * (n[k]! * end + u[k]! * p + v[k]! * q),
          );
          const [x, y] = turn(c[0]! - b.width_mm / 2, c[1]! - b.depth_mm / 2);
          return [x + b.at.x * 1_000, y + b.at.z * 1_000, c[2]!];
        };
        const s = end ? 1 : -1;
        const [nx, ny] = turn(n[0] * s, n[1] * s);
        const normal: P3 = [nx, ny, n[2] * s];
        // Turned the same way round seen from outside, as every other shape is.
        const [p, q, r, t] = end
          ? [at(0, 0), at(1, 0), at(1, 1), at(0, 1)]
          : [at(0, 0), at(0, 1), at(1, 1), at(1, 0)];
        return [
          { fill, n: normal, ps: [p, q, r] as Tri['ps'] },
          { fill, n: normal, ps: [p, r, t] as Tri['ps'] },
        ];
      }),
    ),
  );
}

/** The server's shapes, ready to be seen from any side, or null when this app cannot read them. */
export function roomShapes(drawing: RoomDrawingDone['drawing']): RoomShapes | null {
  const read = Drawing.safeParse(drawing);
  if (!read.success) return null;
  const { size, made, run, parts } = read.data;
  const solids = parts.flatMap((part): Solid[] => {
    const tris: Tri[] = part.boards
      ? boardTris(part.boards, made.hex)
      : part.patches.flatMap(({ fill, positions: p, normals: n }) =>
          Array.from({ length: Math.floor(p.length / 9) }, (_, i) => {
            const at = (k: number): P3 => [p[k]!, p[k + 1]!, p[k + 2]!];
            const k = i * 3;
            return {
              fill,
              n: [n[k] ?? 0, n[k + 1] ?? 0, n[k + 2] ?? 0] as P3,
              ps: [at(i * 9), at(i * 9 + 3), at(i * 9 + 6)] as Tri['ps'],
            };
          }),
        );
    if (part.kind === 'ceiling') return [];
    const out = part.hole?.out;
    return (part.one_sided ? [tris] : closed(tris))
      .filter((shape) => shape.length)
      .map((shape) => {
        const ps = shape.flatMap((t) => t.ps);
        const end = (of: (...v: number[]) => number) =>
          [0, 1, 2].map((k) => of(...ps.map((p) => p[k]!))) as unknown as P3;
        return {
          id: part.id,
          layer: LAYER[part.kind] ?? 3,
          out: out ? [out.x, out.z, 0] : null,
          min: end(Math.min),
          max: end(Math.max),
          faces: group(shape),
        };
      });
  });
  if (!solids.length) return null;
  const [w, d, h] = [size.w * 1_000, size.d * 1_000, size.h * 1_000];
  // A little to one side, so that two walls show.
  const across = run ? Math.atan2(size.w / 2 - run.x, size.d / 2 - run.z) : 0;
  return {
    solids,
    orders: new Map(),
    centre: [w / 2, d / 2, h / 2],
    reach: Math.hypot(w, d, h) / 2,
    yaw_deg: Math.round((across * 180) / Math.PI) + 30,
  };
}

/** Whether `a` can be hidden by `b` and not the other way round, looking from `eye`. */
function behind(a: Solid, b: Solid, eye: P3): boolean {
  const past = (p: Solid, q: Solid) =>
    ([0, 1, 2] as const).some((k) =>
      eye[k] > 0 ? p.max[k] <= q.min[k] + 1 : eye[k] < 0 && p.min[k] >= q.max[k] - 1,
    );
  return past(a, b) && !past(b, a);
}
function farToNear(s: RoomShapes, eye: P3): Solid[] {
  const quarter = eye.map(Math.sign).join();
  const known = s.orders.get(quarter);
  if (known) return known;
  const order: Solid[] = [];
  const seen = new Set<Solid>();
  const place = (x: Solid) => {
    if (seen.has(x)) return;
    seen.add(x);
    for (const o of s.solids) if (o.layer === x.layer && behind(o, x, eye)) place(o);
    order.push(x);
  };
  s.solids.forEach(place);
  order.sort((a, b) => a.layer - b.layer);
  s.orders.set(quarter, order);
  return order;
}

function shade(hex: string, by: number): string {
  const v = parseInt(hex.slice(1, 7), 16);
  const part = (s: number) =>
    Math.round(((v >> s) & 255) * by)
      .toString(16)
      .padStart(2, '0');
  return Number.isNaN(v) ? hex : `#${part(16)}${part(8)}${part(0)}`;
}

/**
 * The room from one side, far to near. Walls between the person and the room are left out, with
 * their door or window, so the inside always shows.
 */
export function roomFaces(s: RoomShapes, view: { yaw_deg: number; pitch_deg: number }): FlatFace[] {
  const [yaw, pitch] = [(view.yaw_deg * Math.PI) / 180, (view.pitch_deg * Math.PI) / 180];
  const [cy, sy, cp, sp] = [Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), Math.sin(pitch)];
  /** Towards the person looking. */
  const eye: P3 = [sy * cp, cy * cp, sp];
  const light: P3 = [0.35 * cy + 0.45 * sy, -0.35 * sy + 0.45 * cy, 0.82];
  const flat = (p: P3) => {
    const [x, y, z] = [p[0] - s.centre[0], p[1] - s.centre[1], p[2] - s.centre[2]];
    const across = x * cy - y * sy;
    const down = (x * sy + y * cy) * sp - z * cp;
    return `${Math.round(across)} ${Math.round(down)}`;
  };
  return farToNear(s, eye)
    .filter((p) => !p.out || dot(p.out, eye) < 0)
    .flatMap((p) =>
      p.faces
        .filter((f) => dot(f.n, eye) > 0.001)
        .map((f) => {
          let d = '';
          for (let i = 0; i < f.tris.length; i += 3)
            d += `M${flat(f.tris[i]!)}L${flat(f.tris[i + 1]!)}L${flat(f.tris[i + 2]!)}Z`;
          return { id: p.id, d, fill: shade(f.fill, 0.74 + 0.26 * Math.max(0, dot(f.n, light))) };
        }),
    );
}

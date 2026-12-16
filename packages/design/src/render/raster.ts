import type { RoomCamera } from './camera';
import type { RoomModel, RoomPart } from './room-model';
import type { V3 } from './solid';

/**
 * A small software renderer: the same room, camera and size always give the same pixels, on any
 * machine, with no graphics card. One pass gives the picture, the depth and which part of the room
 * each pixel shows. The picture is what the image model is given; depth and parts are for Tatva's
 * own checks.
 */
export interface RoomRender {
  width: number;
  height: number;
  /** Three bytes a pixel. */
  rgb: Uint8Array;
  /** Distance along the view in millimetres; Infinity where nothing is. */
  depth: Float32Array;
  /** Index into `parts` plus one; 0 where nothing is. */
  part: Uint16Array;
  parts: readonly RoomPart[];
  camera: RoomCamera;
}

export interface View {
  right: V3;
  up: V3;
  forward: V3;
  eye: V3;
  /** Pixels a unit of tangent. */
  f: number;
  cx: number;
  cy: number;
  /** Looking straight down with no perspective: millimetres a pixel. */
  ortho: number | null;
}

const NEAR = 60;
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a: V3): V3 => {
  const l = Math.sqrt(dot(a, a)) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const cross = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

export function viewOf(camera: RoomCamera, width: number, height: number): View {
  const forward = unit([
    camera.target[0] - camera.eye[0],
    camera.target[1] - camera.eye[1],
    camera.target[2] - camera.eye[2],
  ]);
  // x east, y south, z up is a left-handed set, so right is up x forward.
  const side = cross([0, 0, 1], forward);
  const right = unit(dot(side, side) < 1e-9 ? [1, 0, 0] : side);
  const up = unit(cross(forward, right));
  return {
    right,
    up,
    forward,
    eye: camera.eye,
    f: height / 2 / Math.tan((camera.fov_deg * Math.PI) / 360),
    cx: width / 2,
    cy: height / 2,
    ortho: null,
  };
}

/** The plan from above, north (top of the plan) at the top, with a margin. */
export function planView(model: RoomModel, width: number, height: number): View {
  const mm = Math.max((model.width_mm + 400) / width, (model.depth_mm + 400) / height);
  return {
    right: [1, 0, 0],
    up: [0, -1, 0],
    forward: [0, 0, -1],
    eye: [model.width_mm / 2, model.depth_mm / 2, model.height_mm + 1000],
    f: 1,
    cx: width / 2,
    cy: height / 2,
    ortho: mm,
  };
}

/** Pixel x, y and distance along the view. */
export function projectPoint(v: View, p: V3): [number, number, number] {
  const d: V3 = [p[0] - v.eye[0], p[1] - v.eye[1], p[2] - v.eye[2]];
  const z = dot(d, v.forward);
  const k = v.ortho === null ? v.f / Math.max(z, 1e-6) : 1 / v.ortho;
  return [v.cx + dot(d, v.right) * k, v.cy - dot(d, v.up) * k, z];
}

const toLinear = new Float32Array(256).map((_, i) => {
  const c = i / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
});
const toByte = (l: number) => {
  const c = l <= 0.0031308 ? l * 12.92 : 1.055 * Math.max(0, l) ** (1 / 2.4) - 0.055;
  return Math.max(0, Math.min(255, Math.round(c * 255)));
};

/** Flat light for a face: soft from above, a little from one side, so each plane reads apart. */
function light(n: V3, finish: string): number {
  if (finish === 'sky') return 1.25;
  return 0.88 + 0.1 * Math.max(0, n[2]) + 0.11 * (n[0] * 0.55 + n[1] * 0.83);
}

interface Options {
  width: number;
  height: number;
  /** Parts left out, for example the ceiling from above. */
  hide?: (p: RoomPart) => boolean;
  /** Draw at twice the size and average, for smooth edges. Default true. */
  smooth?: boolean;
}

function paint(model: RoomModel, v: View, W: number, H: number, hide?: Options['hide']) {
  const depth = new Float32Array(W * H).fill(Infinity);
  const part = new Uint16Array(W * H);
  const lin = new Float32Array(W * H * 3);
  model.parts.forEach((p, index) => {
    if (hide?.(p)) return;
    for (const patch of p.patches) {
      const hex = parseInt(patch.fill.slice(1), 16);
      const base = [toLinear[hex >> 16]!, toLinear[(hex >> 8) & 255]!, toLinear[hex & 255]!];
      const { positions: P, normals: N } = patch;
      for (let t = 0; t < P.length / 9; t++) {
        const n: V3 = [N[t * 3]!, N[t * 3 + 1]!, N[t * 3 + 2]!];
        // The plan from above: the underside of a door head must not cover the door below it.
        if (v.ortho !== null && v.forward[2] < 0 && n[2] < -0.5) continue;
        const tri: V3[] = [0, 3, 6].map((k) => [
          P[t * 9 + k]!,
          P[t * 9 + k + 1]!,
          P[t * 9 + k + 2]!,
        ]);
        if (p.oneSided) {
          const toEye: V3 =
            v.ortho === null
              ? [v.eye[0] - tri[0]![0], v.eye[1] - tri[0]![1], v.eye[2] - tri[0]![2]]
              : [-v.forward[0], -v.forward[1], -v.forward[2]];
          if (dot(n, toEye) <= 0) continue;
        }
        // To view space, then cut at the near plane.
        const cam = tri.map((q): V3 => {
          const d: V3 = [q[0] - v.eye[0], q[1] - v.eye[1], q[2] - v.eye[2]];
          return [dot(d, v.right), dot(d, v.up), dot(d, v.forward)];
        });
        let poly = cam;
        if (cam.some((q) => q[2] < NEAR)) {
          poly = [];
          for (let i = 0; i < 3; i++) {
            const a = cam[i]!;
            const b = cam[(i + 1) % 3]!;
            if (a[2] >= NEAR) poly.push(a);
            if (a[2] >= NEAR !== b[2] >= NEAR) {
              const k = (NEAR - a[2]) / (b[2] - a[2]);
              poly.push([a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, NEAR]);
            }
          }
          if (poly.length < 3) continue;
        }
        const lit = light(n, patch.finish);
        const col = [base[0]! * lit, base[1]! * lit, base[2]! * lit];
        // Screen x, y and inverse depth (linear across the screen); plain depth when orthographic.
        const s = poly.map((q) => {
          const k = v.ortho === null ? v.f / q[2] : 1 / v.ortho;
          return [v.cx + q[0] * k, v.cy - q[1] * k, v.ortho === null ? 1 / q[2] : q[2]] as const;
        });
        for (let i = 1; i + 1 < s.length; i++) {
          const [a, b, c] = [s[0]!, s[i]!, s[i + 1]!];
          const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
          if (Math.abs(area) < 1e-6) continue;
          const x0 = Math.max(0, Math.ceil(Math.min(a[0], b[0], c[0]) - 0.5));
          const x1 = Math.min(W - 1, Math.floor(Math.max(a[0], b[0], c[0]) - 0.5));
          const y0 = Math.max(0, Math.ceil(Math.min(a[1], b[1], c[1]) - 0.5));
          const y1 = Math.min(H - 1, Math.floor(Math.max(a[1], b[1], c[1]) - 0.5));
          for (let y = y0; y <= y1; y++) {
            const py = y + 0.5;
            for (let x = x0; x <= x1; x++) {
              const px = x + 0.5;
              const wb = ((px - a[0]) * (c[1] - a[1]) - (py - a[1]) * (c[0] - a[0])) / area;
              const wc = ((b[0] - a[0]) * (py - a[1]) - (b[1] - a[1]) * (px - a[0])) / area;
              const wa = 1 - wb - wc;
              if (wa < -1e-7 || wb < -1e-7 || wc < -1e-7) continue;
              const iz = wa * a[2] + wb * b[2] + wc * c[2];
              const z = v.ortho === null ? 1 / iz : iz;
              const at = y * W + x;
              if (z >= depth[at]! - 0.01) continue;
              depth[at] = z;
              part[at] = index + 1;
              lin[at * 3] = col[0]!;
              lin[at * 3 + 1] = col[1]!;
              lin[at * 3 + 2] = col[2]!;
            }
          }
        }
      }
    }
  });
  return { depth, part, lin };
}

/**
 * Soft darkening where surfaces meet, from depth alone: it seats each piece on the floor, which is
 * the strongest cue for where it stands. The directions turn from pixel to pixel in a fixed
 * four-by-four pattern and are then averaged over the same four by four, so there is no banding.
 */
function contact(depth: Float32Array, W: number, H: number, v: View): Float32Array {
  const shut = new Float32Array(W * H);
  const DIRS = 4;
  const REACH = 240;
  const flat = v.ortho !== null;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const at = y * W + x;
      const z = depth[at]!;
      if (!Number.isFinite(z)) continue;
      const r = flat ? REACH / v.ortho! : Math.min((REACH * v.f) / z, W / 10);
      if (r < 1.5) continue;
      const turn = ((x % 4) * 4 + (y % 4)) / 16;
      let sum = 0;
      for (let i = 0; i < DIRS; i++) {
        const a = ((i + turn) * Math.PI) / DIRS;
        for (const k of [0.2, 0.5, 0.95]) {
          const dx = Math.round(Math.cos(a) * r * k);
          const dy = Math.round(Math.sin(a) * r * k);
          const [xa, ya, xb, yb] = [x + dx, y + dy, x - dx, y - dy];
          if (xa < 0 || ya < 0 || xb < 0 || yb < 0 || xa >= W || ya >= H || xb >= W || yb >= H)
            continue;
          const za = depth[ya * W + xa]!;
          const zb = depth[yb * W + xb]!;
          // Opposite pairs: one over depth is straight across a flat face, so a face stays light
          // however steeply it is seen.
          const nearer = z - (flat ? (za + zb) / 2 : 2 / (1 / za + 1 / zb));
          if (nearer > 6) sum += Math.min(1, nearer / 90) * Math.max(0, 1 - nearer / 420);
        }
      }
      shut[at] = sum / (DIRS * 3);
    }
  const out = new Float32Array(W * H).fill(1);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const z = depth[y * W + x]!;
      if (!Number.isFinite(z)) continue;
      let [sum, n] = [0, 0];
      for (let j = -2; j < 2; j++)
        for (let i = -2; i < 2; i++) {
          const [u, w] = [x + i, y + j];
          if (u < 0 || w < 0 || u >= W || w >= H) continue;
          if (Math.abs(depth[w * W + u]! - z) > 60 + z * 0.03) continue;
          sum += shut[w * W + u]!;
          n += 1;
        }
      out[y * W + x] = 1 - 0.5 * Math.min(1, (n ? sum / n : 0) * 1.5);
    }
  return out;
}

function finishImage(model: RoomModel, v: View, camera: RoomCamera, o: Options): RoomRender {
  const s = o.smooth === false ? 1 : 2;
  const [W, H] = [o.width * s, o.height * s];
  const big: View = {
    ...v,
    f: v.f * s,
    cx: v.cx * s,
    cy: v.cy * s,
    ortho: v.ortho === null ? null : v.ortho / s,
  };
  const { depth, part, lin } = paint(model, big, W, H, o.hide);
  const small = {
    depth: new Float32Array(o.width * o.height),
    part: new Uint16Array(o.width * o.height),
  };
  for (let y = 0; y < o.height; y++)
    for (let x = 0; x < o.width; x++) {
      const from = y * s * W + x * s;
      small.depth[y * o.width + x] = depth[from]!;
      small.part[y * o.width + x] = part[from]!;
    }
  const shade = contact(small.depth, o.width, o.height, v);
  const rgb = new Uint8Array(o.width * o.height * 3);
  for (let y = 0; y < o.height; y++)
    for (let x = 0; x < o.width; x++) {
      const at = y * o.width + x;
      let edge = 0;
      const own = small.part[at]!;
      const z = small.depth[at]!;
      for (const [dx, dy] of [
        [1, 0],
        [0, 1],
      ] as const) {
        if (x + dx >= o.width || y + dy >= o.height) continue;
        const to = (y + dy) * o.width + x + dx;
        if (small.part[to] !== own) edge = 1;
        else if (Math.abs(small.depth[to]! - z) > 35 + z * 0.02) edge = Math.max(edge, 0.6);
      }
      for (let c = 0; c < 3; c++) {
        let sum = 0;
        for (let j = 0; j < s; j++)
          for (let i = 0; i < s; i++) {
            const f = ((y * s + j) * W + x * s + i) * 3;
            sum += part[f / 3] ? lin[f + c]! : 0.83;
          }
        rgb[at * 3 + c] = toByte((sum / (s * s)) * shade[at]! * (1 - 0.3 * edge));
      }
    }
  return { width: o.width, height: o.height, rgb, ...small, parts: model.parts, camera };
}

/** A door or window in a wall that is open towards this eye, so it would hang in the air. */
function facesAway(p: RoomPart, m: RoomModel, eye: V3): boolean {
  return (
    (p.wall === 'south' && eye[1] > m.depth_mm) ||
    (p.wall === 'north' && eye[1] < 0) ||
    (p.wall === 'east' && eye[0] > m.width_mm) ||
    (p.wall === 'west' && eye[0] < 0)
  );
}

/** The room from a camera. From above, the ceiling and beams are lifted off. */
export function renderRoom(model: RoomModel, camera: RoomCamera, o: Options): RoomRender {
  const above = camera.eye[2] > model.height_mm;
  return finishImage(model, viewOf(camera, o.width, o.height), camera, {
    ...o,
    hide: (p) =>
      (above && (p.kind === 'ceiling' || p.kind === 'beam' || facesAway(p, model, camera.eye))) ||
      o.hide?.(p) === true,
  });
}

/** The measured plan from above, pieces as they stand. */
export function renderPlan(model: RoomModel, o: Options): RoomRender {
  const camera: RoomCamera = {
    id: 'above',
    label: 'Plan',
    eye: [model.width_mm / 2, model.depth_mm / 2, model.height_mm + 1000],
    target: [model.width_mm / 2, model.depth_mm / 2, 0],
    fov_deg: 1,
  };
  return finishImage(model, planView(model, o.width, o.height), camera, {
    ...o,
    hide: (p) => p.kind === 'ceiling' || p.kind === 'beam' || o.hide?.(p) === true,
  });
}

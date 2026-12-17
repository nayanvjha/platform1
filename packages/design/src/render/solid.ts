/**
 * Triangles in room millimetres: x east, y south, z up (the plan's own axes plus height). The one
 * solid builder behind the shaped 3D view, the reference picture and the piece map. Pure and
 * deterministic.
 */
export type V3 = readonly [number, number, number];

/** What a surface is, for shading and for saying what a pixel shows. */
export type SurfaceFinish = 'matte' | 'fabric' | 'wood' | 'stone' | 'metal' | 'glass' | 'sky';

export interface SolidPatch {
  fill: string;
  finish: SurfaceFinish;
  /** Nine numbers a triangle. */
  positions: number[];
  /** Three numbers a triangle (flat faces), pointing out of the solid. */
  normals: number[];
}

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

export interface Paint {
  fill: string;
  finish: SurfaceFinish;
}

/** Collects triangles into one patch a paint; `place` moves local points into the room. */
export class SolidBuilder {
  readonly patches: SolidPatch[] = [];
  constructor(private readonly place: (p: V3) => V3 = (p) => p) {}

  private patch(paint: Paint): SolidPatch {
    let p = this.patches.find((x) => x.fill === paint.fill && x.finish === paint.finish);
    if (!p) {
      p = { ...paint, positions: [], normals: [] };
      this.patches.push(p);
    }
    return p;
  }

  /** A triangle whose outside is on the side of `out` (a local direction). */
  tri(a: V3, b: V3, c: V3, out: V3, paint: Paint) {
    const n = cross(sub(b, a), sub(c, a));
    if (dot(n, n) < 1e-6) return;
    const [q, r] = dot(n, out) >= 0 ? [b, c] : [c, b];
    const [pa, pq, pr] = [this.place(a), this.place(q), this.place(r)];
    // `place` may mirror (a wall frame), so the outside is asked of the placed direction.
    const outside = sub(this.place([a[0] + out[0], a[1] + out[1], a[2] + out[2]]), pa);
    const raw = cross(sub(pq, pa), sub(pr, pa));
    const m: V3 = dot(raw, outside) >= 0 ? raw : [-raw[0], -raw[1], -raw[2]];
    const len = Math.sqrt(dot(m, m)) || 1;
    const p = this.patch(paint);
    p.positions.push(...pa, ...pq, ...pr);
    p.normals.push(m[0] / len, m[1] / len, m[2] / len);
  }

  quad(a: V3, b: V3, c: V3, d: V3, out: V3, paint: Paint) {
    this.tri(a, b, c, out, paint);
    this.tri(a, c, d, out, paint);
  }

  box(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, paint: Paint) {
    if (x1 - x0 < 0.5 || y1 - y0 < 0.5 || z1 - z0 < 0.5) return;
    this.prism(
      [
        [x0, y0],
        [x1, y0],
        [x1, y1],
        [x0, y1],
      ],
      z0,
      z1,
      paint,
    );
  }

  /**
   * A convex outline from z0 to z1. `topInset` pulls the top edge in over `topDrop` millimetres, the
   * soft edge of a cushion or a mattress; the solid never leaves its outline.
   */
  prism(
    outline: readonly (readonly [number, number])[],
    z0: number,
    z1: number,
    paint: Paint,
    soft: { topInset: number; topDrop: number } | null = null,
  ) {
    const n = outline.length;
    const cx = outline.reduce((s, p) => s + p[0], 0) / n;
    const cy = outline.reduce((s, p) => s + p[1], 0) / n;
    const shoulder = soft ? Math.max(z0, z1 - soft.topDrop) : z1;
    const inset = (p: readonly [number, number]): readonly [number, number] => {
      if (!soft) return p;
      const dx = p[0] - cx;
      const dy = p[1] - cy;
      const fx = Math.abs(dx) < 1 ? 1 : Math.max(0, 1 - soft.topInset / Math.abs(dx));
      const fy = Math.abs(dy) < 1 ? 1 : Math.max(0, 1 - soft.topInset / Math.abs(dy));
      return [cx + dx * fx, cy + dy * fy];
    };
    const top = outline.map(inset);
    for (let i = 1; i + 1 < n; i++) {
      const t = (k: number): V3 => [top[k]![0], top[k]![1], z1];
      const b = (k: number): V3 => [outline[k]![0], outline[k]![1], z0];
      this.tri(t(0), t(i), t(i + 1), [0, 0, 1], paint);
      this.tri(b(0), b(i), b(i + 1), [0, 0, -1], paint);
    }
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const [a, b] = [outline[i]!, outline[j]!];
      const out: V3 = [(a[0] + b[0]) / 2 - cx, (a[1] + b[1]) / 2 - cy, 0];
      if (shoulder > z0)
        this.quad(
          [a[0], a[1], z0],
          [b[0], b[1], z0],
          [b[0], b[1], shoulder],
          [a[0], a[1], shoulder],
          out,
          paint,
        );
      if (soft && z1 > shoulder)
        this.quad(
          [a[0], a[1], shoulder],
          [b[0], b[1], shoulder],
          [top[j]![0], top[j]![1], z1],
          [top[i]![0], top[i]![1], z1],
          [out[0], out[1], Math.hypot(out[0], out[1]) / 2],
          paint,
        );
    }
  }
}

/** A rectangle with rounded corners, as points. */
export function roundedRect(
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  radius: number,
  steps = 4,
): [number, number][] {
  const r = Math.max(0, Math.min(radius, (x1 - x0) / 2, (y1 - y0) / 2));
  if (r < 1)
    return [
      [x0, y0],
      [x1, y0],
      [x1, y1],
      [x0, y1],
    ];
  const out: [number, number][] = [];
  const arc = (cx: number, cy: number, from: number) => {
    for (let i = 0; i <= steps; i++) {
      const a = from + (i / steps) * (Math.PI / 2);
      out.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
    }
  };
  arc(x1 - r, y1 - r, 0);
  arc(x0 + r, y1 - r, Math.PI / 2);
  arc(x0 + r, y0 + r, Math.PI);
  arc(x1 - r, y0 + r, Math.PI * 1.5);
  return out;
}

/** An ellipse inside a box, as points. */
export function ellipse(
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  sides = 32,
): [number, number][] {
  const [cx, cy, rx, ry] = [(x0 + x1) / 2, (y0 + y1) / 2, (x1 - x0) / 2, (y1 - y0) / 2];
  return Array.from({ length: sides }, (_, i) => {
    const a = (i / sides) * Math.PI * 2;
    return [cx + rx * Math.cos(a), cy + ry * Math.sin(a)];
  });
}

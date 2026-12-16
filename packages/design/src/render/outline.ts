import type { RoomRender } from './raster';

/**
 * Where each wall, door, window and piece shows in a drawn view, as the points of its outline with
 * the direction across it. Plain numbers, so the picture check in `@tatva/ai` needs no design code.
 */
export interface PartOutline {
  id: string;
  kind: 'structure' | 'door' | 'window' | 'piece';
  label: string;
  /** Share of the picture it covers. */
  share: number;
  /** x, y, then the direction across the edge (unit), four numbers a point. */
  points: number[];
}

/** Reading at a small size is enough for an outline and keeps it quick; use `smooth: false`. */
export function partOutlines(r: RoomRender): PartOutline[] {
  const { width: W, height: H, part, depth, parts } = r;
  const kindOf = (v: number): PartOutline['kind'] | null => {
    const p = v ? parts[v - 1] : undefined;
    if (!p) return null;
    return p.kind === 'door' || p.kind === 'window' || p.kind === 'piece' ? p.kind : 'structure';
  };
  const out = new Map<string, PartOutline>();
  const area = new Map<string, number>();
  const entry = (v: number): PartOutline => {
    const p = parts[v - 1]!;
    const kind = kindOf(v)!;
    const id = kind === 'structure' ? 'structure' : p.id;
    let o = out.get(id);
    if (!o) {
      o = { id, kind, label: kind === 'structure' ? 'Walls' : p.label, share: 0, points: [] };
      out.set(id, o);
    }
    return o;
  };
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const at = y * W + x;
      const v = part[at]!;
      if (!v) continue;
      const own = entry(v);
      area.set(own.id, (area.get(own.id) ?? 0) + 1);
    }
  for (let y = 1; y < H - 2; y++)
    for (let x = 1; x < W - 2; x++) {
      const at = y * W + x;
      const v = part[at]!;
      for (const [dx, dy] of [
        [1, 0],
        [0, 1],
      ] as const) {
        const to = at + dy * W + dx;
        const w = part[to]!;
        if (v === w || (!v && !w)) continue;
        // The edge belongs to the nearer of the two; where walls, floor and ceiling meet, to the room.
        const front = !w ? v : !v ? w : depth[at]! <= depth[to]! ? v : w;
        const [a, b] = [kindOf(v), kindOf(w)];
        const owner = a === 'structure' && b === 'structure' ? v : front;
        const mine = a === 'structure' && b === 'structure' ? v : owner;
        // Direction across the edge: from the middle of this part's pixels nearby to the middle of
        // the rest.
        let [sx, sy, n, ox, oy, m] = [0, 0, 0, 0, 0, 0];
        for (let j = -2; j <= 2; j++)
          for (let i = -2; i <= 2; i++) {
            const u = x + i;
            const q = y + j;
            if (u < 0 || q < 0 || u >= W || q >= H) continue;
            if (part[q * W + u] === mine) {
              sx += i;
              sy += j;
              n += 1;
            } else {
              ox += i;
              oy += j;
              m += 1;
            }
          }
        let nx: number = dx;
        let ny: number = dy;
        if (n && m) {
          const ax = ox / m - sx / n;
          const ay = oy / m - sy / n;
          const l = Math.hypot(ax, ay);
          if (l > 0.2) [nx, ny] = [ax / l, ay / l];
        }
        entry(owner).points.push(x + dx * 0.5, y + dy * 0.5, nx, ny);
      }
    }
  for (const o of out.values()) o.share = (area.get(o.id) ?? 0) / (W * H);
  return [...out.values()];
}

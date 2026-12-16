import type { LibraryMaterial, SceneObject } from '@tatva/contracts';
import { isRound, rotatePoint } from '../geometry';
import { libraryMaterial } from '../library';
import {
  ellipse,
  roundedRect,
  SolidBuilder,
  type Paint,
  type SolidPatch,
  type SurfaceFinish,
} from './solid';

/**
 * A recognisable shape for each piece, built inside its exact box: width along local x, depth along
 * local y with the front at +y, height up. The outer size is always the piece's own; only what is
 * inside the box (legs, cushions, drawer lines) is Tatva's drawing of that kind of piece, not a
 * product. Nothing here is used to measure, check or order anything.
 */

const DEFAULT_FILL = '#BDB5A6';
const DARK: Paint = { fill: '#3B3733', finish: 'matte' };
const METAL: Paint = { fill: '#8E8B85', finish: 'metal' };
const CERAMIC: Paint = { fill: '#F4F3EF', finish: 'stone' };
const LINEN: Paint = { fill: '#EDE7DB', finish: 'fabric' };
const COUNTER: Paint = { fill: '#D9D5CC', finish: 'stone' };

const FINISH: Partial<Record<LibraryMaterial['family'], SurfaceFinish>> = {
  wood: 'wood',
  veneer: 'wood',
  fabric: 'fabric',
  stone: 'stone',
  tile: 'stone',
  metal: 'metal',
};

export function paintOf(materialId: string | null, fallback = DEFAULT_FILL): Paint {
  const m = libraryMaterial(materialId);
  return m
    ? { fill: m.swatch_hex, finish: FINISH[m.family] ?? 'matte' }
    : { fill: fallback, finish: 'matte' };
}

/** The same colour, darker (below one) or lighter (above one). */
export function tint(p: Paint, by: number): Paint {
  const v = parseInt(p.fill.slice(1), 16);
  const ch = (s: number) => Math.max(0, Math.min(255, Math.round(((v >> s) & 255) * by)));
  const hex = ((ch(16) << 16) | (ch(8) << 8) | ch(0)).toString(16).padStart(6, '0');
  return { ...p, fill: `#${hex.toUpperCase()}` };
}

interface Box {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  h: number;
}
type Draw = (b: SolidBuilder, box: Box, paint: Paint, o: SceneObject) => void;

const legs = (b: SolidBuilder, s: Box, top: number, t: number, paint: Paint, inset = 0) => {
  for (const x of [s.x0 + inset, s.x1 - inset - t])
    for (const y of [s.y0 + inset, s.y1 - inset - t]) b.box(x, x + t, y, y + t, 0, top, paint);
};

/** Fronts in a grid on the +y face of a body, with shadow gaps and slim pulls. */
function fronts(
  b: SolidBuilder,
  s: Box,
  z0: number,
  z1: number,
  cols: number,
  rows: number,
  paint: Paint,
  pull: 'top' | 'side' | 'none',
) {
  const g = 5;
  const w = (s.x1 - s.x0) / cols;
  const h = (z1 - z0) / rows;
  for (let c = 0; c < cols; c++)
    for (let r = 0; r < rows; r++) {
      const [a, e] = [s.x0 + c * w + g, s.x0 + (c + 1) * w - g];
      const [l, u] = [z0 + r * h + g, z0 + (r + 1) * h - g];
      b.box(a, e, s.y1 - 18, s.y1 - 6, l, u, paint);
      if (pull === 'top')
        b.box((a + e) / 2 - 60, (a + e) / 2 + 60, s.y1 - 6, s.y1, u - 40, u - 28, METAL);
      if (pull === 'side') {
        const x = c % 2 === 0 ? e - 40 : a + 28;
        const m = (l + u) / 2;
        b.box(x, x + 12, s.y1 - 6, s.y1, m - 90, m + 90, METAL);
      }
    }
}

const sofa: Draw = (b, s, paint) => {
  const w = s.x1 - s.x0;
  const d = s.y1 - s.y0;
  const arm = Math.min(170, w * 0.11);
  const back = Math.min(220, d * 0.25);
  const seat = s.h * 0.54;
  const base = s.h * 0.34;
  legs(b, s, s.h * 0.1, 45, DARK, 50);
  b.box(s.x0 + 6, s.x1 - 6, s.y0 + 6, s.y1 - 20, s.h * 0.1, base, tint(paint, 0.94));
  for (const x of [s.x0, s.x1 - arm])
    b.prism(roundedRect(x, x + arm, s.y0, s.y1, 45), s.h * 0.1, s.h * 0.7, paint, {
      topInset: 25,
      topDrop: 35,
    });
  b.prism(
    roundedRect(s.x0 + arm, s.x1 - arm, s.y0, s.y0 + back * 0.6, 20),
    s.h * 0.1,
    s.h * 0.94,
    paint,
  );
  const inner = w - 2 * arm;
  const n = Math.max(1, Math.min(4, Math.round(inner / 640)));
  for (let i = 0; i < n; i++) {
    const x0 = s.x0 + arm + (inner * i) / n + 5;
    const x1 = s.x0 + arm + (inner * (i + 1)) / n - 5;
    b.prism(roundedRect(x0, x1, s.y0 + back * 0.6, s.y1, 45), base, seat, tint(paint, 1.03), {
      topInset: 22,
      topDrop: 35,
    });
    b.prism(roundedRect(x0, x1, s.y0 + back * 0.5, s.y0 + back * 1.35, 60), seat, s.h, paint, {
      topInset: 30,
      topDrop: 60,
    });
  }
};

const bed: Draw = (b, s, paint) => {
  const head = s.h > 560;
  const t = head ? 70 : 0;
  const top = head ? Math.min(s.h * 0.62, 560) : s.h;
  const base = top * 0.55;
  if (head) b.prism(roundedRect(s.x0, s.x1, s.y0, s.y0 + t, 12), 0, s.h, paint);
  legs(b, { ...s, y0: s.y0 + t }, base * 0.35, 60, DARK, 40);
  b.box(s.x0, s.x1, s.y0 + t, s.y1, base * 0.35, base, paint);
  b.prism(roundedRect(s.x0 + 35, s.x1 - 35, s.y0 + t, s.y1 - 35, 60), base, top - 60, LINEN);
  const w = s.x1 - s.x0;
  const len = s.y1 - s.y0 - t;
  b.prism(
    roundedRect(s.x0 + 25, s.x1 - 25, s.y0 + t + len * 0.3, s.y1 - 28, 60),
    base + 30,
    top - 30,
    tint(LINEN, 0.95),
    { topInset: 30, topDrop: 40 },
  );
  const n = w > 1300 ? 2 : 1;
  const pw = Math.min(680, (w - 160) / n);
  for (let i = 0; i < n; i++) {
    const cx = s.x0 + (w * (i + 0.5)) / n;
    b.prism(
      roundedRect(cx - pw / 2, cx + pw / 2, s.y0 + t + 40, s.y0 + t + 40 + 400, 90),
      top - 60,
      top,
      tint(LINEN, 1.05),
      { topInset: 70, topDrop: 45 },
    );
  }
};

const wardrobe: Draw = (b, s, paint, o) => {
  b.box(s.x0 + 15, s.x1 - 15, s.y0, s.y1 - 60, 0, 70, DARK);
  b.box(s.x0, s.x1, s.y0, s.y1 - 20, 70, s.h, tint(paint, 0.9));
  const w = s.x1 - s.x0;
  const sliding = o.front_access === 'sliding_doors';
  const doors = sliding ? Math.max(2, Math.round(w / 1000)) : Math.max(1, Math.round(w / 480));
  fronts(b, s, 75, s.h - 5, doors, 1, paint, 'side');
};

const drawers =
  (rows: number, legH: number): Draw =>
  (b, s, paint) => {
    const w = s.x1 - s.x0;
    if (legH > 0) legs(b, s, legH, 40, tint(paint, 0.7), 30);
    b.box(s.x0, s.x1, s.y0, s.y1 - 20, legH, s.h, tint(paint, 0.92));
    fronts(b, s, legH, s.h - 18, Math.max(1, Math.round(w / 620)), rows, paint, 'top');
    b.box(s.x0, s.x1, s.y0, s.y1, s.h - 18, s.h, paint);
  };

const tableTop = 32;
const table: Draw = (b, s, paint, o) => {
  if (isRound(o)) {
    b.prism(ellipse(s.x0, s.x1, s.y0, s.y1), s.h - tableTop, s.h, paint);
    const [cx, cy] = [(s.x0 + s.x1) / 2, (s.y0 + s.y1) / 2];
    const r = Math.min(s.x1 - s.x0, s.y1 - s.y0) * 0.31;
    for (let i = 0; i < 4; i++) {
      const a = Math.PI / 4 + (i * Math.PI) / 2;
      const [x, y] = [cx + r * Math.cos(a), cy + r * Math.sin(a)];
      b.prism(ellipse(x - 22, x + 22, y - 22, y + 22, 12), 0, s.h - tableTop, tint(paint, 0.82));
    }
    return;
  }
  b.box(s.x0, s.x1, s.y0, s.y1, s.h - tableTop, s.h, paint);
  b.box(
    s.x0 + 45,
    s.x1 - 45,
    s.y0 + 45,
    s.y1 - 45,
    s.h - tableTop - 70,
    s.h - tableTop,
    tint(paint, 0.85),
  );
  legs(b, s, s.h - tableTop, 48, tint(paint, 0.82), 20);
};

const chair: Draw = (b, s, paint) => {
  const seat = Math.min(460, s.h * 0.58);
  legs(b, s, seat - 45, 36, paint, 14);
  b.prism(roundedRect(s.x0, s.x1, s.y0, s.y1, 40), seat - 45, seat, tint(paint, 1.04), {
    topInset: 12,
    topDrop: 15,
  });
  b.box(s.x0 + 14, s.x0 + 48, s.y0, s.y0 + 34, seat, s.h, paint);
  b.box(s.x1 - 48, s.x1 - 14, s.y0, s.y0 + 34, seat, s.h, paint);
  b.prism(
    roundedRect(s.x0 + 14, s.x1 - 14, s.y0 + 4, s.y0 + 30, 10),
    seat + (s.h - seat) * 0.45,
    s.h,
    paint,
  );
};

const bench: Draw = (b, s, paint) => {
  b.prism(roundedRect(s.x0, s.x1, s.y0, s.y1, 60), s.h - 45, s.h, paint);
  for (const x of [s.x0 + 110, s.x1 - 150])
    b.box(x, x + 40, s.y0 + 35, s.y1 - 35, 0, s.h - 45, tint(paint, 0.85));
};

const rug: Draw = (b, s, paint) => {
  b.box(s.x0, s.x1, s.y0, s.y1, 0, s.h * 0.8, tint(paint, 0.9));
  b.box(s.x0 + 70, s.x1 - 70, s.y0 + 70, s.y1 - 70, s.h * 0.4, s.h, paint);
};

const shelves: Draw = (b, s, paint) => {
  const t = 22;
  const rows = Math.max(2, Math.round(s.h / 360));
  b.box(s.x0, s.x0 + t, s.y0, s.y1, 0, s.h, paint);
  b.box(s.x1 - t, s.x1, s.y0, s.y1, 0, s.h, paint);
  b.box(s.x0 + t, s.x1 - t, s.y0, s.y0 + 10, 0, s.h, tint(paint, 0.8));
  for (let i = 0; i <= rows; i++) {
    const z = Math.min(s.h - t, (i * (s.h - t)) / rows);
    b.box(s.x0 + t, s.x1 - t, s.y0 + 10, s.y1, z, z + t, paint);
  }
};

/** Base units with a counter; `walls` adds the splashback and wall units above. */
const kitchen =
  (fit: 'sink' | 'hob', walls: boolean): Draw =>
  (b, s, paint) => {
    const w = s.x1 - s.x0;
    // The sink rim and the hob stand on the counter, inside the piece's own height.
    const ch = walls ? 860 : s.h - (fit === 'sink' ? 5 : 22);
    const base: Box = { ...s, h: ch };
    b.box(s.x0 + 10, s.x1 - 10, s.y0, s.y1 - 70, 0, 100, DARK);
    b.box(s.x0, s.x1, s.y0, s.y1 - 40, 100, ch - 30, tint(paint, 0.9));
    fronts(
      b,
      { ...base, y1: s.y1 - 20 },
      100,
      ch - 34,
      Math.max(1, Math.round(w / 600)),
      1,
      paint,
      'top',
    );
    b.box(s.x0, s.x1, s.y0, s.y1, ch - 30, ch, COUNTER);
    const cx = (s.x0 + s.x1) / 2;
    const cy = (s.y0 + s.y1) / 2 + 20;
    if (fit === 'sink') {
      b.box(cx - 260, cx + 260, cy - 190, cy + 190, ch, ch + 3, METAL);
      b.box(cx - 235, cx + 235, cy - 165, cy + 165, ch + 3, ch + 5, tint(METAL, 0.6));
      const tap = Math.min(250, walls ? 250 : 0);
      if (tap) {
        b.box(cx - 12, cx + 12, cy - 235, cy - 211, ch, ch + tap, METAL);
        b.box(cx - 10, cx + 10, cy - 235, cy - 80, ch + tap - 20, ch + tap, METAL);
      }
    } else {
      b.box(cx - 290, cx + 290, cy - 230, cy + 230, ch, ch + 8, DARK);
      for (const dx of [-150, 150])
        b.prism(
          ellipse(cx + dx - 85, cx + dx + 85, cy - 85, cy + 85, 20),
          ch + 8,
          ch + 22,
          tint(METAL, 0.6),
        );
    }
    if (!walls) return;
    const lift = 1450;
    b.box(s.x0, s.x1, s.y0, s.y0 + 10, ch, lift, tint(CERAMIC, 0.97));
    const up: Box = { ...s, y1: s.y0 + 340 };
    b.box(s.x0, s.x1, s.y0, up.y1 - 20, lift, s.h, tint(paint, 0.92));
    fronts(b, up, lift, s.h, Math.max(1, Math.round(w / 600)), 1, paint, 'none');
  };

const fridge: Draw = (b, s) => {
  const p: Paint = { fill: '#C9CBCB', finish: 'metal' };
  b.box(s.x0, s.x1, s.y0, s.y1 - 25, 20, s.h, tint(p, 0.92));
  b.box(s.x0, s.x1, s.y1 - 22, s.y1 - 12, 25, s.h * 0.66 - 4, p);
  b.box(s.x0, s.x1, s.y1 - 22, s.y1 - 12, s.h * 0.66 + 4, s.h, p);
  b.box(s.x0 + 30, s.x0 + 48, s.y1 - 12, s.y1, s.h * 0.4, s.h * 0.62, METAL);
  b.box(s.x0 + 30, s.x0 + 48, s.y1 - 12, s.y1, s.h * 0.7, s.h * 0.84, METAL);
};

const wc: Draw = (b, s) => {
  const tank = 190;
  const seat = Math.min(410, s.h * 0.53);
  b.prism(roundedRect(s.x0, s.x1, s.y0, s.y0 + tank, 30), seat, s.h, CERAMIC);
  const x = (s.x1 - s.x0) * 0.16;
  b.prism(
    roundedRect(s.x0 + x, s.x1 - x, s.y0 + 60, s.y1 - 130, 80),
    0,
    seat - 120,
    tint(CERAMIC, 0.97),
  );
  b.prism(ellipse(s.x0 + 4, s.x1 - 4, s.y0 + tank - 60, s.y1 - 2), seat - 120, seat - 25, CERAMIC);
  b.prism(ellipse(s.x0, s.x1, s.y0 + tank - 50, s.y1), seat - 22, seat, tint(CERAMIC, 1.02));
};

const vanity: Draw = (b, s, paint) => {
  const top = s.h - 90;
  b.box(s.x0, s.x1, s.y0, s.y1 - 25, 280, top - 25, tint(paint, 0.92));
  fronts(b, { ...s, y1: s.y1 - 5 }, 280, top - 28, 1, 2, paint, 'top');
  b.box(s.x0, s.x1, s.y0, s.y1, top - 25, top, COUNTER);
  const [cx, cy] = [(s.x0 + s.x1) / 2, (s.y0 + s.y1) / 2 + 15];
  const r = Math.min(200, (s.x1 - s.x0) * 0.38);
  b.prism(ellipse(cx - r, cx + r, cy - r * 0.75, cy + r * 0.75), top, s.h, CERAMIC);
  // The tap behind the basin, its spout over the bowl, inside the piece's own height.
  const back = cy - r * 0.75 - 30;
  b.box(cx - 14, cx + 14, back - 14, back + 14, top, s.h, METAL);
  b.box(cx - 9, cx + 9, back, back + 100, s.h - 16, s.h, METAL);
};

const shower: Draw = (b, s) => {
  b.box(s.x0, s.x1, s.y0, s.y1, 0, 40, CERAMIC);
  // Glass is seen through, so only its frame is drawn: posts, rails and the edge of the door.
  const f = 24;
  for (const [x, y] of [
    [s.x0, s.y1 - f],
    [s.x1 - f, s.y1 - f],
    [s.x1 - f, s.y0],
    [(s.x0 + s.x1) / 2, s.y1 - f],
  ] as const)
    b.box(x, x + f, y, y + f, 40, s.h, METAL);
  for (const z of [40, s.h - f]) {
    b.box(s.x0, s.x1, s.y1 - f, s.y1, z, z + f, METAL);
    b.box(s.x1 - f, s.x1, s.y0, s.y1 - f, z, z + f, METAL);
  }
  const cx = (s.x0 + s.x1) / 2;
  b.box(cx - 10, cx + 10, s.y0, s.y0 + 20, 1000, s.h, METAL);
  b.box(cx - 10, cx + 10, s.y0, s.y0 + 320, s.h - 20, s.h, METAL);
  b.prism(ellipse(cx - 100, cx + 100, s.y0 + 220, s.y0 + 420, 20), s.h - 40, s.h - 20, METAL);
};

const plain: Draw = (b, s, paint, o) =>
  isRound(o)
    ? b.prism(ellipse(s.x0, s.x1, s.y0, s.y1), 0, s.h, paint)
    : b.box(s.x0, s.x1, s.y0, s.y1, 0, s.h, paint);

/** Kinds the room's own category list does not name, told by their library id. */
const BY_LIBRARY: readonly [string, Draw][] = [
  ['bookshelf', shelves],
  ['dining-table', table],
  ['kitchen-sink-run', kitchen('sink', true)],
  ['kitchen-hob-run', kitchen('hob', true)],
  ['kitchen-sink-base', kitchen('sink', false)],
  ['kitchen-hob-base', kitchen('hob', false)],
  ['fridge', fridge],
  ['wc', wc],
  ['vanity', vanity],
  ['shower', shower],
];

const BY_CATEGORY: Record<SceneObject['category'], Draw> = {
  bed,
  wardrobe,
  side_table: table,
  desk: table,
  chair,
  dresser: drawers(4, 60),
  bench,
  sofa,
  coffee_table: table,
  tv_unit: drawers(1, 110),
  rug,
  other: plain,
};

/** The piece as solids in room coordinates, inside its exact box. */
export function pieceSolids(o: SceneObject): SolidPatch[] {
  const b = new SolidBuilder(([x, y, z]) => {
    const p = rotatePoint({ x, y }, o.rotation_deg);
    return [p.x + o.x_mm, p.y + o.y_mm, z + o.elevation_mm];
  });
  const box: Box = {
    x0: -o.width_mm / 2,
    x1: o.width_mm / 2,
    y0: -o.depth_mm / 2,
    y1: o.depth_mm / 2,
    h: o.height_mm,
  };
  const draw =
    BY_LIBRARY.find(([id]) => o.catalog_id === id || o.catalog_id.startsWith(`${id}-`))?.[1] ??
    (o.category === 'side_table' && o.front_access === 'drawers'
      ? drawers(2, 80)
      : BY_CATEGORY[o.category]);
  draw(b, box, paintOf(o.material_id), o);
  return b.patches;
}

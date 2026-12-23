/**
 * What a room can say on a drawn plan without touching its walls. All sizes are in the drawing's own
 * unit (plan millimetres), with the type already converted to it, so one rule serves the viewer at
 * any zoom and the small pictures.
 */

/** IBM Plex Sans averages about 0.55 em a letter; the margin keeps words clear of wall thickness. */
const LETTER_EM = 0.55;
/** A size is mostly figures, spaces and "ft": 0.39 to 0.41 em a letter as the phone draws it. */
export const SIZE_LETTER_EM = 0.42;
const MARGIN_EM = 0.8;
export const LINE_EM = 1.25;
/** The size lines are set a little smaller than the name. */
export const SIZE_EM = 0.85;

export interface RoomLabel {
  /** The name on one line, or two when only that fits. */
  name: string[];
  /** None when the room has no place for its size. */
  size: readonly string[];
}

/** The name in two lines, broken where the longer line is shortest, or null for a single word. */
function inTwo(name: string): string[] | null {
  const words = name.split(' ');
  let best: string[] | null = null;
  for (let i = 1; i < words.length; i++) {
    const pair = [words.slice(0, i).join(' '), words.slice(i).join(' ')];
    const longest = (p: string[]) => Math.max(...p.map((l) => l.length));
    if (!best || longest(pair) < longest(best)) best = pair;
  }
  return best;
}

/** How much of the drawing the words themselves take, without the margin. */
export function labelExtent({ name, size }: RoomLabel, font: number): { w: number; h: number } {
  const wide = Math.max(
    ...name.map((l) => l.length * LETTER_EM),
    ...size.map((l) => l.length * SIZE_LETTER_EM * SIZE_EM),
  );
  return { w: wide * font, h: (name.length + size.length) * LINE_EM * font };
}

/**
 * The fullest label that fits a room of `w` by `h`: name and size, then the name alone, the name on
 * one line or two. `sizes` holds the ways to write the size, best first. Null when even the name does
 * not fit; the Rooms list always has every room.
 */
export function roomLabel(
  name: string,
  sizes: readonly (readonly string[])[],
  w: number,
  h: number,
  font: number,
): RoomLabel | null {
  const two = inTwo(name);
  const names = two ? [[name], two] : [[name]];
  const fits = (lines: string[], size: readonly string[]) => {
    const words = labelExtent({ name: lines, size }, font);
    return words.w + MARGIN_EM * font <= w && words.h + (MARGIN_EM / 2) * font <= h;
  };
  for (const size of [...sizes, []])
    for (const lines of names) if (fits(lines, size)) return { name: lines, size };
  return null;
}

/** "13 ft x 11 ft" as a drawing writes it: on one line, or broken after "by". */
export function sizeLines(size: string | null, estimated: boolean): string[][] {
  if (!size) return [];
  const [w, d] = size.split(' x ') as [string, string | undefined];
  // PS-02: words in place of a size ("Not scaled yet") are shown as they are.
  if (d === undefined) return [[size]];
  const end = estimated ? `${d} est.` : d;
  return [[`${w} by ${end}`], [`${w} by`, end]];
}

type Pt = { x: number; y: number };
export interface LabelBox {
  cx: number;
  cy: number;
  w: number;
  h: number;
}

function inside(p: Pt, poly: readonly Pt[]): boolean {
  let odd = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!;
    const b = poly[j]!;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x)
      odd = !odd;
  }
  return odd;
}

/**
 * Where a room's label goes: the largest rectangle inside it, so an L-shaped room is named in its
 * main part and not across the wall of the room in its corner. A room with a slanting wall, or with
 * very many corners, uses its outer box.
 */
export const labelBox = (polygon: readonly Pt[]): LabelBox => labelBoxes(polygon)[0]!;

/**
 * Every place for a label, the largest first. `keepClear` holds the outlines of the room's furniture:
 * the places are then open floor, and a smaller one beside the bed may hold a name the largest does
 * not. The caller falls back to the plain box when nothing fits.
 */
export function labelBoxes(
  polygon: readonly Pt[],
  keepClear: readonly (readonly Pt[])[] = [],
): LabelBox[] {
  const sorted = (vs: number[]) => [...new Set(vs)].sort((a, b) => a - b);
  const rx = polygon.map((p) => p.x);
  const ry = polygon.map((p) => p.y);
  const within = (v: number, vs: number[]) =>
    Math.min(Math.max(v, Math.min(...vs)), Math.max(...vs));
  // Each piece by its outer box, cut to the room.
  const taken = keepClear.map((o) => ({
    x0: within(Math.min(...o.map((p) => p.x)), rx),
    x1: within(Math.max(...o.map((p) => p.x)), rx),
    y0: within(Math.min(...o.map((p) => p.y)), ry),
    y1: within(Math.max(...o.map((p) => p.y)), ry),
  }));
  const xs = sorted([...rx, ...taken.flatMap((t) => [t.x0, t.x1])]);
  const ys = sorted([...ry, ...taken.flatMap((t) => [t.y0, t.y1])]);
  const box = (x0: number, x1: number, y0: number, y1: number): LabelBox => ({
    cx: (x0 + x1) / 2,
    cy: (y0 + y1) / 2,
    w: x1 - x0,
    h: y1 - y0,
  });
  const outer = box(xs[0]!, xs[xs.length - 1]!, ys[0]!, ys[ys.length - 1]!);
  const square = polygon.every((p, i) => {
    const q = polygon[(i + 1) % polygon.length]!;
    return p.x === q.x || p.y === q.y;
  });
  if (!square || xs.length * ys.length > 400) return [outer];
  const open = (i: number, j: number) => {
    const p = { x: (xs[i]! + xs[i + 1]!) / 2, y: (ys[j]! + ys[j + 1]!) / 2 };
    return (
      inside(p, polygon) && !taken.some((t) => p.x > t.x0 && p.x < t.x1 && p.y > t.y0 && p.y < t.y1)
    );
  };
  const found: LabelBox[] = [];
  for (let i = 0; i < xs.length - 1; i++)
    for (let j = 0; j < ys.length - 1; j++) {
      // Grow right from each corner; each step may only be as deep as the shallowest column so far.
      let deep = ys.length - 1;
      for (let r = i; r < xs.length - 1; r++) {
        let d = j;
        while (d < deep && open(r, d)) d++;
        deep = d;
        if (deep === j) break;
        found.push(box(xs[i]!, xs[r + 1]!, ys[j]!, ys[deep]!));
      }
    }
  return found.length ? found.sort((a, b) => b.w * b.h - a.w * a.h) : [outer];
}

/**
 * Where a figure `length` long goes along its line: the place nearest `middle` that no mark covers,
 * inside `from` to `to`. `marks` are the covered stretches. The middle when no place is clear.
 */
export function clearMiddle(
  middle: number,
  length: number,
  [from, to]: readonly [number, number],
  marks: readonly (readonly [number, number])[],
): number {
  const half = length / 2;
  const free = (at: number) => marks.every(([a, b]) => at + half <= a || at - half >= b);
  if (free(middle)) return middle;
  const beside = marks
    .flatMap(([a, b]) => [a - half, b + half])
    .filter((at) => at - half >= from && at + half <= to && free(at))
    .sort((a, b) => Math.abs(a - middle) - Math.abs(b - middle));
  return beside[0] ?? middle;
}

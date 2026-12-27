import {
  METRIC_METHOD_VERSIONS,
  type OpeningCheck,
  type OpeningElement,
  type RoomReadingV3,
} from '@tatva/contracts';
import type { Box, SyntheticRoom } from './synthetic';

/**
 * AI-11 (FR-3) `openings_v1`: are the windows and doors of the room photo still there, and in the
 * same place, in the picture made from it? It compares the elements stored for the two pictures and
 * calls no model. Nothing in the repository finds windows and doors in a new picture without a paid
 * call, so most new pictures have no stored elements yet and the answer is `not_checked`. It is never
 * `same` unless both pictures were read, both readings were sure and every opening has a place.
 * Report only: no threshold here refuses a picture.
 */
export const OPENINGS_METHOD = METRIC_METHOD_VERSIONS.openings;
/**
 * How far the middle of a window or door may be from where it was, as a share of the picture's
 * width and height, before it counts as moved. A placeholder until a baseline and D-AIB-10: the
 * boxes of a reading are approximate.
 */
export const OPENING_MOVE_MAX = 0.1;

/** What is stored about the openings of one picture; `sure: false` when the reading said so. */
export interface StoredOpenings {
  openings: readonly OpeningElement[];
  sure: boolean;
}

/** The windows and doors of a stored room reading. A balcony door or an archway counts as a door. */
export function openingsFromReading(v3: RoomReadingV3): StoredOpenings {
  const openings = [...v3.windows, ...v3.doors].map((o): OpeningElement => ({
    kind: o.kind === 'window' || o.kind === 'ventilator' ? 'window' : 'door',
    box: o.box,
  }));
  return { openings, sure: v3.field_confidence.openings.level !== 'low' };
}

/** The window and the door of a drawn evaluation room. */
export function openingsFromSynthetic(room: SyntheticRoom): StoredOpenings {
  const { width, height } = room.raster;
  const box = (b: Box) => [b.x0 / width, b.y0 / height, b.x1 / width, b.y1 / height];
  return {
    openings: [
      { kind: 'window', box: box(room.parts.window) },
      { kind: 'door', box: box(room.parts.door) },
    ],
    sure: true,
  };
}

/** Pairs each opening with the nearest free one within reach, nearest pairs first. */
function unmatched(a: readonly number[][], b: readonly number[][]): number {
  const middle = (r: readonly number[]) => [(r[0]! + r[2]!) / 2, (r[1]! + r[3]!) / 2] as const;
  const pairs = a
    .flatMap((x, i) =>
      b.map((y, j) => {
        const [ax, ay] = middle(x);
        const [bx, by] = middle(y);
        return { i, j, d: Math.max(Math.abs(ax - bx), Math.abs(ay - by)) };
      }),
    )
    .filter((p) => p.d <= OPENING_MOVE_MAX)
    .sort((p, q) => p.d - q.d);
  const usedA = new Set<number>();
  const usedB = new Set<number>();
  for (const p of pairs) {
    if (usedA.has(p.i) || usedB.has(p.j)) continue;
    usedA.add(p.i);
    usedB.add(p.j);
  }
  return Math.max(a.length - usedA.size, b.length - usedB.size);
}

export function compareOpenings(
  before: StoredOpenings | null,
  after: StoredOpenings | null,
): OpeningCheck {
  const count = (s: StoredOpenings | null, kind: OpeningElement['kind']) =>
    s ? s.openings.filter((o) => o.kind === kind).length : null;
  const base = {
    windows: { before: count(before, 'window'), after: count(after, 'window') },
    doors: { before: count(before, 'door'), after: count(after, 'door') },
    method_version: OPENINGS_METHOD,
  };
  const skip = (reason: OpeningCheck['reason']): OpeningCheck => ({
    ...base,
    result: 'not_checked',
    reason,
    moved: null,
  });
  if (!before) return skip('no_input_elements');
  if (!after) return skip('no_output_elements');
  if (!before.sure || !after.sure) return skip('reading_unsure');
  const boxes = (s: StoredOpenings, kind: OpeningElement['kind']) =>
    s.openings.filter((o) => o.kind === kind).map((o) => o.box);
  const placed = (xs: (number[] | null)[]): xs is number[][] => xs.every((x) => x !== null);
  let moved = 0;
  let unplaced = false;
  for (const kind of ['window', 'door'] as const) {
    const a = boxes(before, kind);
    const b = boxes(after, kind);
    if (placed(a) && placed(b)) moved += unmatched(a, b);
    else unplaced = true;
  }
  const counted =
    base.windows.before === base.windows.after && base.doors.before === base.doors.after;
  if (!counted || moved > 0)
    return { ...base, result: 'changed', reason: null, moved: unplaced ? null : moved };
  // The counts agree but some place is unknown: that is not enough to say nothing moved.
  return unplaced ? skip('no_positions') : { ...base, result: 'same', reason: null, moved: 0 };
}

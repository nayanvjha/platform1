import { breakpoint, size, space, typography } from '@/theme';

/**
 * Pure layout maths for the Canvas masonry (prompt 60 §60.5, resolution R8): two columns under
 * 768 wide, three from 768, never four; 16 outer gutter, 12 gap. No React here, so the list
 * component (FlatList today, FlashList in MB-2) can change without touching the placement.
 */
/** On the page gutter, so photos line up with the words above them. */
export const MASONRY_OUTER = size.gutter;
export const MASONRY_GAP = space[12];

/**
 * Atelier Refined (PT-03): the Ideas photo grid stands on the page gutter, in line with the words
 * above it, with a thin line of page between its columns. Other grids keep the values above.
 */
export const THIN_GUTTER = space[4];
export const THIN_OUTER = size.gutter;

/** Width over height, clamped to 3:4 (portrait) and 4:3 (landscape): prompt 60 §60.5. */
export const MIN_ASPECT = 3 / 4;
export const MAX_ASPECT = 4 / 3;

/** Two caption lines in Plex 13 plus the 4 gap under a tile: the height the layout reserves. */
export const CAPTION_RESERVE = space[4] + typography.caption.lineHeight * 2;

/** PT-03: the label row under a photo (one tag plus its 4 gap), for grids whose tiles carry one. */
export const LABEL_RESERVE = size.badge + space[4];

export function columnsFor(windowWidth: number): 2 | 3 {
  return windowWidth >= breakpoint.md ? 3 : 2;
}

/** Aspect (width over height) of a stored image, clamped; bad input gives a square. */
export function clampAspect(width: number, height: number): number {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return 1;
  return Math.min(MAX_ASPECT, Math.max(MIN_ASPECT, width / height));
}

export function columnWidth(windowWidth: number, columns: number, thin = false): number {
  const [outer, gap] = thin ? [THIN_OUTER, THIN_GUTTER] : [MASONRY_OUTER, MASONRY_GAP];
  const inner = windowWidth - outer * 2 - gap * (columns - 1);
  return Math.max(0, inner / columns);
}

export interface Placed<T> {
  item: T;
  /** Position in the input list: the server order, which is the reading order. */
  index: number;
  column: number;
}

/**
 * Shortest-column-first placement. Each next item goes to the column with the least height so
 * far (ties go to the left-most column), which keeps the bottom edge even and opens no gap. An
 * item is `width / aspect + extra` tall, `extra` being the fixed caption reserve.
 */
export function distribute<T extends { aspect: number }>(
  items: readonly T[],
  columns: number,
  colWidth: number,
  extra = 0,
): { placed: Placed<T>[]; heights: number[] } {
  const heights = Array.from({ length: columns }, () => 0);
  const placed: Placed<T>[] = [];
  items.forEach((item, index) => {
    let column = 0;
    for (let c = 1; c < columns; c += 1) if (heights[c]! < heights[column]!) column = c;
    heights[column]! += colWidth / clampAspect(item.aspect, 1) + extra + MASONRY_GAP;
    placed.push({ item, index, column });
  });
  return { placed, heights };
}

/** The same placement grouped as arrays per column, each in server order. */
export function toColumns<T>(placed: readonly Placed<T>[], columns: number): Placed<T>[][] {
  const out: Placed<T>[][] = Array.from({ length: columns }, () => []);
  for (const p of placed) out[p.column]!.push(p);
  return out;
}

/** The most and the fewest items in one row of the windowed list. */
export const BATCH_MAX = 24;
export const BATCH_MIN = 8;

/**
 * The rows of the windowed list. Every row starts level in all columns, so each one is placed from
 * zero and ends where its columns are nearly level again: within one gap, and a little more is let
 * pass the longer the row grows. (On 400 random feeds this leaves 14 px at the middle row and 44 at
 * the ninth of ten; one long run cut at every twentieth item left 113 and 214.) Where a row ends
 * depends only on the items before it, so a new page never moves the tiles already drawn.
 */
export function batchColumns<T extends { aspect: number }>(
  items: readonly T[],
  columns: number,
  colWidth: number,
  extra = 0,
): Placed<T>[][][] {
  const rows: Placed<T>[][][] = [];
  for (let from = 0; from < items.length;) {
    const run = distribute(items.slice(from, from + BATCH_MAX), columns, colWidth, extra).placed;
    const heights = Array.from({ length: columns }, () => 0);
    let end = run.length;
    for (let i = 0; i < run.length; i += 1) {
      heights[run[i]!.column]! +=
        colWidth / clampAspect(run[i]!.item.aspect, 1) + extra + MASONRY_GAP;
      const over = i + 1 - BATCH_MIN;
      const uneven = Math.max(...heights) - Math.min(...heights);
      if (over >= 0 && uneven <= MASONRY_GAP + over * space[4]) {
        end = i + 1;
        break;
      }
    }
    const start = from;
    rows.push(
      toColumns(
        run.slice(0, end).map((p) => ({ ...p, index: start + p.index })),
        columns,
      ),
    );
    from += end;
  }
  return rows;
}

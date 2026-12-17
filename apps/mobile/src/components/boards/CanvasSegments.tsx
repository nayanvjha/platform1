import { SegmentTabs } from '../SegmentTabs';
import { BOARDS } from './copy';

export type CanvasSegment = 'collections' | 'ideas' | 'products' | 'boards';

/**
 * The segment the Canvas tab opens on next, once (tatva-boards "B-01 / Guest signed in, returns":
 * a guest who signs in from Boards lands back on Boards, not on Ideas).
 */
let nextSegment: CanvasSegment | null = null;

export function openCanvasOn(segment: CanvasSegment): void {
  nextSegment = segment;
}

export function takeCanvasSegment(): CanvasSegment | null {
  const s = nextSegment;
  nextSegment = null;
  return s;
}

const LABEL: Record<CanvasSegment, string> = {
  // G-08: Collections, first while both collections switches are on.
  collections: 'Collections',
  ideas: BOARDS.segIdeas,
  products: BOARDS.segProducts,
  boards: BOARDS.segBoards,
};

/**
 * The Ideas tab's segmented control, Ideas | Products | Boards (EC-019, EC-S-07: Products joins
 * while `catalogue` is on), exposed as tabs (prompt 61.1 accessibility). `shown` lists the
 * segments that are on, in that order; the default is today's Ideas | Boards.
 */
export function CanvasSegments({
  value,
  onChange,
  shown = ['ideas', 'boards'],
}: {
  value: CanvasSegment;
  onChange: (v: CanvasSegment) => void;
  shown?: readonly CanvasSegment[];
}) {
  const items = shown.map((id) => ({ id, label: LABEL[id] }));
  return <SegmentTabs items={items} value={value} onChange={onChange} />;
}

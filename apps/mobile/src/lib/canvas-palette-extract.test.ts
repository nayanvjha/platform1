import { CANVAS_PROPS } from '@tatva/contracts';
import { PALETTE_WORDS } from '@/components/canvas/editing-copy';
import { swatchRowOps } from './canvas/palette-extract';

/** MB-05: a photo's colours become one row of swatches under it, in its frame, as one change. */
let n = 0;
const id = () => `s${n++}`;
const photo = { x: 100, y: 50, w: 400, h: 300, parent_id: 'page' };
const colours = [
  { hex: '#7d5d2e', weight: 0.5, family: 'Brown' },
  { hex: '#f0ead6', weight: 0.3, family: 'Cream' },
  { hex: '#1e1d1a', weight: 0.2, family: 'Black' },
];

describe('swatchRowOps', () => {
  it('lays the colours under the photo, left to right, inside its width and frame', () => {
    const ops = swatchRowOps(photo, colours, id, 10);
    expect(ops).toHaveLength(3);
    const els = ops.map((o) => (o.op === 'create' ? o.element : null)!);
    expect(els.every((e) => e.type === 'swatch' && e.parent_id === 'page' && e.y > 350)).toBe(true);
    expect(els.map((e) => e.props.hex)).toEqual(['#7d5d2e', '#f0ead6', '#1e1d1a']);
    expect(els[2]!.x + els[2]!.w).toBeLessThanOrEqual(500);
    expect(els.map((e) => e.z)).toEqual([11, 12, 13]);
    for (const e of els) expect(CANVAS_PROPS.swatch.safeParse(e.props).success).toBe(true);
  });

  it('nothing measured, nothing added; the words say the colours are measured', () => {
    expect(swatchRowOps(photo, [], id, 0)).toEqual([]);
    expect(PALETTE_WORDS.added(5)).toContain('Real paint can look different.');
  });
});

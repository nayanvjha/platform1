import { CANVAS_PROPS } from '@tatva/contracts';
import { PALETTE_WORDS } from '@/components/canvas/editing-copy';
import { swatchesToShare, swatchRowOps } from './canvas/palette-extract';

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
    const [row, ...els] = ops.map((o) => (o.op === 'create' ? o.element : null)!);
    // One row, one group: it moves and is shared as one thing.
    expect(row).toMatchObject({ type: 'group', parent_id: 'page', x: 100, z: 11 });
    expect(row!.y).toBeGreaterThan(350);
    expect(els).toHaveLength(3);
    expect(els.every((e) => e.type === 'swatch' && e.parent_id === row!.id)).toBe(true);
    expect(els.map((e) => e.props.hex)).toEqual(['#7d5d2e', '#f0ead6', '#1e1d1a']);
    expect(els[2]!.x + els[2]!.w).toBeLessThanOrEqual(400);
    expect(CANVAS_PROPS.group.safeParse(row!.props).success).toBe(true);
    for (const e of els) expect(CANVAS_PROPS.swatch.safeParse(e.props).success).toBe(true);
  });

  it('shares the row a chosen colour is in, else every colour', () => {
    const els = swatchRowOps(photo, colours, id, 0).map((o) =>
      o.op === 'create' ? o.element : null,
    );
    const lone = { id: 'lone', type: 'swatch', parent_id: null };
    const sc = new Map([...els, lone].map((e) => [e!.id, e])) as never;
    const row = els.slice(1).map((e) => e!.id);
    expect(swatchesToShare(sc, [row[0]!])).toEqual(row);
    expect(swatchesToShare(sc, ['lone'])).toEqual(['lone']);
    expect(swatchesToShare(sc, [])).toEqual([...row, 'lone']);
  });

  it('nothing measured, nothing added; the words say the colours are measured', () => {
    expect(swatchRowOps(photo, [], id, 0)).toEqual([]);
    expect(PALETTE_WORDS.added(5)).toContain('Real paint can look different.');
  });
});

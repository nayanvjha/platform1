import { describe, expect, it } from 'vitest';
import { partPlaces } from './part-place';

const W = 384;
const H = 256;
/** A dark box on a light ground. */
function picture(x0: number, y0: number, w: number, h: number) {
  const data = new Uint8Array(W * H).fill(210);
  for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) data[y * W + x] = 60;
  return { width: W, height: H, data };
}
function outline(x0: number, y0: number, w: number, h: number) {
  const p: number[] = [];
  for (let x = x0; x < x0 + w; x++) p.push(x, y0, 0, 1, x, y0 + h, 0, 1);
  for (let y = y0; y < y0 + h; y++) p.push(x0, y, 1, 0, x0 + w, y, 1, 0);
  return p;
}

describe('part_place_v1', () => {
  const part = { id: 'box', points: outline(120, 80, 90, 60) };

  it('finds a part that is where the drawing puts it', () => {
    const [r] = partPlaces([part], picture(120, 80, 90, 60));
    expect(r).toMatchObject({ state: 'in_place', match: 1, shift: 0 });
  });

  it('finds a part that moved, and by how much', () => {
    const [r] = partPlaces([part], picture(144, 80, 90, 60));
    expect(r!.state).toBe('moved');
    expect(r!.shift!).toBeGreaterThan(0.04);
    expect(r!.shift!).toBeLessThan(0.09);
  });

  it('does not claim a part it cannot see', () => {
    const empty = { width: W, height: H, data: new Uint8Array(W * H).fill(200) };
    expect(partPlaces([part], empty)[0]!.state).toBe('unclear');
    expect(partPlaces([{ id: 'tiny', points: [1, 1, 1, 0] }], empty)[0]!.state).toBe('out_of_view');
  });
});

import { applyPlanCommand, createBlankPlan } from '@tatva/design';
import { describe, expect, it } from 'vitest';
import { area, scaledFigure, wallLengthCaption } from './format';

/** PS-02 (FR-5, FR-7, AC-2): the Inspector's wall length words. TEST FIXTURES only. */

const drawn = (() => {
  let p = applyPlanCommand(createBlankPlan('Drawn'), {
    type: 'add_rect_room',
    x_mm: 0,
    y_mm: 0,
    w_mm: 4000,
    h_mm: 3000,
    name: 'Room',
    room_type: 'bedroom',
  });
  for (const w of p.walls)
    p = applyPlanCommand(p, { type: 'set_wall', id: w.id, thickness_mm: 230 });
  return p;
})();
const longWall = () =>
  drawn.walls.find((w) => {
    const a = drawn.nodes.find((n) => n.id === w.a)!;
    const b = drawn.nodes.find((n) => n.id === w.b)!;
    return Math.abs(a.x_mm - b.x_mm) === 4000;
  })!.id;

describe('wallLengthCaption (PS-02)', () => {
  it('switch off: both unit systems, unchanged', () => {
    expect(wallLengthCaption(drawn, longWall(), 4000, false)).toBe('4,000 mm (13 ft 1 in)');
  });

  it('switch on: names the basis and gives the inside length', () => {
    expect(wallLengthCaption(drawn, longWall(), 4000, true)).toBe(
      '4,000 mm centre to centre, 3,770 mm inside',
    );
  });

  it('switch on: an image never calibrated shows no number at all', () => {
    const uploaded = applyPlanCommand(drawn, {
      type: 'set_underlay',
      underlay: {
        file_name: 'p.png',
        width_px: 1000,
        height_px: 800,
        mm_per_px: 10,
        calibrated: false,
        opacity: 0.5,
      },
    });
    const words = wallLengthCaption(uploaded, longWall(), 4000, true);
    expect(words).toBe('not scaled');
    expect(words).not.toMatch(/\d/);
  });

  it('room area and width (AC-2): not scaled on an uncalibrated image, the figure otherwise', () => {
    const uploaded = applyPlanCommand(drawn, {
      type: 'set_underlay',
      underlay: {
        file_name: 'p.png',
        width_px: 1000,
        height_px: 800,
        mm_per_px: 10,
        calibrated: false,
        opacity: 0.5,
      },
    });
    const fig = () => area(12_000_000, 'metric');
    expect(scaledFigure(uploaded, true, fig)).toBe('not scaled');
    expect(scaledFigure(uploaded, false, fig)).toBe('12 m²');
    expect(scaledFigure(drawn, true, fig)).toBe('12 m²');
  });
});

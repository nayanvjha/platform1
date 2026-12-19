import { applyPlanCommand, createBlankPlan } from '@tatva/design';
import { PLAN_APP } from '@/components/plans/copy';
import { roomRows } from './plan-view-model';

/** PS-02 (AC-2) on the phone: no sizes for a room on a plan traced over an unscaled image. */
const drawn = applyPlanCommand(createBlankPlan('Drawn'), {
  type: 'add_rect_room',
  x_mm: 0,
  y_mm: 0,
  w_mm: 4000,
  h_mm: 3000,
  name: 'Room',
  room_type: 'bedroom',
});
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

describe('roomRows scale gate (PS-02)', () => {
  it('switch on, uncalibrated image: "Not scaled yet" and no area', () => {
    const [row] = roomRows(uploaded, 'metric', [], { scaleGate: true });
    expect(row!.size).toBe(PLAN_APP.notScaled);
    expect(row!.area).toBeNull();
  });
  it('switch off, or a drawn plan: sizes as before', () => {
    expect(roomRows(uploaded, 'metric', [], { scaleGate: false })[0]!.area).not.toBeNull();
    expect(roomRows(drawn, 'metric', [], { scaleGate: true })[0]!.area).not.toBeNull();
  });
});

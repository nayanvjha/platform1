import { PLAN_ORBIT_DEFAULT, PLAN_ORBIT_PITCH } from '@tatva/design';
import {
  chooseDetail,
  FRAME_SAMPLES,
  framesTooSlow,
  LOW_MEMORY_BYTES,
  orbitAfterDrag,
  panAfterDrag,
  readDeviceProfile,
  REDUCED_FACE_COUNT,
  SCREEN_HOME,
  screenToView,
  viewToScreen,
  ZOOM,
  zoomAfterPinch,
  type DeviceProfile,
  type Frame3D,
} from './plan-3d';

/** Design parity P4.2 (065): the pure helpers of the phone's orbit 3D view. */

/** What the phone reports, read through getters so the module sees each test's values. */
const mockDevice: { mem: number | null; year: number | null } = { mem: null, year: null };
jest.mock('expo-device', () => ({
  isDevice: true,
  osVersion: '17.5',
  get totalMemory() {
    return mockDevice.mem;
  },
  get deviceYearClass() {
    return mockDevice.year;
  },
}));

const recent: DeviceProfile = { os: 'ios', totalMemory: 6 * 1024 ** 3, yearClass: 2023 };

describe('orbit, zoom and move by touch', () => {
  it('a drag across turns, a drag down tilts, in whole degrees inside the pitch limits', () => {
    expect(orbitAfterDrag(PLAN_ORBIT_DEFAULT, -100, 20)).toEqual({ yaw_deg: 85, pitch_deg: 41 });
    expect(orbitAfterDrag(PLAN_ORBIT_DEFAULT, 200, 0).yaw_deg).toBe(325);
    expect(orbitAfterDrag(PLAN_ORBIT_DEFAULT, 0, 10_000).pitch_deg).toBe(PLAN_ORBIT_PITCH.max);
    expect(orbitAfterDrag(PLAN_ORBIT_DEFAULT, 0, -10_000).pitch_deg).toBe(PLAN_ORBIT_PITCH.min);
  });

  it('a pinch zooms inside the limits', () => {
    expect(zoomAfterPinch(1, 2)).toBe(2);
    expect(zoomAfterPinch(2, 10)).toBe(ZOOM.max);
    expect(zoomAfterPinch(1, 0.2)).toBe(ZOOM.min);
  });

  it('a two-finger move keeps the middle of the view on the frame', () => {
    expect(panAfterDrag(SCREEN_HOME, 30, -40, 360, 300)).toEqual({ zoom: 1, tx: 30, ty: -40 });
    expect(panAfterDrag(SCREEN_HOME, 5_000, -5_000, 360, 300)).toEqual({
      zoom: 1,
      tx: 180,
      ty: -150,
    });
    expect(panAfterDrag({ zoom: 2, tx: 0, ty: 0 }, 5_000, 0, 360, 300).tx).toBe(360);
  });

  it('a screen point goes back to the same view point through the fit, the zoom and the move', () => {
    const frame: Frame3D = {
      fit: { minX: -5_000, minY: -4_000, w: 10_000, h: 6_000 },
      width: 360,
      height: 216,
    };
    const screen = { zoom: 2.5, tx: -40, ty: 25 };
    const v = { x: 1_234, y: -567 };
    const s = viewToScreen(frame, screen, v);
    const back = screenToView(frame, screen, s);
    expect(back.x).toBeCloseTo(v.x, 6);
    expect(back.y).toBeCloseTo(v.y, 6);
    // The frame's middle at zoom 1 and no move is the middle of the fit.
    const mid = screenToView(frame, SCREEN_HOME, { x: 180, y: 108 });
    expect(mid.x).toBeCloseTo(0, 6);
    expect(mid.y).toBeCloseTo(-1_000, 6);
  });
});

describe('the simpler view on a low-end phone', () => {
  it('a recent phone opens the full view; low memory, an old year class or a huge plan open the simpler one', () => {
    expect(chooseDetail(recent, 400)).toBe('full');
    expect(chooseDetail({ ...recent, totalMemory: LOW_MEMORY_BYTES - 1 }, 400)).toBe('reduced');
    expect(chooseDetail({ ...recent, yearClass: 2016 }, 400)).toBe('reduced');
    expect(chooseDetail(recent, REDUCED_FACE_COUNT + 1)).toBe('reduced');
    // A phone that says nothing opens the full view; slow frames can still switch it.
    expect(chooseDetail({ os: 'android', totalMemory: null, yearClass: null }, 400)).toBe('full');
  });

  it('slow drag frames say so only after enough samples, by the middle gap', () => {
    expect(framesTooSlow(Array<number>(FRAME_SAMPLES - 1).fill(200))).toBe(false);
    expect(framesTooSlow(Array<number>(FRAME_SAMPLES).fill(16))).toBe(false);
    expect(framesTooSlow(Array<number>(FRAME_SAMPLES).fill(80))).toBe(true);
  });

  it('reads memory and year class from expo-device, and nothing it cannot read', () => {
    expect(readDeviceProfile()).toMatchObject({ totalMemory: null, yearClass: null });
    mockDevice.mem = 2 * 1024 ** 3;
    mockDevice.year = 2015;
    try {
      expect(readDeviceProfile()).toMatchObject({ totalMemory: 2 * 1024 ** 3, yearClass: 2015 });
      expect(chooseDetail(readDeviceProfile(), 10)).toBe('reduced');
    } finally {
      mockDevice.mem = null;
      mockDevice.year = null;
    }
  });
});

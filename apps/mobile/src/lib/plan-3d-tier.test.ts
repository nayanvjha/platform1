import {
  choose3dStart,
  chooseDetail,
  forget3dFallbacks,
  FRAME_SAMPLES,
  framesTooSlow,
  LOW_MEMORY_BYTES,
  readDeviceProfile,
  recall3dFallback,
  REDUCED_FACE_COUNT,
  remember3dFallback,
  type DeviceProfile,
} from './plan-3d-tier';

/** Design parity P4.2 (065) device tier, moved by AHS-P08.2 step 3, plus the 3D start choice. */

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

describe('the 3D start choice (AHS-P08.2 step 3, D-AHS-16)', () => {
  it('a strong phone opens the web 3D view even for a large plan; a low-end phone opens the orbit', () => {
    expect(choose3dStart(recent)).toBe('web');
    // The plan size alone would ask the orbit for less detail; it does not decide the start.
    expect(chooseDetail(recent, REDUCED_FACE_COUNT * 4)).toBe('reduced');
    expect(choose3dStart(recent)).toBe('web');
    expect(choose3dStart({ ...recent, totalMemory: LOW_MEMORY_BYTES - 1 })).toBe('orbit');
    expect(choose3dStart({ ...recent, yearClass: 2016 })).toBe('orbit');
    // A phone that says nothing, or no profile at all, opens the web 3D view.
    expect(choose3dStart({ os: 'android', totalMemory: null, yearClass: null })).toBe('web');
    expect(choose3dStart(null)).toBe('web');
  });

  it('remembers a fallback per plan for the visit, in memory only', () => {
    forget3dFallbacks();
    expect(recall3dFallback('p1')).toBeNull();
    remember3dFallback('p1', 'process_gone');
    expect(recall3dFallback('p1')).toBe('process_gone');
    expect(recall3dFallback('p2')).toBeNull();
    forget3dFallbacks();
    expect(recall3dFallback('p1')).toBeNull();
  });
});

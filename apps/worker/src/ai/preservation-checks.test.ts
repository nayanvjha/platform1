import { PRESERVATION_PLACEHOLDER } from '@tatva/contracts';
import sharp from 'sharp';
import type { Sql } from 'postgres';
import { describe, expect, it, vi } from 'vitest';
import { measurePreservation, preservationSetting, tryPreservation } from './preservation-checks';

/** AHS-P06.7 without a database: the gate and the measurement on encoded pictures. */

const REPORT = { ...PRESERVATION_PLACEHOLDER, mode: 'report' as const };

/** A tagged-template stand-in that answers `SELECT value FROM settings WHERE key = $1`. */
function fakeSql(values: Record<string, unknown>): Sql {
  const fn = (strings: TemplateStringsArray, ...args: unknown[]) => {
    const text = strings.join('?');
    const key = (args[0] as string | undefined) ?? /key = '([^']+)'/.exec(text)?.[1];
    return Promise.resolve(key && key in values ? [{ value: values[key] }] : []);
  };
  return fn as unknown as Sql;
}

const W = 640;
const H = 480;
async function png(paint: (x: number, y: number) => [number, number, number]): Promise<Buffer> {
  const data = Buffer.alloc(W * H * 3);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) data.set(paint(x, y), (y * W + x) * 3);
  return sharp(data, { raw: { width: W, height: H, channels: 3 } })
    .png()
    .toBuffer();
}
const inMark = (x: number, y: number) => x >= 200 && x < 440 && y >= 160 && y < 320;
// A room-like base: stripes give edges and texture outside the mark.
const room = (x: number, y: number): [number, number, number] =>
  Math.floor(x / 40) % 2 ? [200, 190, 170] : [120 + (y % 60), 100, 80];

describe('preservationSetting (the gate)', () => {
  it('is null unless the mode is report AND ahs_photo_tools is on', async () => {
    expect(await preservationSetting(fakeSql({ 'ai.checks': { enabled: false } }))).toBeNull();
    expect(
      await preservationSetting(
        fakeSql({
          'ai.checks': { enabled: false, preservation: { ...REPORT, mode: 'off' } },
          'features.ahs_photo_tools': { enabled: true },
        }),
      ),
    ).toBeNull();
    expect(
      await preservationSetting(
        fakeSql({
          'ai.checks': { enabled: false, preservation: REPORT },
          'features.ahs_photo_tools': { enabled: false },
        }),
      ),
    ).toBeNull();
    expect(
      await preservationSetting(
        fakeSql({
          'ai.checks': { enabled: false, preservation: REPORT },
          'features.ahs_photo_tools': { enabled: true },
        }),
      ),
    ).toEqual(REPORT);
  });
  it('a malformed setting reads as off (never throws)', async () => {
    expect(await preservationSetting(fakeSql({ 'ai.checks': { enabled: 'yes' } }))).toBeNull();
  });
});

describe('measurePreservation', () => {
  it('a clean marked edit: outside unchanged, mark changed, at 512 px', async () => {
    const base = await png(room);
    const mask = await png((x, y) => (inMark(x, y) ? [255, 255, 255] : [0, 0, 0]));
    const out = await png((x, y) => (inMark(x, y) ? [40, 90, 60] : room(x, y)));
    const c = await measurePreservation(
      { base, provider: out, final: out, mask, compared_with: 'base_master' },
      REPORT,
    );
    expect(c.method.work_width).toBe(512);
    expect(c.i02_ssim).toBeGreaterThan(0.99);
    expect(c.i01_f1).toBeGreaterThan(0.95);
    expect(c.i03_mad!).toBeGreaterThan(REPORT.i03_mad_min);
    expect(c.outside_mark).toBe('unchanged');
  });

  it('a provider that repaints outside: pre-composite I-02 falls, post-composite stays near 1', async () => {
    const base = await png(room);
    const mask = await png((x, y) => (inMark(x, y) ? [255, 255, 255] : [0, 0, 0]));
    const leak = await png((x, y) =>
      inMark(x, y) ? [40, 90, 60] : [255 - room(x, y)[0], 30, 200],
    );
    const final = await png((x, y) => (inMark(x, y) ? [40, 90, 60] : room(x, y)));
    const c = await measurePreservation(
      { base, provider: leak, final, mask, compared_with: 'base_master' },
      REPORT,
    );
    expect(c.i02_ssim!).toBeLessThan(REPORT.i02_ssim_min);
    expect(c.i02_ssim_final!).toBeGreaterThan(0.99);
    expect(c.verdict.i02).toBe('below');
    expect(c.outside_mark).toBe('repainted');
  });

  it('tryPreservation logs and returns null when a picture cannot be decoded', async () => {
    const warn = vi.fn();
    const r = await tryPreservation(
      { sql: fakeSql({}), log: { warn } },
      { base: Buffer.from('not a picture'), provider: Buffer.from('x'), compared_with: 'input' },
      'run-1',
      REPORT,
    );
    expect(r).toBeNull();
    expect(warn).toHaveBeenCalledOnce();
  });

  it('tryPreservation computes nothing while off', async () => {
    const r = await tryPreservation(
      { sql: fakeSql({ 'ai.checks': { enabled: false } }), log: { warn: vi.fn() } },
      { base: Buffer.from('x'), provider: Buffer.from('x'), compared_with: 'input' },
      'run-1',
    );
    expect(r).toBeNull();
  });
});

import { PRESERVATION_PLACEHOLDER, PreservationChecks } from '@tatva/contracts';
import { describe, expect, it } from 'vitest';
import {
  PRESERVATION_METHODS,
  boxMask,
  compositeOutside,
  drawSyntheticRoom,
  edgeF1,
  preservationChecks,
  preservationValues,
  preservationVerdict,
  preservationWorkSize,
  rgbToGrey,
  type RgbRaster,
} from './index';

/**
 * AHS-P06.7: I-01, I-02 and I-03 on synthetic rooms. A fake provider repaints the sofa (the mark)
 * and, when it leaks, the window outside the mark too; Tatva's composite puts the outside back.
 */

const W = 128;
const H = 96;
const room = (opts: Parameters<typeof drawSyntheticRoom>[2] = {}) =>
  drawSyntheticRoom('living_box', 3, { width: W, height: H, ...opts });

function paint(r: RgbRaster, box: { x0: number; y0: number; x1: number; y1: number }, v: number) {
  const data = Uint8Array.from(r.data);
  for (let y = Math.max(0, box.y0); y < Math.min(H, box.y1); y++)
    for (let x = Math.max(0, box.x0); x < Math.min(W, box.x1); x++)
      data.fill(v, (y * W + x) * 3, (y * W + x) * 3 + 3);
  return { ...r, data };
}

const meta = { compared_with: 'base_master' as const, computed_at: '2026-12-13T00:00:00.000Z' };

describe('edge_f1_v1 (I-01)', () => {
  it('identical gives 1; a moved window gives less', () => {
    const a = rgbToGrey(room().raster);
    expect(edgeF1(a, a)).toBe(1);
    expect(edgeF1(a, rgbToGrey(room({ windowShiftPx: 12 }).raster))!).toBeLessThan(1);
  });
  it('an empty region is not computed', () => {
    const a = rgbToGrey(room().raster);
    expect(edgeF1(a, a, { width: W, height: H, data: new Uint8Array(W * H) })).toBeNull();
  });
});

describe('preservation checks', () => {
  const base = room();
  const mark = boxMask(W, H, base.parts.sofa);
  const cleanEdit = paint(base.raster, base.parts.sofa, 40);
  const leakyEdit = paint(cleanEdit, base.parts.window, 250);

  it('a clean provider edit: outside unchanged, the mark changed', () => {
    const v = preservationValues({ base: base.raster, provider: cleanEdit, editRegion: mark });
    expect(v.i01_f1).toBe(1);
    expect(v.i02_ssim).toBe(1);
    expect(v.i03_mad!).toBeGreaterThan(PRESERVATION_PLACEHOLDER.i03_mad_min);
  });

  it('post-composite I-02 is 1; pre-composite I-02 drops when the provider repaints outside', () => {
    const final = compositeOutside(base.raster, leakyEdit, mark);
    const v = preservationValues({
      base: base.raster,
      provider: leakyEdit,
      final,
      editRegion: mark,
    });
    expect(v.i02_ssim_final).toBe(1);
    expect(v.i01_f1_final).toBe(1);
    expect(v.i02_ssim!).toBeLessThan(1);
    expect(v.i01_f1!).toBeLessThan(1);
    // Both values are stored side by side.
    const c = preservationChecks(
      { base: base.raster, provider: leakyEdit, final, editRegion: mark },
      { ...PRESERVATION_PLACEHOLDER, i02_ssim_min: 0.99 },
      meta,
    );
    expect(c.i02_ssim).toBe(v.i02_ssim);
    expect(c.i02_ssim_final).toBe(1);
    expect(c.verdict.i02).toBe('below');
    expect(c.outside_mark).toBe('repainted');
  });

  it('an unchanged mark reads as not really changed (I-03 below)', () => {
    const v = preservationValues({ base: base.raster, provider: base.raster, editRegion: mark });
    expect(v.i03_mad).toBe(0);
    expect(preservationVerdict(v, PRESERVATION_PLACEHOLDER).i03).toBe('below');
  });

  it('a whole-picture result (no mark) computes I-01 only', () => {
    for (const editRegion of [null, { width: W, height: H, data: new Uint8Array(W * H) }]) {
      const c = preservationChecks(
        { base: base.raster, provider: room({ windowShiftPx: 12 }).raster, editRegion },
        PRESERVATION_PLACEHOLDER,
        { ...meta, compared_with: 'input' },
      );
      expect(c.i01_f1).not.toBeNull();
      expect([c.i01_f1_final, c.i02_ssim, c.i02_ssim_final, c.i03_mad]).toEqual([
        null,
        null,
        null,
        null,
      ]);
      expect(c.verdict).toEqual({ i01: c.verdict.i01, i02: 'not_computed', i03: 'not_computed' });
      expect(c.outside_mark).toBeNull();
    }
  });

  it('the block parses with the contract, with method ids and the thresholds version', () => {
    const c = preservationChecks(
      { base: base.raster, provider: cleanEdit, final: cleanEdit, editRegion: mark },
      PRESERVATION_PLACEHOLDER,
      meta,
    );
    expect(PreservationChecks.parse(c)).toEqual(c);
    expect(c.method).toMatchObject({
      i01: PRESERVATION_METHODS.i01,
      i02: 'ssim_v1',
      i03: 'mad_v1',
      band_px: 3,
    });
    expect(c.thresholds_version).toBe(PRESERVATION_PLACEHOLDER.thresholds_version);
    expect(c.outside_mark).toBe('unchanged');
  });

  it('the work size is 512 wide at the picture aspect', () => {
    expect(preservationWorkSize(2048, 1536)).toEqual({ width: 512, height: 384 });
  });
});

describe('preservation timing at 512 px (local estimate, not a staging figure)', () => {
  it('I-01 plus I-02 on one 512 x 384 output', () => {
    const big = drawSyntheticRoom('living_box', 3, { width: 512, height: 384 });
    const out = drawSyntheticRoom('living_box', 3, { width: 512, height: 384, windowShiftPx: 8 });
    const region = boxMask(512, 384, big.parts.sofa);
    const times: number[] = [];
    for (let i = 0; i < 5; i++) {
      const t = performance.now();
      preservationValues({
        base: big.raster,
        provider: out.raster,
        final: out.raster,
        editRegion: region,
      });
      times.push(performance.now() - t);
    }
    times.sort((a, b) => a - b);
    // eslint-disable-next-line no-console -- the measured timing is the point of this test
    console.info(
      `preservation 512x384: median ${times[2]!.toFixed(1)} ms, slowest ${times[4]!.toFixed(1)} ms`,
    );
    expect(times[2]).toBeGreaterThan(0);
    // A measurement, not a gate: a loaded machine must not fail the suite.
  }, 60_000);
});

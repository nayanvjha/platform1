import { describe, expect, it } from 'vitest';
import {
  SSIM_METHOD,
  boxMask,
  drawSyntheticRoom,
  rgbToGrey,
  ssim,
  ssimDetail,
  type GreyRaster,
} from './index';

/** AHS-P06.7: `ssim_v1` on small synthetic rooms (128 x 96, so the file stays fast under load). */

const W = 128;
const H = 96;
const room = (opts: Parameters<typeof drawSyntheticRoom>[2] = {}): GreyRaster =>
  rgbToGrey(drawSyntheticRoom('living_box', 3, { width: W, height: H, ...opts }).raster);

describe('ssim_v1', () => {
  it('identical rasters give 1 with the method id', () => {
    const a = room();
    expect(ssim(a, a)).toEqual({ value: 1, method_version: SSIM_METHOD });
  });

  it('a shifted raster scores lower, a larger shift lower still', () => {
    const a = room();
    const near = ssim(a, room({ windowShiftPx: 4 }))!.value;
    const far = ssim(a, room({ windowShiftPx: 16 }))!.value;
    expect(near).toBeLessThan(1);
    expect(far).toBeLessThan(near);
  });

  it('an inverted raster scores far below a shifted one', () => {
    const a = room();
    const inv = { ...a, data: a.data.map((v) => 255 - v) };
    expect(ssim(a, inv)!.value).toBeLessThan(ssim(a, room({ windowShiftPx: 16 }))!.value);
  });

  it('a region counts only windows wholly inside it', () => {
    const a = room();
    const b = { ...a, data: Uint8Array.from(a.data) };
    // Repaint the left half only; a region on the right half is still identical.
    for (let y = 0; y < H; y++) b.data.fill(0, y * W, y * W + W / 2);
    const right = boxMask(W, H, { x0: W / 2, y0: 0, x1: W, y1: H });
    expect(ssim(a, b, right)!.value).toBe(1);
    expect(ssim(a, b)!.value).toBeLessThan(1);
    const d = ssimDetail(a, b, right);
    expect(d.windows).toBe((W / 2 - 6) * (H - 6));
  });

  it('a region with no whole window is not computed (null, never 1)', () => {
    const a = room();
    const thin = boxMask(W, H, { x0: 10, y0: 10, x1: 15, y1: 90 });
    expect(ssim(a, a, thin)).toBeNull();
    expect(
      ssimDetail(
        { width: 4, height: 4, data: new Uint8Array(16) },
        { width: 4, height: 4, data: new Uint8Array(16) },
      ).value,
    ).toBeNull();
  });

  it('refuses rasters of different sizes', () => {
    expect(() => ssim(room(), room({ width: 64, height: 48 }))).toThrow('raster_size_mismatch');
  });
});

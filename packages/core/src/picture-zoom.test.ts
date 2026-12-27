import { describe, expect, it } from 'vitest';
import { PICTURE_FIT, boundZoom, pinchZoom, zoomAt, type PictureZoom } from './picture-zoom';

const frame = { w: 400, h: 300 };
/** Where a point of the picture is drawn. */
const drawn = (z: PictureZoom, p: { x: number; y: number }) => ({
  x: 200 + z.x + z.scale * (p.x - 200),
  y: 150 + z.y + z.scale * (p.y - 150),
});

describe('zooming a picture in its frame (AI-08)', () => {
  it('keeps what was between two fingers between them', () => {
    const spot = { x: 150, y: 120 };
    const z = pinchZoom(PICTURE_FIT, frame, spot, { x: 170, y: 130 }, 2);
    expect(z.scale).toBe(2);
    expect(drawn(z, spot)).toEqual({ x: 170, y: 130 });
    const again = pinchZoom(z, frame, { x: 170, y: 130 }, { x: 160, y: 140 }, 1.5);
    expect(drawn(again, spot).x).toBeCloseTo(160);
    expect(drawn(again, spot).y).toBeCloseTo(140);
  });

  it('stays from 1 to 4 times and never shows past the edge', () => {
    expect(pinchZoom(PICTURE_FIT, frame, { x: 10, y: 10 }, { x: 90, y: 90 }, 0.3)).toEqual(
      PICTURE_FIT,
    );
    const far = pinchZoom(PICTURE_FIT, frame, { x: 0, y: 0 }, { x: 400, y: 300 }, 9);
    expect(far).toEqual({ scale: 4, x: 600, y: 450 });
    expect(boundZoom({ scale: 2, x: -999, y: 10 }, frame)).toEqual({ scale: 2, x: -200, y: 10 });
  });

  it('zooms to a scale with one point held still', () => {
    const at = { x: 300, y: 100 };
    expect(drawn(zoomAt(PICTURE_FIT, frame, at, 2), at)).toEqual(at);
    expect(zoomAt({ scale: 2, x: 50, y: 50 }, frame, at, 1)).toEqual(PICTURE_FIT);
  });
});

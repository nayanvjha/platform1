import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  LINE_ALIGN_KINDS,
  LINE_ALIGN_TOLERANCE_PX,
  rasteriseLines,
  SHIFT_FACTOR,
  type ReferenceLine,
} from './line-alignment';
import { rgbToGrey } from './raster';
import {
  notScored,
  RENDER_DRIFT_METHOD,
  RENDER_DRIFT_THRESHOLD_VERSION,
  renderDrift,
} from './render-drift';
import { drawSyntheticRoom, SYNTHETIC_SCENES, type Box } from './synthetic';

/** AHS-P07.3: drift of a picture from the plan's line drawing of the same camera. */

const W = 256;
const H = 192;
const OPTS = { reference_width_px: W, reference_height_px: H };
const rect = (kind: string, b: Box): ReferenceLine[] => [
  { kind, x1: b.x0, y1: b.y0, x2: b.x1, y2: b.y0 },
  { kind, x1: b.x1, y1: b.y0, x2: b.x1, y2: b.y1 },
  { kind, x1: b.x1, y1: b.y1, x2: b.x0, y2: b.y1 },
  { kind, x1: b.x0, y1: b.y1, x2: b.x0, y2: b.y0 },
];
/** The synthetic room's own line drawing: back wall, corners, window and sofa. */
function drawingOf(scene: (typeof SYNTHETIC_SCENES)[number]) {
  const room = drawSyntheticRoom(scene, 3, { width: W, height: H });
  const b = room.parts.back_wall;
  const lines: ReferenceLine[] = [
    ...rect('wall', b),
    { kind: 'wall', x1: 0, y1: 0, x2: b.x0, y2: b.y0 },
    { kind: 'wall', x1: W - 1, y1: 0, x2: b.x1, y2: b.y0 },
    { kind: 'wall', x1: 0, y1: H - 1, x2: b.x0, y2: b.y1 },
    { kind: 'wall', x1: W - 1, y1: H - 1, x2: b.x1, y2: b.y1 },
    ...rect('opening', room.parts.window),
    ...rect('furniture', room.parts.sofa),
  ];
  return { room, lines };
}
const shift = (ls: ReferenceLine[], dx: number, dy: number) =>
  ls.map((l) => ({ ...l, x1: l.x1 + dx, x2: l.x2 + dx, y1: l.y1 + dy, y2: l.y2 + dy }));
const D = SHIFT_FACTOR * LINE_ALIGN_TOLERANCE_PX;

describe('AHS-P07.3: render drift', () => {
  it('control: the line drawing itself as the picture is close, on every kind', () => {
    for (const scene of SYNTHETIC_SCENES) {
      const { lines } = drawingOf(scene);
      const r = renderDrift(lines, rasteriseLines(lines, W, H), OPTS);
      expect(r.verdict).toBe('close');
      expect(r.method).toBe(RENDER_DRIFT_METHOD);
      expect(r.threshold_version).toBe(RENDER_DRIFT_THRESHOLD_VERSION);
      for (const k of ['wall', 'opening', 'furniture'] as const) {
        expect(r.per_kind[k]!.recall).toBeGreaterThan(0.95);
        expect(r.per_kind[k]!.gap).toBeGreaterThan(0.5);
      }
      expect(r.gap).toBe(r.per_kind.wall!.gap);
    }
  });

  it('a shaded synthetic room drawn from the same plan is close', () => {
    for (const scene of SYNTHETIC_SCENES) {
      const { room, lines } = drawingOf(scene);
      expect(renderDrift(lines, rgbToGrey(room.raster), OPTS).verdict).toBe('close');
    }
  });

  it('the drawing shifted by SHIFT_FACTOR times the tolerance on both axes is loose', () => {
    for (const scene of SYNTHETIC_SCENES) {
      const { lines } = drawingOf(scene);
      const r = renderDrift(lines, rasteriseLines(shift(lines, D, D), W, H), OPTS);
      expect(r.verdict).toBe('loose');
      expect(r.gap!).toBeLessThanOrEqual(0);
    }
  });

  it("records the placeholder rule's weakness: a shift along one axis keeps parallel lines", () => {
    // Lines parallel to the shift still match, so the gap stays small but can be above zero. The
    // zero mark only catches drift the baseline itself matches (calibration is AHS-P10.2).
    const { lines } = drawingOf('living_box');
    const r = renderDrift(lines, rasteriseLines(shift(lines, D, 0), W, H), OPTS);
    expect(r.verdict).not.toBe('not_scored');
    expect(r.gap!).toBeLessThan(0.25);
  });

  it('a blank picture is not scored (it would otherwise read as chance)', () => {
    const { lines } = drawingOf('bedroom_box');
    const blank = { width: W, height: H, data: new Uint8Array(W * H).fill(200) };
    const r = renderDrift(lines, blank, OPTS);
    expect(r).toEqual(notScored('no_edges'));
    expect(r.gap).toBeNull();
  });

  it('no wall line in the picture, or another aspect ratio, is not scored', () => {
    const { lines } = drawingOf('kitchen_box');
    const noWalls = lines.filter((l) => l.kind !== 'wall');
    const r = renderDrift(noWalls, rasteriseLines(noWalls, W, H), OPTS);
    expect(r.verdict).toBe('not_scored');
    expect(r.reason).toBe('no_wall_lines');
    expect(r.per_kind.opening).not.toBeNull();
    const wide = renderDrift(lines, rasteriseLines(lines, W, H), {
      reference_width_px: 1000,
      reference_height_px: 1000,
    });
    expect(wide.reason).toBe('aspect_mismatch');
  });

  it('leaves line_align_v1 kinds as they were (IE-M5 scores wall and opening only)', () => {
    expect([...LINE_ALIGN_KINDS]).toEqual(['wall', 'opening']);
  });

  it('is deterministic and scores a 1536 by 1024 drawing at the work width in time', () => {
    const { lines } = drawingOf('living_box');
    const big = lines.map((l) => ({
      ...l,
      x1: l.x1 * 6,
      y1: l.y1 * 6,
      x2: l.x2 * 6,
      y2: l.y2 * 6,
    }));
    const pic = rasteriseLines(lines, W, H);
    const opts = { reference_width_px: W * 6, reference_height_px: H * 6 };
    const started = performance.now();
    const a = renderDrift(big, pic, opts);
    const ms = performance.now() - started;
    expect(a).toEqual(renderDrift(big, pic, opts));
    expect(a.verdict).toBe('close');
    // Proposed budget 300 ms per picture in the worker (doc section 20); a loose bound here.
    expect(ms).toBeLessThan(1500);
  });

  it('imports no design or plan code: a score never writes geometry or a spec', () => {
    const src = readFileSync(join(__dirname, 'render-drift.ts'), 'utf8');
    const imports = [...src.matchAll(/from '([^']+)'/g)].map((m) => m[1]);
    expect(imports.sort()).toEqual(['./edge', './line-alignment', './raster']);
  });
});

import { describe, expect, it } from 'vitest';
import { recordedDrawing } from '../../room/testing/recorded-room';
import type { RoomDrawing } from '../types';
import { furnish } from './furnish';
import { fill, Lighter, Rays, SIX, type Lights } from './light';
import { Maker, type V3 } from './make';
import { beside, BODY, footprints } from './nav';

const drawing = recordedDrawing;
/** The same room, drawn with other walls to the north. */
function turned(d: RoomDrawing): RoomDrawing {
  const h = d.size.d;
  const flat = (p: { x: number; z: number }) => ({ x: h - p.z, z: p.x });
  return {
    ...d,
    size: { w: d.size.d, d: d.size.w, h: d.size.h },
    run: d.run && flat(d.run),
    eye: flat(d.eye),
    parts: d.parts.map((p) => ({
      ...p,
      ...(p.hole ? { hole: { at: flat(p.hole.at), out: { x: -p.hole.out.z, z: p.hole.out.x } } } : {}),
      ...(p.boards ? { boards: { ...p.boards, at: flat(p.boards.at), turn_deg: (p.boards.turn_deg + 90) % 360 } } : {}),
      patches: p.patches.map((q) => ({
        ...q,
        positions: q.positions.map((_, i, a) => (i % 3 === 0 ? h * 1_000 - a[i + 1]! : i % 3 === 1 ? a[i - 1]! : a[i]!)),
        normals: q.normals.map((_, i, a) => (i % 3 === 0 ? -a[i + 1]! : i % 3 === 1 ? a[i - 1]! : a[i]!)),
      })),
    })),
  }; // prettier-ignore
}

describe('the light of a room', () => {
  it('finds the nearest wall, from both sides', () => {
    const rays = new Rays(new Float32Array([0, 0, 2, 4, 0, 2, 0, 4, 2, 0, 0, 5, 4, 0, 5, 0, 4, 5]));
    expect(rays.cast(1, 1, 0, 0, 0, 1, 60, false)).toBe(true);
    expect([rays.hit, rays.far]).toEqual([0, 2]);
    expect(rays.cast(1, 1, 9, 0, 0, -1, 60, false)).toBe(true);
    expect([rays.hit, rays.far]).toEqual([1, 4]);
    expect(rays.cast(1, 1, 0, 0, 0, 1, 1.5, true)).toBe(false);
    expect(rays.cast(3.5, 3.5, 0, 0, 0, 1, 60, true)).toBe(false);
  });

  it('is right for a floor under one window in the sky, where it can be worked out by hand', () => {
    const make = new Maker(0.25);
    make.flat('floor', '#ffffff', [[[-0.5, 0, 0.5], [0.5, 0, 0.5], [0.5, 0, -0.5]]]); // prettier-ignore
    const { lit } = make.done();
    // One square metre, three metres up, looking down: its share of the sky is close to A / (pi r2).
    const lights: Lights = {
      windows: [{ at: [-0.5, 3, -0.5], u: [1, 0, 0], v: [0, 0, 1], into: [0, -1, 0] }],
      sun: null,
      lamps: [{ at: [0, 2, 0], radius: 0.001, color: [8, 8, 8] }],
    };
    const l = new Lighter(lit, lights, 0, 1);
    const { lit: got } = l.direct();
    const near = [...l.mine].findIndex(
      (q) => Math.hypot(lit.points[q * 3]!, lit.points[q * 3 + 2]!) < 0.01,
    );
    expect(got[near * SIX]! / 3.4).toBeCloseTo(1 / (Math.PI * 9), 2);
    // A lamp: its light over the whole sphere, by the square of the distance.
    expect(got[near * SIX + 3]).toBeCloseTo(8 / (4 * Math.PI * 4), 2);
  });

  it('lights points that are inside something from the ones beside them', () => {
    const make = new Maker(0.25);
    make.flat('floor', '#ffffff', [[[0, 0, 1], [1, 0, 1], [1, 0, 0]], [[0, 0, 1], [1, 0, 0], [0, 0, 0]]]); // prettier-ignore
    make.owner++;
    make.box('smooth', '#ffffff', [0.4, -0.1, 0.4], [0.6, 0.5, 0.6]);
    const { lit } = make.done();
    const all = new Float32Array(lit.used.length).map((_, i) => (lit.used[i] === 1 ? 2 : 0));
    expect(lit.used.includes(2)).toBe(true);
    fill(lit, all, 1);
    const [x, y, w, h] = lit.charts;
    for (let j = 0; j < h!; j++)
      for (let i = 0; i < w!; i++) expect(all[(y! + j) * lit.width + x! + i]).toBeCloseTo(2);
  });
});

describe('a planned room, furnished', () => {
  for (const [name, d] of [
    ['as planned', drawing],
    ['turned once', turned(drawing)],
    ['turned twice', turned(turned(drawing))],
    ['turned three times', turned(turned(turned(drawing)))],
  ] as const)
    it(`can be stood in and walked through, ${name}`, () => {
      const room = furnish(d, 0.2);
      const prints = [...footprints(d).values()];
      expect(room.places.map((p) => p.name)).toEqual(['Door', 'Bed', 'Table', 'Wardrobe']);
      const free = ([x, z]: readonly [number, number]) => {
        expect(room.ground.stands(x, z)).toBe(true);
        for (const b of prints) expect(beside(b, [x, z])).toBeGreaterThan(BODY - 0.04);
        expect(Math.min(x, z, d.size.w - x, d.size.d - z)).toBeGreaterThan(BODY - 0.04);
      };
      for (const from of room.places)
        for (const to of room.places) {
          const way = room.ground.way(from.at, to.at);
          free(from.at);
          way.slice(1).forEach((b, i) => {
            const a = way[i]!;
            for (let t = 0; t <= 1; t += 0.02) free([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); // prettier-ignore
          });
        }
      // Wandering about never ends in a wall or in the furniture.
      let at = room.places[0]!.at;
      for (let i = 0, a = 0; i < 4_000; i++) {
        a += Math.sin(i * 1.7) * 0.6;
        at = room.ground.step(at, Math.cos(a) * 0.04, Math.sin(a) * 0.04);
        free(at);
      }
    });

  it('adds nothing outside the room and keeps every planned piece where it is', () => {
    const { drawn, size, lit } = furnish(drawing, 0.2);
    for (const { position, normal, stuff } of drawn) {
      expect(position.every(Number.isFinite) && normal.every(Number.isFinite)).toBe(true);
      // Doors, windows and their frames go into the wall; soft and round things never do.
      if (!['cloth', 'leaf', 'shade', 'art'].includes(stuff)) continue;
      for (let i = 0; i < position.length; i++) {
        expect(position[i]).toBeGreaterThan(-0.02);
        expect(position[i]).toBeLessThan(size[i % 3]! + 0.02);
      }
    }
    const boxOf = (p: Float32Array) => {
      const hi: V3 = [0, 1, 2].map((k) => Math.max(...p.filter((_, i) => i % 3 === k))) as never;
      return hi;
    };
    const wood = boxOf(drawn.find((d) => d.stuff === 'wood')!.position);
    const [, , x1, z1] = footprints(drawing).get('wardrobe-1')!;
    expect(wood[0]).toBeGreaterThanOrEqual(x1 - 0.05);
    expect(wood[2]).toBeGreaterThanOrEqual(z1 - 0.7);
    expect(lit.width * lit.height).toBeLessThan(200_000);
  });
});

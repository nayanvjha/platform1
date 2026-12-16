import { reasonsOf } from './LayoutCandidates';
import {
  applyCommand,
  createBlankScene,
  footprint,
  measurement,
  overlaps,
  pieceLabel,
  pieceName,
  pieceOnWall,
} from '@tatva/design';
import { piecesFor } from './AddPieceSheet';
import { freeSpot } from './free-spot';

const room = (width = 3_100, depth = 5_100) =>
  createBlankScene({
    name: 'Living room',
    roomType: 'living',
    width: measurement(width, 'tape'),
    depth: measurement(depth, 'tape'),
    ceilingHeight: measurement(3_000, 'tape'),
  });

describe('Add a piece', () => {
  it('offers what belongs in the room first, and everything else after it', () => {
    expect(piecesFor('living')[0]!.category).toBe('sofa');
    expect(piecesFor('study')[0]!.category).toBe('desk');
    expect(piecesFor('bedroom')[0]!.category).toBe('bed');
    expect(piecesFor('bedroom').some((p) => p.category === 'sofa')).toBe(false);
  });

  it('offers a kitchen its counters and no bed, and a study its bookshelf before any bed', () => {
    const kitchen = piecesFor('kitchen');
    expect(kitchen[0]!.id).toBe('kitchen-sink-run-1800');
    expect(kitchen.some((p) => ['bed', 'wardrobe'].includes(p.category))).toBe(false);
    const study = piecesFor('study').map((p) => p.id);
    expect(study.indexOf('bookshelf-900')).toBeLessThan(study.indexOf('bed-queen-panel'));
    expect(new Set(study).size).toBe(study.length);
  });

  it('puts a desk chair at the desk, facing it', () => {
    let scene = room(3_000, 3_200);
    scene = applyCommand(scene, { type: 'place', object: pieceOnWall(scene, 'desk-slim')! });
    const desk = scene.objects[0]!;
    const chair = pieceOnWall(scene, 'chair-desk')!;
    expect((chair.rotation_deg - desk.rotation_deg + 360) % 360).toBe(180);
    expect(Math.hypot(chair.x_mm - desk.x_mm, chair.y_mm - desk.y_mm)).toBeLessThan(600);
    expect(overlaps(footprint(chair), footprint(desk))).toBe(false);
    expect(pieceOnWall(room(), 'chair-desk')).toBeNull();
  });

  it('lands in the middle of an empty room, and beside what already stands there', () => {
    let scene = room();
    for (const id of ['coffee-table-round', 'side-table-round', 'sofa-3-seat'])
      scene = applyCommand(scene, { type: 'add_item', catalog_id: id, ...freeSpot(scene, id) });
    expect(Math.abs(scene.objects[0]!.x_mm - 1_550)).toBeLessThanOrEqual(50);
    const shapes = scene.objects.map(footprint);
    expect(shapes).toHaveLength(3);
    for (const [i, a] of shapes.entries())
      for (const b of shapes.slice(i + 1)) expect(overlaps(a, b)).toBe(false);
  });

  it('stands a new counter, fridge and shower with their backs to a wall, the shower in a corner', () => {
    let scene = room(2_700, 3_300);
    for (const id of ['kitchen-sink-run-1800', 'kitchen-hob-run-1800', 'fridge-600'])
      scene = applyCommand(scene, { type: 'place', object: pieceOnWall(scene, id)! });
    const shapes = scene.objects.map(footprint);
    for (const s of shapes) {
      const gaps = s.flatMap((p) => [p.x, p.y, 2_700 - p.x, 3_300 - p.y]);
      expect(Math.min(...gaps)).toBeLessThan(1);
      for (const t of shapes) if (t !== s) expect(overlaps(s, t)).toBe(false);
    }
    const shower = footprint(pieceOnWall(room(1_800, 2_600), 'shower-900')!);
    const xs = shower.map((p) => p.x);
    const ys = shower.map((p) => p.y);
    expect(Math.min(Math.min(...xs), 1_800 - Math.max(...xs))).toBeLessThan(1);
    expect(Math.min(Math.min(...ys), 2_600 - Math.max(...ys))).toBeLessThan(1);
    // A table stands free, so it is not pushed to a wall.
    expect(pieceOnWall(room(), 'coffee-table-round')).toBeNull();
  });

  it('puts a copy beside its original, turned the same way', () => {
    let scene = applyCommand(room(), {
      type: 'add_item',
      catalog_id: 'sofa-3-seat',
      x_mm: 2_650,
      y_mm: 1_500,
    });
    const first = scene.objects[0]!;
    scene = { ...scene, objects: [{ ...first, rotation_deg: 90 }] };
    const at = freeSpot(scene, scene.objects[0]!)!;
    scene = applyCommand(scene, { type: 'duplicate', id: first.id, ...at });
    const [a, b] = scene.objects.map(footprint);
    expect(scene.objects[1]!.rotation_deg).toBe(90);
    expect(overlaps(a!, b!)).toBe(false);
    expect(Math.hypot(at.x_mm - 2_650, at.y_mm - 1_500)).toBeLessThan(1_100);
  });

  it('says nothing is free when the room is too small', () => {
    expect(freeSpot(room(1_000, 1_000), 'sofa-3-seat')).toBeNull();
  });
});

const SIZE = { letter: 5.6, line: 12 };

describe('a plan and its reasons read cleanly', () => {
  it('keeps a piece name inside the piece', () => {
    expect(pieceLabel('coffee_table', 90, 90, SIZE)).toEqual(['Coffee table']);
    expect(pieceLabel('coffee_table', 45, 45, SIZE)).toEqual(['Coffee', 'table']);
    expect(pieceLabel('coffee_table', 45, 15, SIZE)).toEqual([]);
    expect(pieceLabel('sofa', 34, 80, SIZE)).toEqual(['Sofa']);
    expect(pieceLabel('tv_unit', 34, 80, SIZE)).toEqual(['TV', 'unit']);
    const other = (label: string) => pieceName({ category: 'other', label });
    expect(other('Kitchen counter with sink and wall units, 1.8 m')).toBe('sink counter');
    expect(other('Toilet (WC)')).toBe('toilet');
    expect(other('Dining table for four')).toBe('dining table');
    expect(pieceName({ category: 'sofa', label: 'Three-seat sofa' })).toBe('sofa');
  });

  it('leaves out reasons about a picture nobody gave', () => {
    expect(
      reasonsOf([
        { reason: 'No style known for the inspiration' },
        { reason: 'No material known for the inspiration' },
        { reason: 'Fits on the east wall' },
        { reason: 'Part of a living room' },
      ]),
    ).toBe('Fits on the east wall; Part of a living room');
  });
});

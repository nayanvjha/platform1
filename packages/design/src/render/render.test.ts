import { DesignSceneV2, RoomDirectionAnswer } from '@tatva/contracts';
import { describe, expect, it } from 'vitest';
import { footprint, bounds } from '../geometry';
import { DEMO_LIBRARY } from '../library';
import { validateScene } from '../validate';
import fixture from './__fixtures__/living-room.json';
import {
  acceptDirection,
  applyChange,
  codeDirection,
  dressScene,
  freeCameraProblem,
  materialsFor,
  partOutlines,
  pieceSolids,
  pictureWords,
  planView,
  projectPoint,
  renderPlan,
  renderRoom,
  roomCameras,
  roomModel,
  viewsOf,
  visualFacts,
} from './index';

const scene = DesignSceneV2.parse(fixture);
const small = { width: 192, height: 128, smooth: false };

describe('render: the exact room, drawn by code', () => {
  it('builds every library piece inside its own size, turned and placed as stored', () => {
    for (const item of DEMO_LIBRARY)
      for (const rotation_deg of [0, 90, 200]) {
        const o = {
          ...scene.objects[0]!,
          catalog_id: item.id,
          category: item.category,
          front_access: item.front_access,
          width_mm: item.width_mm,
          depth_mm: item.depth_mm,
          height_mm: item.height_mm,
          rotation_deg,
        };
        const box = bounds(footprint(o));
        let top = 0;
        for (const p of pieceSolids(o))
          for (let i = 0; i < p.positions.length; i += 3) {
            const [x, y, z] = [p.positions[i]!, p.positions[i + 1]!, p.positions[i + 2]!];
            expect(x, item.id).toBeGreaterThanOrEqual(box.minX - 1);
            expect(x, item.id).toBeLessThanOrEqual(box.maxX + 1);
            expect(y, item.id).toBeGreaterThanOrEqual(box.minY - 1);
            expect(y, item.id).toBeLessThanOrEqual(box.maxY + 1);
            expect(z, item.id).toBeGreaterThanOrEqual(-0.01);
            top = Math.max(top, z);
          }
        expect(Math.abs(top - item.height_mm), item.id).toBeLessThan(2);
      }
  });

  it('shows the plan as the plan: each piece, door and corner where its millimetres put it', () => {
    const model = roomModel(scene);
    const r = renderPlan(model, { width: 300, height: 450, smooth: false });
    const v = planView(model, 300, 450);
    const at = (x: number, y: number) => {
      const [px, py] = projectPoint(v, [x, y, 0]);
      return r.parts[r.part[Math.floor(py) * 300 + Math.floor(px)]! - 1]?.id;
    };
    for (const o of scene.objects) expect(at(o.x_mm, o.y_mm)).toBe(o.id);
    expect(at(2600, 4700)).toBe('floor');
    const [left] = projectPoint(v, [0, 0, 0]);
    const [right] = projectPoint(v, [model.width_mm, 0, 0]);
    expect(left).toBeLessThan(right);
  });

  it('is not mirrored: from the door, the sofa on the right wall of the plan is on the left', () => {
    const r = renderRoom(
      roomModel(scene),
      roomCameras(scene).find((c) => c.id === 'door')!,
      small,
    );
    const x = (id: string) => {
      const k = r.parts.findIndex((p) => p.id === id) + 1;
      let [s, n] = [0, 0];
      r.part.forEach((v, i) => {
        if (v === k) {
          s += i % small.width;
          n += 1;
        }
      });
      return s / n / small.width;
    };
    expect(x('sofa-1')).toBeLessThan(0.4);
    expect(x('tv-1')).toBeGreaterThan(0.6);
  });

  it('gives the same pixels every time', () => {
    const c = roomCameras(scene)[1]!;
    const a = renderRoom(roomModel(scene), c, { width: 96, height: 64 });
    const b = renderRoom(roomModel(structuredClone(scene)), c, { width: 96, height: 64 });
    expect(Buffer.from(a.rgb).equals(Buffer.from(b.rgb))).toBe(true);
  });

  it('says which sizes are estimates', () => {
    expect(roomModel(scene).assumptions.join(' ')).toContain(
      'Room width (3,131 mm) is an estimate.',
    );
  });

  it('starts with the view that shows most pieces and refuses a view outside the room', () => {
    const views = viewsOf(scene);
    expect(views[0]!.sees).toHaveLength(scene.objects.length);
    expect(views.at(-1)!.camera.id).toBe('above');
    const c = { ...views[0]!.camera, id: 'free' as const };
    expect(freeCameraProblem(scene, c)).toBeNull();
    expect(freeCameraProblem(scene, { ...c, eye: [-500, 100, 1500] })).toBe('outside_room');
    expect(freeCameraProblem(scene, { ...c, eye: [c.eye[0], c.eye[1], 9000] })).toBe('height');
  });

  it('gives every visible part an outline', () => {
    const r = renderRoom(roomModel(scene), viewsOf(scene)[0]!.camera, small);
    const ids = partOutlines(r).map((o) => o.id);
    expect(ids).toEqual(expect.arrayContaining(['structure', 'door1', 'sofa-1', 'table-1']));
  });
});

describe('direction: choices from closed lists', () => {
  const answer = RoomDirectionAnswer.parse({
    title: 'Warm and easy',
    summary: 'Oak and oat with a pale floor.',
    light: 'evening',
    light_why: 'You use it at night.',
    materials: [
      { target: 'floor', material_id: 'floor-oak', why: 'Warm underfoot.' },
      { target: 'sofa-1', material_id: 'linen-beige', why: 'Close to your oat linen.' },
      { target: 'table-1', material_id: 'paint-white', why: 'No.' },
      { target: 'lamp-9', material_id: 'linen-beige', why: 'Not here.' },
    ],
    concerns: [],
    camera_id: 'door',
    camera_why: 'It shows the sofa.',
  });

  it('never replaces a finish the member recorded, and drops what is not on the list', () => {
    const { direction, dropped } = acceptDirection(scene, answer, {});
    const by = new Map(direction.materials.map((m) => [m.target, m]));
    expect(by.get('floor')).toMatchObject({ material_id: 'floor-oak', applied: true });
    expect(by.get('sofa-1')).toMatchObject({ material_id: 'linen-beige', applied: false });
    expect(dropped).toEqual(['table-1:paint-white', 'lamp-9:linen-beige']);
    const dressed = dressScene(scene, direction);
    expect(dressed.room.floor_material_id).toBe('floor-oak');
    expect(dressed.objects[0]!.material_id).toBe('linen-oat');
    expect(dressed.objects.map((o) => [o.x_mm, o.y_mm, o.rotation_deg])).toEqual(
      scene.objects.map((o) => [o.x_mm, o.y_mm, o.rotation_deg]),
    );
  });

  it('keeps an earlier choice for a surface with none recorded, so every view is one room', () => {
    const { direction } = acceptDirection(scene, answer, { floor: 'tile-grey' });
    expect(direction.materials.find((m) => m.target === 'floor')!.material_id).toBe('tile-grey');
  });

  it('writes words with no size in them', () => {
    const d = codeDirection(scene, {});
    const r = renderRoom(roomModel(dressScene(scene, d)), viewsOf(scene)[0]!.camera, small);
    const words = pictureWords(scene, d, 'daylight', r);
    expect(words).not.toMatch(/\d/);
    expect(words).toContain('low TV unit');
    expect(words).toContain('oat linen');
    expect(visualFacts(scene, validateScene(scene), viewsOf(scene))).toContain('(estimated)');
  });

  it('offers each part only finishes of its own kind', () => {
    expect(materialsFor(scene, 'wall').every((m) => m.family === 'paint')).toBe(true);
    expect(materialsFor(scene, 'sofa-1').every((m) => m.family === 'fabric')).toBe(true);
    expect(materialsFor(scene, 'nothing')).toEqual([]);
  });
});

describe('changes in words: code finds the place', () => {
  const errors = (s: typeof scene) => validateScene(s).errors;

  it('changes a finish and nothing else', () => {
    const r = applyChange(scene, [
      { do: 'material', target: 'sofa-1', material_id: 'linen-beige' },
    ]);
    if (!r.ok) throw new Error(r.reason);
    expect(r.scene.objects[0]).toEqual({ ...scene.objects[0]!, material_id: 'linen-beige' });
    expect(r.scene.objects.slice(1)).toEqual(scene.objects.slice(1));
  });

  it('moves a desk with its back kept on a wall and no rule newly broken', () => {
    const r = applyChange(scene, [{ do: 'move', piece: 'desk-1', to: 'door1', how: 'away' }]);
    if (!r.ok) throw new Error(r.reason);
    const before = scene.objects.find((o) => o.id === 'desk-1')!;
    const after = r.scene.objects.find((o) => o.id === 'desk-1')!;
    const far = (o: typeof before) => Math.hypot(o.x_mm - 1718, o.y_mm);
    expect(far(after)).toBeGreaterThan(far(before));
    const b = bounds(footprint(after));
    const gaps = [b.minX, b.minY, 3131 - b.maxX, 5128 - b.maxY].map(Math.abs);
    expect(Math.min(...gaps)).toBeLessThan(2);
    expect(errors(r.scene as typeof scene)).toBeLessThanOrEqual(errors(scene));
  });

  it('refuses with a reason instead of squeezing a piece in', () => {
    const r = applyChange(scene, [
      { do: 'move', piece: 'sofa-1', to: 'left_wall', how: 'against' },
    ]);
    expect(r).toMatchObject({ ok: false });
    expect(applyChange(scene, [{ do: 'remove', piece: 'ghost' }])).toMatchObject({ ok: false });
    expect(
      applyChange(scene, [{ do: 'material', target: 'sofa-1', material_id: 'marble-white' }]),
    ).toMatchObject({ ok: false });
  });

  it('takes a light or a view without touching the room', () => {
    const r = applyChange(scene, [
      { do: 'light', light: 'evening' },
      { do: 'view', camera_id: 'door' },
    ]);
    expect(r).toMatchObject({ ok: true, changed: false, light: 'evening', camera_id: 'door' });
  });
});

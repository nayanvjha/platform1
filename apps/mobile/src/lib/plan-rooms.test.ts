import type { HomeProjectPlan } from '@tatva/contracts';
import { addRoomToScene, currentPlanId } from './plan-rooms';
import { homePlan } from './plan-test-fixtures';

/**
 * Design parity P2.9: the Rooms views' pure helpers. Adding a room goes through the plan engine's
 * own guided `add_room` flow (placement, checks), not a hand-made rectangle. TEST FIXTURES only.
 */

const plan = (over: Partial<HomeProjectPlan>): HomeProjectPlan => ({
  id: '00000000-0000-4000-8000-000000005001',
  title: 'TEST plan',
  current_version: 1,
  status: 'rule_checked',
  errors: 0,
  warnings: 0,
  updated_at: '2026-12-01T06:00:00.000Z',
  project_id: null,
  based_on_plan_id: null,
  ...over,
});

describe('currentPlanId (the Brain rule: most recently updated, ties by id)', () => {
  it('picks the newest plan and breaks ties by id', () => {
    const a = plan({ id: '00000000-0000-4000-8000-00000000500a' });
    const b = plan({ id: '00000000-0000-4000-8000-00000000500b' });
    const c = plan({
      id: '00000000-0000-4000-8000-00000000500c',
      updated_at: '2026-12-02T06:00:00.000Z',
    });
    expect(currentPlanId([a, b, c])).toBe(c.id);
    expect(currentPlanId([b, a])).toBe(a.id);
    expect(currentPlanId([])).toBeNull();
  });
});

describe('addRoomToScene (the engine guided add_room flow)', () => {
  const scene = homePlan('user');
  const living = scene.rooms.find((r) => r.name === 'Living room')!;

  it('adds a room beside the chosen one with the engine size and the person name', () => {
    const r = addRoomToScene(scene, {
      name: 'TEST Puja room',
      type: 'pooja',
      nearRoomId: living.id,
      width: null,
      depth: null,
      units: 'imperial',
    });
    if (!r.ok) throw new Error(r.detail);
    expect(r.scene.rooms).toHaveLength(scene.rooms.length + 1);
    const added = r.scene.rooms.find((x) => x.id === r.roomId)!;
    expect(added.name).toBe('TEST Puja room');
    expect(added.type).toBe('pooja');
  });

  it('passes typed sizes as stated lengths the engine accepts (metric, plain integers)', () => {
    const r = addRoomToScene(scene, {
      name: '',
      type: 'pooja',
      nearRoomId: living.id,
      width: 1500,
      depth: 1200,
      units: 'metric',
    });
    if (!r.ok) throw new Error(r.detail);
    expect(r.scene.rooms).toHaveLength(scene.rooms.length + 1);
  });

  it('passes typed sizes in feet too', () => {
    const r = addRoomToScene(scene, {
      name: '',
      type: 'pooja',
      nearRoomId: living.id,
      width: 5,
      depth: 4,
      units: 'imperial',
    });
    if (!r.ok) throw new Error(r.detail);
    expect(r.scene.rooms).toHaveLength(scene.rooms.length + 1);
  });

  it('a size below the checks minimum is refused in plain words, nothing applied', () => {
    const r = addRoomToScene(scene, {
      name: '',
      type: 'master_bedroom',
      nearRoomId: living.id,
      width: 700,
      depth: 700,
      units: 'metric',
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.detail.length).toBeGreaterThan(0);
  });
});

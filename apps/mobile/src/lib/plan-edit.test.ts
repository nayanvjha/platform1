import type { Lock, PlanScene } from '@tatva/contracts';
import {
  analysePlan,
  applyPlanCommand,
  applyPlanCommands,
  lockFromRef,
  roomSides,
  setAllRoomsFinishCommands,
  setRoomFinishCommands,
  type PlanCommand,
} from '@tatva/design';
import {
  applyEdit,
  canRedo,
  canUndo,
  editability,
  moveRoomCommand,
  moveWallCommand,
  nudgeDelta,
  offsetRoomCommand,
  redoEdit,
  roomEdgeCommand,
  roomFinishCommands,
  snapToStep,
  startEdit,
  stepText,
  undoEdit,
} from './plan-edit';
import { AT, homePlan } from './plan-test-fixtures';

/**
 * Design parity P4.1: the phone's edit commands are the web editor's commands, run through the
 * same engine pipeline (`runDesign`: `applyPlanCommand` with `assertOnSheet` and `assertUnlocked`,
 * then the kept locks). Every plan here is a TEST FIXTURE.
 */

const plan = homePlan('user');
const level = plan.levels[0]!.id;
const roomId = (name: string) => plan.rooms.find((r) => r.name === name)!.id;
const lockWalls = (p: PlanScene) =>
  applyPlanCommand(p, { type: 'set_layer', layer: 'walls', locked: true });
const lockRoom = (p: PlanScene, id: string): Lock => {
  const r = lockFromRef(p, { id }, null, { id: 'lock-1', created_at: AT });
  if (!r.ok) throw new Error('fixture lock');
  return r.lock;
};

describe('commands in the web editor shapes', () => {
  it('a room move is web Canvas2D `move_room` with whole millimetres', () => {
    expect(moveRoomCommand('r1', 300.4, -99.6)).toEqual({
      type: 'move_room',
      id: 'r1',
      dx_mm: 300,
      dy_mm: -100,
    });
  });

  it('a wall move is web Canvas2D `move_wall`: square to the wall, on the step', () => {
    const an = analysePlan(plan, level);
    const w = [...an.walls.values()][0]!;
    // The web: n = {-dir.y, dir.x}; off = round(s / step) * step; dx = round(n.x * off).
    const n = { x: -w.dir.y, y: w.dir.x };
    const off = Math.round(260 / 100) * 100;
    expect(moveWallCommand(an, w.wall.id, 260, 100)).toEqual({
      type: 'move_wall',
      id: w.wall.id,
      dx_mm: Math.round(n.x * off),
      dy_mm: Math.round(n.y * off),
    });
    expect(moveWallCommand(an, w.wall.id, 40, 100)).toBeNull();
  });

  it('sides are web Inspector RoomSides `move_room_edge` and `offset_room`', () => {
    expect(roomEdgeCommand('r1', 'w1', -300)).toEqual({
      type: 'move_room_edge',
      id: 'r1',
      wall_id: 'w1',
      delta_mm: -300,
    });
    expect(offsetRoomCommand('r1', 100)).toEqual({ type: 'offset_room', id: 'r1', delta_mm: 100 });
  });

  it('finishes are the web DS-033 commands, one room or every room on the floor', () => {
    const id = roomId('Kitchen');
    expect(roomFinishCommands(plan, 'floor', 'kota-stone', { roomId: id })).toEqual(
      setRoomFinishCommands(id, 'floor', 'kota-stone'),
    );
    expect(roomFinishCommands(plan, 'wall', 'paint-terracotta', { levelId: level })).toEqual(
      setAllRoomsFinishCommands(plan, 'wall', 'paint-terracotta', level),
    );
  });

  it('nudges go north up the sheet and snap to the step', () => {
    expect(nudgeDelta('up', 50)).toEqual({ dx: 0, dy: -50 });
    expect(nudgeDelta('right', 50)).toEqual({ dx: 50, dy: 0 });
    expect(snapToStep(149, 100)).toBe(100);
    expect(snapToStep(-151, 100)).toBe(-200);
    expect(stepText(300, 'metric')).toBe('300 mm');
    expect(stepText(152, 'imperial')).toBe('6 in');
    expect(stepText(305, 'imperial')).toBe('1 ft');
  });
});

describe('the shared pipeline', () => {
  it('a phone step gives the plan the web command gives', () => {
    const id = roomId('Living room');
    const an = analysePlan(plan, level);
    const side = roomSides(an, id)[0]!;
    const steps: PlanCommand[] = [
      roomEdgeCommand(id, side.wall_id, 300),
      offsetRoomCommand(roomId('Kitchen'), -100),
      ...setRoomFinishCommands(id, 'floor', 'kota-stone'),
    ];
    let h = startEdit(plan, []);
    for (const c of steps) {
      const res = applyEdit(h, [c]);
      if (!res.ok) throw new Error(res.message);
      h = res.history;
    }
    expect(h.present.plan).toEqual(applyPlanCommands(plan, steps));
    expect(h.past).toHaveLength(steps.length);
  });

  it('undo and redo step through the same history', () => {
    const id = roomId('Living room');
    const side = roomSides(analysePlan(plan, level), id)[0]!;
    const res = applyEdit(startEdit(plan, []), [roomEdgeCommand(id, side.wall_id, 300)]);
    if (!res.ok) throw new Error(res.message);
    expect(canUndo(res.history)).toBe(true);
    const back = undoEdit(res.history);
    expect(back.present.plan).toBe(plan);
    expect(canRedo(back)).toBe(true);
    expect(redoEdit(back).present.plan).toBe(res.history.present.plan);
  });

  it('a refused command keeps the history and says why in the engine words', () => {
    const h = startEdit(plan, []);
    const res = applyEdit(h, [moveRoomCommand(roomId('Kitchen'), 500_000, 0)]);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.message.length).toBeGreaterThan(0);
    expect(h.past).toHaveLength(0);
  });
});

describe('locked things show no handle and cannot change', () => {
  it('a locked walls layer: no wall or room geometry handles, and the engine refuses', () => {
    const locked = lockWalls(plan);
    const may = editability(locked, []);
    const an = analysePlan(locked, level);
    const wall = [...an.walls.values()][0]!;
    expect(may.wall(wall.wall.id)).toBe(false);
    expect(may.room(roomId('Kitchen'))).toEqual({ geometry: false, finishes: true });
    const res = applyEdit(startEdit(locked, []), [moveWallCommand(an, wall.wall.id, 300, 100)!]);
    expect(res).toEqual({ ok: false, message: 'The walls layer is locked.' });
  });

  it('a kept room lock: that room shows no handles, and a move breaks the lock', () => {
    const id = roomId('Kitchen');
    const lock = lockRoom(plan, id);
    const may = editability(plan, [lock]);
    expect(may.room(id).geometry).toBe(false);
    expect(may.room(roomId('Living room')).geometry).toBe(true);
    const side = roomSides(analysePlan(plan, level), id)[0]!;
    const res = applyEdit(startEdit(plan, [lock]), [roomEdgeCommand(id, side.wall_id, 300)]);
    expect(res.ok).toBe(false);
  });

  it('an outer-walls lock keeps every exterior wall still', () => {
    const outer: Lock = {
      id: 'lock-2',
      kind: 'outer_walls',
      label: 'Keep the outer walls',
      quote: null,
      created_at: AT,
    };
    const may = editability(plan, [outer]);
    for (const w of plan.walls) expect(may.wall(w.id)).toBe(w.kind !== 'exterior');
  });
});

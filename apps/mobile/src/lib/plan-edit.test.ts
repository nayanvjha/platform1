import type { Lock, PlanScene } from '@tatva/contracts';
import {
  analysePlan,
  applyPlanCommand,
  applyPlanCommands,
  carryPartSpecs,
  lockFromRef,
  normalisePlanProvenance,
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
  redoSession,
  replaySteps,
  roomEdgeCommand,
  roomFinishCommands,
  runStep,
  sameAsSaved,
  snapToStep,
  startEdit,
  startSession,
  stepText,
  undoEdit,
  undoSession,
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

/**
 * AHS-P08.3 (D-AHS-18): the command log, the redo on a newer version and the "is it my own save"
 * comparison. Step 0 found that P4.1 kept only scene snapshots; these are the commands.
 */
describe('AHS-P08.3: the command log and the replay', () => {
  const base = applyPlanCommands(homePlan('user'), [
    { type: 'add_furniture', key: 'sofa_3seat', room_id: homePlan('user').rooms[0]!.id },
    { type: 'add_furniture', key: 'bed_double', room_id: homePlan('user').rooms[1]!.id },
  ]);
  const [SOFA, BED] = base.furniture.map((f) => f.id) as [string, string];
  const nudge = (id: string, dx: number): PlanCommand => ({
    type: 'move_furniture',
    id,
    by: { dx_mm: dx, dy_mm: 0 },
  });

  it('logs one entry per undo step; a no-op step and a refused step add none', () => {
    let s = startSession(base, []);
    const a = runStep(s, [nudge(SOFA, 50)], 'Move Sofa');
    expect(a.ok).toBe(true);
    if (!a.ok) return;
    s = a.session;
    expect(s.done.map((d) => d.label)).toEqual(['Move Sofa']);
    const same = runStep(s, [nudge(SOFA, 0)], 'Move Sofa');
    expect(same.ok && same.session.done.length).toBe(1);
    const refused = runStep(s, [{ type: 'rotate_furniture', id: 'nope', rotation_deg: 90 }], 'x');
    expect(refused.ok).toBe(false);
    expect(s.done).toHaveLength(1);
  });

  it('undo moves the entry to the redo side and redo puts it back', () => {
    let s = startSession(base, []);
    for (const [id, dx] of [
      [SOFA, 50],
      [BED, 50],
    ] as const) {
      const r = runStep(s, [nudge(id, dx)], `Move ${id}`);
      if (!r.ok) throw new Error(r.message);
      s = r.session;
    }
    s = undoSession(s);
    expect(s.done).toHaveLength(1);
    expect(s.undone).toHaveLength(1);
    expect(s.history.past).toHaveLength(1);
    s = redoSession(s);
    expect(s.done).toHaveLength(2);
    expect(s.undone).toHaveLength(0);
    // A new step after an undo clears what could be redone.
    s = undoSession(s);
    const r = runStep(s, [nudge(SOFA, -50)], 'again');
    expect(r.ok && r.session.undone).toHaveLength(0);
  });

  it('replays the logged steps on a newer version and lists the one the engine refuses', () => {
    let s = startSession(base, []);
    for (const [id, dx, label] of [
      [SOFA, 50, 'Move Sofa'],
      [BED, 50, 'Move Bed'],
    ] as const) {
      const r = runStep(s, [nudge(id, dx)], label);
      if (!r.ok) throw new Error(r.message);
      s = r.session;
    }
    // Someone else locked the bed and moved the sofa meanwhile.
    const newest = applyPlanCommands(base, [
      { type: 'set_furniture_lock', id: BED, locked: true },
      nudge(SOFA, 100),
    ]);
    const again = replaySteps(newest, [], s.done);
    expect(again.refused.map((r) => r.label)).toEqual(['Move Bed']);
    expect(again.refused[0]!.message).toMatch(/locked/i);
    expect(again.session.done.map((d) => d.label)).toEqual(['Move Sofa']);
    // The sofa moved from where the newer version had it, by the same 50 mm.
    const sofaNow = again.session.history.present.plan.furniture.find((f) => f.id === SOFA)!;
    const sofaWas = newest.furniture.find((f) => f.id === SOFA)!;
    expect(sofaNow.x_mm).toBe(sofaWas.x_mm + 50);
    // Nothing is saved or sent from here: the result is a fresh, unsaved history.
    expect(again.session.history.past).toHaveLength(1);
  });

  it('a step that changes nothing on the newer scene is neither applied nor refused', () => {
    let s = startSession(base, []);
    const r = runStep(s, [{ type: 'set_furniture_lock', id: SOFA, locked: true }], 'Lock');
    if (!r.ok) throw new Error(r.message);
    s = r.session;
    const newest = applyPlanCommands(base, [
      { type: 'set_furniture_lock', id: SOFA, locked: true },
    ]);
    const again = replaySteps(newest, [], s.done);
    expect(again.refused).toEqual([]);
    expect(again.session.done).toEqual([]);
  });
});

describe('AHS-P08.3: is the newest version my own save', () => {
  const sent0 = applyPlanCommands(homePlan('user'), [
    { type: 'add_furniture', key: 'sofa_3seat', room_id: homePlan('user').rooms[0]!.id },
  ]);
  /** What the server stores, using its own exported steps (`saveIn` then `preparePlan`). */
  const stored = (sent: PlanScene, was: PlanScene, version: number): PlanScene =>
    normalisePlanProvenance(
      {
        ...carryPartSpecs(was, sent),
        reviews: [
          {
            step: 'professionally_reviewed',
            by_user_id: null,
            by_name: 'Test reviewer',
            at: AT,
            version: 1,
            note: null,
          },
        ],
      },
      version,
      new Set(),
    );
  const claim = (p: PlanScene): PlanScene => ({
    ...p,
    walls: p.walls.map((w, i) =>
      i === 0 ? { ...w, length: { ...w.length, source: 'site_verified' as const } } : w,
    ),
  });

  it('matches when the server only changed what it owns (reviews, provenance claims)', () => {
    const sent = claim(
      applyPlanCommands(sent0, [
        { type: 'move_furniture', id: sent0.furniture[0]!.id, by: { dx_mm: 50, dy_mm: 0 } },
      ]),
    );
    const newest = stored(sent, sent0, 4);
    // The two are not equal as sent: a plain hash of the sent scene would miss.
    expect(JSON.stringify(newest)).not.toBe(JSON.stringify(sent));
    expect(sameAsSaved(sent, newest, 4)).toBe(true);
  });

  it('does not match a different scene, a different edit, or a lone review', () => {
    const id = sent0.furniture[0]!.id;
    const mine = applyPlanCommands(sent0, [
      { type: 'move_furniture', id, by: { dx_mm: 50, dy_mm: 0 } },
    ]);
    const theirs = applyPlanCommands(sent0, [
      { type: 'move_furniture', id, by: { dx_mm: 100, dy_mm: 0 } },
    ]);
    expect(sameAsSaved(mine, stored(theirs, sent0, 4), 4)).toBe(false);
    expect(sameAsSaved(mine, stored(sent0, sent0, 4), 4)).toBe(false);
    const renamed = { ...mine, name: 'Another name' };
    expect(sameAsSaved(mine, stored(renamed, sent0, 4), 4)).toBe(false);
  });
});

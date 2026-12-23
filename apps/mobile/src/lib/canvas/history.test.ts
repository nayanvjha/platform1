import type { CanvasElement } from '@tatva/contracts';
import { type scene } from '@tatva/core';
import { stepLabel } from './arrange';
import { change, dropLocked, fromServer, redo, serverAdded, undo } from './doc';

/** MB-04 FR-6: undo holds a whole session, one gesture is one step, and nothing the server does wipes it. */
const row = (id: string, o: Partial<CanvasElement> = {}): CanvasElement => ({
  id,
  type: 'shape',
  parent_id: null,
  z: 1,
  x: 0,
  y: 0,
  w: 10,
  h: 10,
  rotation: 0,
  props: {},
  locked: false,
  version: 1,
  file_id: null,
  ...o,
});
const move = (id: string, x: number): scene.SceneOp => ({ op: 'update', id, fields: { x } });
const x = (s: ReturnType<typeof fromServer>, id = 'a') => s.scene.get(id)?.x;

it('takes back 60 changes one by one and brings them all again', () => {
  let s = fromServer(1, [row('a')]);
  for (let n = 1; n <= 60; n++) s = change(s, [move('a', n)]);
  for (let n = 59; n >= 0; n--) {
    s = undo(s);
    expect(x(s)).toBe(n);
  }
  expect(s.history.past).toHaveLength(0);
  for (let n = 1; n <= 60; n++) s = redo(s);
  expect(x(s)).toBe(60);
});

it('one gesture over several items is one step', () => {
  let s = fromServer(1, [row('a'), row('b')]);
  s = change(s, [move('a', 5), move('b', 6)]);
  expect(s.history.past).toHaveLength(1);
  s = undo(s);
  expect([x(s), x(s, 'b')]).toEqual([0, 0]);
});

it('what the server placed is one step, and the steps before it still undo', () => {
  let s = change(fromServer(1, [row('a')]), [move('a', 5)]);
  s = serverAdded(s, {
    version: 3,
    elements: [row('kid', { parent_id: 'p' }), row('p', { type: 'frame' })],
  });
  expect(s.history.past).toHaveLength(2);
  expect(s.pending).toHaveLength(1);
  expect(stepLabel(s.history.past.at(-1)!, s.scene)).toBe('Added Page');
  s = undo(s);
  expect([...s.scene.keys()]).toEqual(['a']);
  s = undo(s);
  expect(x(s)).toBe(0);
  s = redo(redo(s));
  expect([...s.scene.keys()].sort()).toEqual(['a', 'kid', 'p']);
  // Told twice, it is there once.
  expect(serverAdded(s, { version: 4, elements: [row('p')] })).toBe(s);
});

it('a change to an item someone locked is let go, and the rest is still sent', () => {
  let s = fromServer(1, [row('a'), row('b')]);
  s = change(change(s, [move('a', 5)]), [move('b', 7)]);
  s = dropLocked(s, row('a', { x: 2, locked: true, version: 9 }));
  expect(s.scene.get('a')).toMatchObject({ x: 2, locked: true });
  expect(s.pending).toEqual([expect.objectContaining({ id: 'b' })]);
  expect(s.status).toBe('unsaved');
});

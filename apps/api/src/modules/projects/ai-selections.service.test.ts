import { describe, expect, it } from 'vitest';
import { defaultRoom, productRoom, roomOf, selectionRooms } from './ai-selections.service';

const plan = [
  { id: 'r1', name: 'Living and dining', type: 'living' },
  { id: 'r2', name: 'Bedroom 1', type: 'bedroom' },
  { id: 'r3', name: 'Bedroom 2', type: 'bedroom' },
  { id: 'r4', name: '  ', type: 'kitchen' },
];

describe('INT-02: which room a choice is for', () => {
  it("offers the plan's rooms, else the list of room kinds", () => {
    expect(selectionRooms(plan).map((r) => r.key)).toEqual(['r:r1', 'r:r2', 'r:r3']);
    expect(selectionRooms([]).map((r) => r.key)).toContain('t:living');
  });
  it("takes the plan's one room of that kind and never guesses between two", () => {
    expect(defaultRoom('living', plan)).toEqual({ key: 'r:r1', name: 'Living and dining' });
    expect(defaultRoom('bedroom', plan).key).toMatch(/^t:bedroom/);
    expect(defaultRoom('living', [])).toEqual({ key: 't:living', name: 'Living room' });
    expect(defaultRoom('other', plan)).toEqual({ key: null, name: 'Whole home' });
    expect(defaultRoom(null, plan).key).toBeNull();
  });
  it("puts a product in the plan's one room of its kind, else keeps the kind", () => {
    expect(productRoom('t:living', plan)?.key).toBe('r:r1');
    expect(productRoom('t:bedroom_master', plan)?.key).toBe('t:bedroom_master');
    expect(productRoom('r:r2', plan)?.key).toBe('r:r2');
    expect(productRoom(null, plan)?.key).toBeNull();
    expect(productRoom('t:nowhere', plan)).toBeNull();
  });
  it('knows only rooms that exist', () => {
    expect(roomOf('r:r9', plan)).toBeNull();
    expect(roomOf('t:nowhere', plan)).toBeNull();
    expect(roomOf('t:kitchen_modular', plan)?.name).toBe('Modular kitchen');
    expect(roomOf(null, plan)?.name).toBe('Whole home');
  });
});

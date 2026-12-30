import { FAKE_ROOM_V3 } from '@tatva/ai';
import { RoomReadingV3 } from '@tatva/contracts';
import { describe, expect, it } from 'vitest';
import { guardLines, promisesRoom, structureGuard } from './structure-guard';

const reading = RoomReadingV3.parse(FAKE_ROOM_V3);
const opening = { ...reading.windows[0]!, box: null };
const room = (over: Partial<RoomReadingV3>): RoomReadingV3 => ({ ...reading, ...over });

/** AI-02 FR-1, FR-2: what must stay, in words, before a design is made. */
describe('the structure guard', () => {
  it('names two windows and a door by their walls', () => {
    const guard = structureGuard(
      room({
        windows: [
          { ...opening, kind: 'window', wall: 'left' },
          { ...opening, kind: 'window', wall: 'right' },
        ],
        doors: [{ ...opening, kind: 'door', wall: 'back' }],
      }),
    );
    expect(guard.openings).toHaveLength(3);
    const lines = guardLines(guard);
    expect(lines).toContain('Keep the window on the left wall exactly where it is.');
    expect(lines).toContain('Keep the window on the right wall exactly where it is.');
    expect(lines).toContain('Keep the door on the back wall exactly where it is.');
  });

  it('says several of a kind on one wall once, and no wall when it is not known', () => {
    const lines = guardLines(
      structureGuard(
        room({
          windows: [
            { ...opening, kind: 'window', wall: 'back', horizontal: 'left' },
            { ...opening, kind: 'window', wall: 'back', horizontal: 'right' },
          ],
          doors: [{ ...opening, kind: 'balcony_door', wall: 'unclear' }],
        }),
      ),
    );
    expect(lines).toContain('Keep all 2 windows on the back wall exactly where they are.');
    expect(lines).toContain('Keep the balcony door exactly where it is.');
  });

  it('uses the strict default words with no reading, or a reading that saw no openings', () => {
    const every = 'Keep every window, door and opening exactly where it is.';
    expect(structureGuard(null)).toMatchObject({ source: 'default', openings: [], walls: [] });
    expect(guardLines(structureGuard(null))).toContain('Keep every wall exactly where it is.');
    expect(guardLines(structureGuard(null))).toContain(every);
    expect(guardLines(structureGuard(room({ windows: [], doors: [] })))).toContain(every);
  });

  it('promises the room for Strict and Flexible photos only', () => {
    expect(promisesRoom({ preservation: 'strict' })).toBe(true);
    expect(promisesRoom({ preservation: 'flexible' })).toBe(true);
    expect(promisesRoom({ preservation: 'conceptual' })).toBe(false);
    expect(promisesRoom({ preservation: 'strict', base_kind: 'white_model' })).toBe(false);
  });
});

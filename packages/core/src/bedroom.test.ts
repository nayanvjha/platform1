import { describe, expect, it } from 'vitest';
import { assumedLine, money, said, tries } from './bedroom';

const placed = (...kinds: string[]) => [
  { field: 'openings', value: kinds.map((kind) => ({ kind })) },
];

describe('the bedroom words', () => {
  it('names only the opening that nobody placed', () => {
    expect(assumedLine([])).toBe('Tatva assumed where the door and window are.');
    expect(assumedLine(placed('door'))).toBe('Tatva assumed where the window is.');
    expect(assumedLine(placed('window'))).toBe('Tatva assumed where the door is.');
    expect(assumedLine(placed('door', 'window'))).toBeNull();
  });

  it('writes money the one way Tatva does, in the engine’s sentences too', () => {
    expect(money(17_603_500)).toBe('Rs\u00a01,76,035');
    expect(said('All are within ₹3,00,000.')).toBe('All are within Rs\u00a03,00,000.');
  });

  it('offers the doors that the wardrobe does not have', () => {
    expect(tries({ cabinet_runs: [{ shutter: 'sliding' }] })).toContain('Change to hinged doors');
    expect(tries({ cabinet_runs: [{ shutter: 'hinged' }] })).toContain('Change to sliding doors');
  });
});

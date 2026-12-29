import { describe, expect, it } from 'vitest';
import { assumedLine, feet, inFeet, makingOf, money, said, tries } from './bedroom';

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
    const labels = (shutter: string) =>
      tries({ cabinet_runs: [{ family: 'wardrobe', shutter }] }).map((t) => t.label);
    expect(labels('sliding')).toContain('Change to hinged doors');
    expect(labels('hinged')).toContain('Change to sliding doors');
  });

  it('offers no change to a wardrobe that is not there', () => {
    for (const scene of [{}, { cabinet_runs: [] }])
      expect(tries(scene).map((t) => t.label)).toEqual(['Add a wardrobe']);
  });

  it('says sizes in feet first, and leaves pairs and small sizes alone', () => {
    expect([2_400, 3_658, 305, 150, 600].map(feet)).toEqual([
      '7 ft 10 in',
      '12 ft',
      '1 ft',
      '6 in',
      '2 ft',
    ]);
    expect(inFeet('The way is 630 mm. Tatva advises 750 mm.')).toBe(
      'The way is 2 ft 1 in (630 mm). Tatva advises 2 ft 6 in (750 mm).',
    );
    expect(inFeet('Width: 2,400 mm to 2,700 mm')).toBe(
      'Width: 7 ft 10 in (2,400 mm) to 8 ft 10 in (2,700 mm)',
    );
    expect(inFeet('Between 600 and 750 mm, with 18 mm boards')).toBe(
      'Between 600 and 750 mm, with 18 mm boards',
    );
  });

  it('puts what the maker settles in one plain line, and says none of it for colours', () => {
    const scene = (shutter: string, shutter_finish: string) => ({
      rooms: [],
      cabinet_runs: [{ shutter, shutter_finish, modules: [{ inside: 'drawers' }] }],
    });
    const making = [
      { kind: 'open' as const, text: 'The track is not chosen.' },
      { kind: 'open' as const, text: 'The overlap is not known.' },
    ];
    const now = scene('hinged', 'oak');
    const r = makingOf({ scene: scene('sliding', 'oak'), making }, now);
    expect(r.say).toHaveLength(1);
    expect(r.say[0]).toContain('drawers open clear of the doors');
    expect(r.maker).toHaveLength(2);
    expect(makingOf({ scene: scene('hinged', 'walnut'), making }, now).say).toEqual([]);
    const problem = [{ kind: 'problem' as const, text: 'It needs a joint.' }];
    expect(makingOf({ scene: scene('sliding', 'oak'), making: problem }, now).say).toEqual([
      'It needs a joint.',
    ]);
  });
});

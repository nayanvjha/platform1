import { describe, expect, it } from 'vitest';
import { CountingRules } from './counting-rules';

const ok = (hinges: unknown) => CountingRules.safeParse({ name: 'Made-up firm', hinges }).success;
const step = (up_to_mm: number | null, hinges: number) => ({ up_to_mm, hinges });

describe('CountingRules', () => {
  it('takes steps that rise and end with every taller door', () => {
    expect(ok([step(900, 2), step(1_600, 3), step(null, 4)])).toBe(true);
    expect(ok([step(null, 4)])).toBe(true);
  });
  it.each([
    ['no last step', [step(900, 2)]],
    ['a last step in the middle', [step(null, 2), step(900, 3)]],
    ['steps out of order', [step(1_600, 2), step(900, 3), step(null, 4)]],
    ['fewer hinges on a taller door', [step(900, 3), step(null, 2)]],
    ['one hinge', [step(null, 1)]],
    ['no steps', []],
  ])('refuses %s', (_, hinges) => expect(ok(hinges)).toBe(false));
});

import { expect, it } from 'vitest';
import { countWord } from './count-word';

it('says one thing in the singular and any other number in the plural', () => {
  expect([0, 1, 2].map((n) => countWord(n, 'warning'))).toEqual([
    '0 warnings',
    '1 warning',
    '2 warnings',
  ]);
});

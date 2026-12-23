import { describe, expect, it } from 'vitest';
import { colourNames } from './colour-names';

describe('colourNames', () => {
  it('names a known colour, and gives any other the nearest name', () => {
    expect(colourNames(['#F3EEE5', '#a9825f', '#c5903f', '#3b5e58'])).toEqual([
      'Ivory',
      'Teak',
      'Brass',
      'Deep teal',
    ]);
    expect(colourNames(['#1c1c1d'])).toEqual(['Black']);
  });

  it('never gives two colours of one palette the same name, and every name is short', () => {
    const names = colourNames(['#ffffff', '#fffffe', '#fffefe', '#fefefe', '#fdfdfd', '#fcfcfc']);
    expect(new Set(names).size).toBe(6);
    for (const n of names) expect(n.length).toBeLessThanOrEqual(12);
  });

  it('leaves anything that is not a colour as it was', () => {
    expect(colourNames(['teal'])).toEqual(['teal']);
  });
});

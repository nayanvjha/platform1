import { describe, expect, it } from 'vitest';
import { wrapText } from './text';

/** One unit per code point, counting the characters handed over to be measured. */
function meter() {
  const seen = { calls: 0, chars: 0 };
  const width = (s: string) => {
    seen.calls += 1;
    seen.chars += s.length;
    return [...s].length;
  };
  return { seen, width };
}

describe('wrapText', () => {
  it('fills each line and loses nothing when a word is longer than a line', () => {
    const word = 'abcdefghij'.repeat(5);
    const lines = wrapText(`one two ${word} three`, 9, (s) => s.length);
    expect(lines[0]).toBe('one two');
    expect(lines.slice(1, 6).every((l) => l.length === 9)).toBe(true);
    expect(lines.join('').replace(/ /g, '')).toBe(`onetwo${word}three`);
  });

  it('measures little for a 4,000 character word, so an export never stalls', () => {
    const { seen, width } = meter();
    const lines = wrapText('x'.repeat(4000), 80, width);
    expect(lines).toHaveLength(50);
    expect(lines.every((l) => l.length === 80)).toBe(true);
    // The whole word once, then a few short measures for each line.
    expect(seen.calls).toBeLessThan(50 * 20);
    expect(seen.chars).toBeLessThan(4000 * 30);
  });

  it('takes well under a second when every measured character costs time', () => {
    // About what shaping a character costs in the worker (1,000 characters took 7.8 s before).
    const slow = (s: string) => {
      const until = performance.now() + s.length * 0.002;
      while (performance.now() < until);
      return s.length;
    };
    const at = performance.now();
    expect(wrapText('x'.repeat(4000), 80, slow)).toHaveLength(50);
    expect(performance.now() - at).toBeLessThan(900);
  }, 5_000);

  it('never cuts inside a Devanagari cluster', () => {
    // ksha with a vowel sign, na with a nukta and a sign, a plain letter, ra joined to ya.
    const clusters = [
      '\u0915\u094d\u0937\u093f',
      '\u0928\u093c\u0940',
      '\u092e',
      '\u0930\u094d\u092f\u0902',
    ];
    const word = Array.from({ length: 200 }, (_, i) => clusters[i % 4]).join('');
    for (const max of [1, 3, 5, 7, 11]) {
      const lines = wrapText(word, max, (s) => [...s].length);
      expect(lines.join('')).toBe(word);
      for (const line of lines) {
        expect(line).not.toMatch(/^[\p{M}\u200c\u200d]/u);
        expect(line).not.toMatch(/\u094d$/);
      }
    }
  });

  it('keeps surrogate pairs whole and always moves on when nothing fits', () => {
    expect(wrapText('\u{1F3E0}\u{1F3E0}\u{1F3E0}', 1, (s) => s.length)).toEqual([
      '\u{1F3E0}',
      '\u{1F3E0}',
      '\u{1F3E0}',
    ]);
    expect(wrapText('abc', 0, (s) => s.length)).toEqual(['a', 'b', 'c']);
  });

  it('R-07-money: never breaks a line between "Rs" and its figure', () => {
    expect(wrapText('Total Rs\u00a01,000 due', 9, (s) => s.length)).toEqual([
      'Total',
      'Rs\u00a01,000',
      'due',
    ]);
  });
});

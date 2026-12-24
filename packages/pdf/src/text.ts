/**
 * Text helpers for PDFs drawn with embedded fonts (the plan pack in the browser, the estimate in the
 * worker). No `pdf-lib` import, so the browser can load this without the PDF library.
 */
export { installFontkitShim } from './fontkit-shim';

/** Replaces characters `chars` does not hold with "?" (tabs and new lines become spaces). */
export function printableText(text: string, chars: ReadonlySet<number>): string {
  let out = '';
  for (const ch of text) {
    const cp = ch.codePointAt(0)!;
    if (ch === '\n' || ch === '\t') out += ' ';
    else out += chars.has(cp) ? ch : '?';
  }
  return out;
}

/** A word with a joined letter and a vowel sign, laid out once to prove shaping works here. */
export const SHAPING_PROBE = '\u0915\u094d\u0937\u093f';

/** BF-196: Devanagari, Devanagari Extended and Vedic Extensions, with the two joiners. */
export function isDevanagari(cp: number): boolean {
  return (
    (cp >= 0x0900 && cp <= 0x097f) ||
    (cp >= 0xa8e0 && cp <= 0xa8ff) ||
    (cp >= 0x1cd0 && cp <= 0x1cff) ||
    cp === 0x200c ||
    cp === 0x200d
  );
}

/** BF-196: true when `text` holds a Devanagari letter (the joiners alone do not count). */
export function hasDevanagari(text: string): boolean {
  for (const ch of text) {
    const cp = ch.codePointAt(0)!;
    if (isDevanagari(cp) && cp !== 0x200c && cp !== 0x200d) return true;
  }
  return false;
}

/**
 * BF-196: `text` as runs of one script. Spaces stay with the run before them, so a Hindi name of two
 * words is one run (shaped together) and a space never starts a run of its own.
 */
export function scriptRuns(text: string): { deva: boolean; text: string }[] {
  const runs: { deva: boolean; text: string }[] = [];
  for (const ch of text) {
    const cp = ch.codePointAt(0)!;
    const last = runs[runs.length - 1];
    const deva = ch === ' ' && last ? last.deva : isDevanagari(cp);
    if (last && last.deva === deva) last.text += ch;
    else runs.push({ deva, text: ch });
  }
  return runs;
}

/**
 * The places `word` may be cut: before a new cluster. Never inside a surrogate pair, never before a
 * mark or a joiner, and never after a virama or a joiner, so a joined Devanagari letter stays whole.
 */
function cutPoints(word: string): number[] {
  const cuts: number[] = [];
  let at = 0;
  let joined = false;
  for (const ch of word) {
    if (at > 0 && !joined && !/[\p{M}\u200c\u200d]/u.test(ch)) cuts.push(at);
    joined = ch === '\u094d' || ch === '\u200c' || ch === '\u200d';
    at += ch.length;
  }
  cuts.push(at);
  return cuts;
}

/**
 * Splits `text` into lines no wider than `max` (a word longer than a line is cut between clusters).
 * Measuring is the slow part, so a cut is found by doubling and then halving: a few short measures
 * for each line, whatever the length of the word. One cluster is always taken, even if too wide.
 */
export function wrapText(text: string, max: number, width: (s: string) => number): string[] {
  // A no-break space is part of its word: "Rs" never ends a line apart from its figure.
  const words = text.split(/[^\S\u00a0]+/).filter(Boolean);
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (width(next) <= max) {
      line = next;
      continue;
    }
    if (line) lines.push(line);
    const cuts = cutPoints(word);
    const last = cuts.length - 1;
    let start = 0;
    let first = 0; // the first cut point after `start`
    for (;;) {
      const fits = (i: number) => width(word.slice(start, cuts[i])) <= max;
      let good = first;
      let bad = last + 1;
      for (let step = 1; good < last; step *= 2) {
        const probe = Math.min(first + step, last);
        if (!fits(probe)) {
          bad = probe;
          break;
        }
        good = probe;
      }
      while (bad - good > 1) {
        const mid = (good + bad) >> 1;
        if (fits(mid)) good = mid;
        else bad = mid;
      }
      if (good === last) break;
      lines.push(word.slice(start, cuts[good]));
      start = cuts[good]!;
      first = good + 1;
    }
    line = word.slice(start);
  }
  if (line) lines.push(line);
  return lines.length ? lines : [''];
}

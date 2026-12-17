import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';

// A plain script, kept out of the build, so its two functions are typed here.
interface Script {
  readRows: (jsonl: string) => unknown[];
  score: (rows: unknown[], results: unknown[]) => Record<string, number>;
}
let script: Script;
beforeAll(async () => {
  const file = join(__dirname, '../eval/search-parse.mjs');
  script = (await import(file)) as Script;
});

/** SMC-10: the scoring of the sentence evaluation. The slugs are made up; no sentence is stored here. */
const chip = (kind: string, slug: string, source = 'exact') => ({
  kind,
  slug,
  label: slug,
  source,
});

describe('search-parse evaluation', () => {
  it('counts exact sets, what Tatva AI added unasked, and fallbacks with a reason', () => {
    const rows = [
      { sentence: 'a', surface: 'ideas', filters: ['room:r1', 'style:s1'] },
      { sentence: 'b', surface: 'ideas', filters: ['room:r1'] },
      { sentence: 'c', surface: 'ideas', filters: [] },
    ];
    const results = [
      { chips: [chip('style', 's1', 'tatva_ai'), chip('room', 'r1')], mode: 'tatva_ai', ms: 30 },
      { chips: [chip('room', 'r1'), chip('style', 's2', 'tatva_ai')], mode: 'tatva_ai', ms: 10 },
      { chips: [], mode: 'words_only', reason: 'limit_reached', ms: 20 },
    ];
    expect(script.score(rows, results)).toEqual({
      sentences: 3,
      exact: 2,
      unexpected_from_tatva_ai: 1,
      fell_back: 1,
      ms_p50: 20,
      ms_p95: 30,
    });
  });

  it('refuses a line without its expected filters', () => {
    expect(script.readRows('{"sentence":"x","filters":[]}\n\n')).toEqual([
      { sentence: 'x', surface: 'ideas', filters: [] },
    ]);
    expect(() => script.readRows('{"sentence":"x"}')).toThrow('line 1');
  });
});

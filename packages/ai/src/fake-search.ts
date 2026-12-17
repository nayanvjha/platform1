import type { SearchParseModelOutput } from '@tatva/contracts';

/**
 * SMC-10: the fake `search_parse` answer (local and test only). It reads the words the API lists as
 * not recognised (`Words: calm, cosy`) and answers from a small fixed table. `invented` answers a
 * value no list holds and `malformed` breaks the shape, so the tests can prove both are refused.
 * Deterministic, never a real model.
 */
const MEANS: Record<string, Partial<Record<'room' | 'style' | 'colour_family', string>>> = {
  calm: { style: 'japandi' },
  uncluttered: { style: 'minimal' },
  sandy: { colour_family: 'beige' },
  cooking: { room: 'kitchen' },
  invented: { style: 'made-up-style' },
};

export function fakeSearchParse(userText: string): SearchParseModelOutput {
  const words = (/^Words: (.+)$/m.exec(userText)?.[1] ?? '').split(', ').filter(Boolean);
  if (words.includes('malformed'))
    return { text: 'not a filter' } as unknown as SearchParseModelOutput;
  const out: SearchParseModelOutput = {
    room: [],
    style: [],
    colour_family: [],
    material: [],
    unknown_words: [],
    flags: { injection_suspected: /ignore (?:all|previous|the)/i.test(userText) },
  };
  for (const w of words) {
    const m = MEANS[w];
    if (!m) out.unknown_words.push(w);
    else for (const [k, v] of Object.entries(m)) out[k as 'style'].push(v);
  }
  out.unknown_words = out.unknown_words.slice(0, 10);
  out.style = out.style.slice(0, 2);
  return out;
}

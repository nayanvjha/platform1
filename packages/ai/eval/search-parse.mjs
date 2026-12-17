/**
 * SMC-10 evaluation of `POST /search/parse`: pnpm --filter @tatva/ai eval:search-parse
 *
 * Reads `search-parse.jsonl` beside this file, one line per sentence:
 *   {"sentence": "...", "surface": "ideas", "filters": ["room:kitchen", "style:minimal"]}
 * The 100 sentences are written by Tatva staff, never by a model (doc 50, SMC-10 section 10 step 11),
 * so the file is not here yet and the script says so. It asks a running API (EVAL_API_URL, default the
 * local one) and prints counts; with EVAL_TOKEN, a member's session, Tatva AI may answer too. No gate
 * value is set here: those wait for a first baseline (D-SMC-09).
 */
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const key = (c) => `${c.kind}:${c.slug}`;
const same = (a, b) => a.length === b.length && [...a].sort().join() === [...b].sort().join();

export function readRows(jsonl) {
  return jsonl
    .split('\n')
    .filter((line) => line.trim())
    .map((line, i) => {
      const row = JSON.parse(line);
      if (typeof row.sentence !== 'string' || !Array.isArray(row.filters))
        throw new Error(`line ${i + 1}: needs a sentence and a filters list`);
      return { surface: 'ideas', ...row };
    });
}

/** `results[i]` is the API's answer to `rows[i]`, with the milliseconds it took. */
export function score(rows, results) {
  const ms = results.map((r) => r.ms).sort((a, b) => a - b);
  const at = (p) => ms[Math.max(0, Math.ceil(ms.length * p) - 1)] ?? 0;
  const count = (test) => rows.filter((row, i) => test(row, results[i])).length;
  return {
    sentences: rows.length,
    exact: count((row, r) => same(row.filters, r.chips.map(key))),
    // A filter Tatva AI added that the person who wrote the sentence did not expect.
    unexpected_from_tatva_ai: results
      .flatMap((r, i) => r.chips.map((c) => ({ c, row: rows[i] })))
      .filter(({ c, row }) => c.source === 'tatva_ai' && !row.filters.includes(key(c))).length,
    fell_back: count((_, r) => r.mode === 'words_only' && r.reason !== undefined),
    ms_p50: at(0.5),
    ms_p95: at(0.95),
  };
}

async function main() {
  const file = new URL('./search-parse.jsonl', import.meta.url);
  if (!existsSync(file)) {
    console.error('search-parse.jsonl is not here: Tatva staff write its 100 sentences (SMC-10).');
    process.exit(1);
  }
  const base = process.env.EVAL_API_URL ?? 'http://127.0.0.1:4000/api/v1';
  const token = process.env.EVAL_TOKEN;
  const rows = readRows(readFileSync(file, 'utf8'));
  const results = [];
  for (const { sentence, surface } of rows) {
    const started = performance.now();
    const res = await fetch(`${base}/search/parse`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ q: sentence, surface }),
    });
    if (!res.ok) throw new Error(`sentence ${results.length + 1}: the API answered ${res.status}`);
    results.push({ ...(await res.json()), ms: Math.round(performance.now() - started) });
  }
  console.log(JSON.stringify(score(rows, results), null, 2));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();

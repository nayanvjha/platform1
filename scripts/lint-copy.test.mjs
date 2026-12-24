import assert from 'node:assert/strict';
import { test } from 'node:test';
import { catalogue, placeholderCheck, scan } from './lint-copy.mjs';

test('bare "AI" fails, "Tatva AI" and code identifiers pass', () => {
  assert.equal(scan(`const t = 'Made with AI';`)['bare-ai'], 1);
  assert.equal(scan(`const t = 'Made with Tatva AI';`)['bare-ai'], undefined);
  assert.equal(
    scan(`const made_with_ai = row.made_with_ai; const k = 'ai_concept';`)['bare-ai'],
    undefined,
  );
  assert.equal(scan(`<Text>AI suggestions</Text>`)['bare-ai'], 1);
});

test('em and en dashes fail', () => {
  assert.equal(scan(`const t = 'Rooms — all';`).dash, 1);
  assert.equal(scan(`const t = 'Rooms – all';`).dash, 1);
  assert.equal(scan(`const t = 'Rooms - all';`).dash, undefined);
});

test('a rupee figure typed into copy fails; a data-bound price passes', () => {
  assert.equal(scan(`const t = 'From ₹12,400';`)['rupee-figure'], 1);
  assert.equal(scan(`const t = 'Only Rs 500';`)['rupee-figure'], 1);
  assert.equal(scan('const t = `Price ${verifiedPriceWords(price)}`;')['rupee-figure'], undefined);
  assert.equal(
    scan('const t = `${formatRupees(p.amount_paise)} (MRP)`;')['rupee-figure'],
    undefined,
  );
});

test('comments are not words a person reads', () => {
  assert.deepEqual(scan(`// labelled "made with AI"\n/** the 'AI' word — */\nconst a = 1;`), {});
  assert.equal(scan(`const t = 'Made with AI'; // "fine"`)['bare-ai'], 1);
});

test('UX-09 AC-1: the catalogue has 0 bare "AI", 0 dashes and 0 mismatched placeholders', () => {
  const out = catalogue();
  assert.deepEqual(out.problems, []);
  // Not vacuous: the tables were found and English was compared with Hindi.
  assert.ok(out.files > 100, `${out.files} files`);
  assert.ok(out.compared > 800, `${out.compared} pairs`);
});

test('a Hindi entry that drops or renames a placeholder fails', () => {
  const table = (en, hi) =>
    `export const C = localised({ en: { a: { b: ${en} } }, hi: { a: { b: ${hi} } } });`;
  const bad = (en, hi) => placeholderCheck(table(en, hi)).mismatched.map((m) => m.key);
  assert.deepEqual(bad("'Edited {date}'", "'बदला {date}'"), []);
  assert.deepEqual(bad("'Edited {date}'", "'बदला {day}'"), ['a.b']);
  assert.deepEqual(bad("'Edited {date}'", "'बदला'"), ['a.b']);
  assert.deepEqual(bad('(n: number) => `${n} designs`', '(n: number) => `${n} डिज़ाइन`'), []);
  assert.deepEqual(bad('(n: number) => `${n} designs`', '() => `डिज़ाइन`'), ['a.b']);
  const pair = `const X = { k: 'Room {name}' }; export const X_HI = { k: 'कमरा' };`;
  assert.deepEqual(
    placeholderCheck(pair).mismatched.map((m) => m.key),
    ['k'],
  );
});

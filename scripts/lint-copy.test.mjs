import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  catalogue,
  copyCatalogue,
  copyEntries,
  lintEntry,
  placeholderCheck,
  scan,
} from './lint-copy.mjs';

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

// ---- UX-09 FR-3: the rules of `packages/contracts/src/copy`, each with a failing entry ----------

const rulesOf = (fields) => {
  const [entry] = copyEntries(`export const X = defineCopy({ 'home.a': { ${fields} } });`);
  return lintEntry(entry, 'home').map((p) => p.match(/^\[([a-z-]+)\]/)[1]);
};

test('the catalogue breaks none of its rules, and was read', () => {
  const { entries, problems } = copyCatalogue();
  assert.deepEqual(problems, []);
  assert.ok(entries.length > 150, `${entries.length} entries`);
});

test('a promise word needs a named review, in English and in Hindi', () => {
  for (const words of [
    'Guaranteed on time',
    'We guarantee it',
    'Unlimited designs',
    'Our promise to you',
    'The best price near you',
    'Your first design is free',
    '100% safe',
  ])
    assert.deepEqual(rulesOf(`en: '${words}', review: 'draft'`), ['promise'], words);
  for (const words of ['समय की गारंटी', 'मुफ़्त डिज़ाइन', 'मुफ्त डिज़ाइन', '\u095e्री डिज़ाइन'])
    assert.deepEqual(rulesOf(`en: 'On time', hi: '${words}', review: 'draft'`), ['promise'], words);
  assert.deepEqual(
    rulesOf(
      "en: 'Unlimited designs', review: 'reviewed', reviewed_by: 'A reader', reviewed_on: '2027-01-05'",
    ),
    [],
  );
  assert.deepEqual(rulesOf("en: 'Freehand notes, compromised', review: 'draft'"), []);
});

test('"reviewed" needs a name and a real day', () => {
  const by = "reviewed_by: 'A reader'";
  assert.deepEqual(rulesOf("en: 'Hi', review: 'reviewed'"), ['reviewer']);
  assert.deepEqual(rulesOf(`en: 'Hi', review: 'reviewed', ${by}`), ['reviewer']);
  assert.deepEqual(rulesOf("en: 'Hi', review: 'reviewed', reviewed_on: '2027-01-05'"), [
    'reviewer',
  ]);
  assert.deepEqual(rulesOf(`en: 'Hi', review: 'reviewed', ${by}, reviewed_on: '2027-02-31'`), [
    'reviewer',
  ]);
  assert.deepEqual(rulesOf(`en: 'Hi', review: 'reviewed', ${by}, reviewed_on: '2027-01-05'`), []);
  assert.deepEqual(rulesOf("en: 'Hi'"), ['review']);
});

test('at most 140 characters in either language, unless tagged long', () => {
  const at = (n) => 'a'.repeat(n);
  assert.deepEqual(rulesOf(`en: '${at(140)}', review: 'draft'`), []);
  assert.deepEqual(rulesOf(`en: '${at(141)}', review: 'draft'`), ['length']);
  assert.deepEqual(rulesOf(`en: 'Hi', hi: '${at(141)}', review: 'draft'`), ['length']);
  assert.deepEqual(rulesOf(`en: '${at(141)}', long: true, review: 'draft'`), []);
});

test('placeholders match across languages, in any order', () => {
  const bad = (en, hi) =>
    placeholderCheck(
      `export const X = defineCopy({ 'home.a': { en: '${en}', hi: '${hi}', review: 'draft' } });`,
    ).mismatched.map((m) => m.key);
  assert.deepEqual(bad('{n} of {of}', '{of} में से {n}'), []);
  assert.deepEqual(bad('{n} of {of}', '{of} में से'), ['home.a']);
  assert.deepEqual(bad('Hi {name}', 'नमस्ते {naam}'), ['home.a']);
});

test('bare "AI", dashes, colours, rupee figures, computed words and bad ids fail', () => {
  assert.deepEqual(rulesOf("en: 'Made with AI', review: 'draft'"), ['bare-ai']);
  assert.deepEqual(rulesOf("en: 'Rooms \u2014 all', review: 'draft'"), ['dash']);
  assert.deepEqual(rulesOf("en: 'Use #a1b2c3', review: 'draft'"), ['hex-colour']);
  assert.deepEqual(rulesOf("en: 'From Rs 500', review: 'draft'"), ['rupee-figure']);
  assert.deepEqual(rulesOf("en: 'Hi', hi: WORDS.hi, review: 'draft'"), ['plain']);
  assert.deepEqual(rulesOf("hi: 'घर', review: 'draft'"), ['english']);
  const entry = { en: 'Hi', review: 'draft', unread: [] };
  assert.equal(lintEntry({ ...entry, id: 'nav.a' }, 'home').length, 1);
  assert.equal(lintEntry({ ...entry, id: 'home.Title' }, 'home').length, 1);
});

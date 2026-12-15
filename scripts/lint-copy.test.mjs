import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scan } from './lint-copy.mjs';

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

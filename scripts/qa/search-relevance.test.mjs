import assert from 'node:assert/strict';
import { test } from 'node:test';
import { judge, unmet } from './search-relevance.mjs';

const painter = {
  id: 'a',
  slug: 'a-painter',
  pc: 'painters',
  cs: ['painters'],
  ls: ['sector-56'],
  bb: ['under_5l'],
  lg: ['hi'],
  years: 9,
  listed: true,
};
const query = {
  say: 'painter in Sector 56',
  body: { category: 'painters', locality: ['sector-56'] },
};

test('names each filter a profile does not meet', () => {
  assert.deepEqual(unmet(painter, query.body), []);
  assert.deepEqual(
    unmet(painter, {
      category: 'plumbers',
      locality: ['x'],
      budget_band: '5_to_15l',
      years_min: 10,
    }),
    ['category', 'locality', 'budget_band', 'years_min'],
  );
});

test('passes when the right profiles show, and only they', () => {
  assert.equal(judge(query, [painter], [painter]).pass, true);
});

test('fails when a match is left out, a wrong trade shows or a hidden profile shows', () => {
  const plumber = { ...painter, id: 'b', slug: 'b', pc: 'plumbers', cs: ['plumbers'] };
  const hidden = { ...painter, id: 'c', slug: 'c', listed: false };
  assert.deepEqual(judge(query, [], [painter]).left, ['a-painter']);
  assert.equal(judge(query, [], [painter]).pass, false);
  assert.equal(judge(query, [painter, plumber], [painter, plumber]).pass, false);
  assert.equal(judge(query, [painter, hidden], [painter, hidden]).pass, false);
});

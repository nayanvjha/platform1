import { test } from 'node:test';
import assert from 'node:assert/strict';
import { judge, mergeCommits, prompts } from './release-ancestors.mjs';

const tracker = [
  '| Id | Title | P | W | After | Flags | Extends | File | Status | PR | CI |',
  '| UX-01 | A | P0 | W0 | none |  | x | `f` | DONE | none (no code) | n/a |',
  '| HZ-01 | B | P0 | W1 | UX-01 |  | x | `f` | DONE | #260, #261 | green |',
  '| MB-01 | C | P0 | W1 | UX-01 |  | x | `f` | OPEN | #300 | green |',
  '| FUT-01 | D | P2 | W9 | none |  | x | `f` | WRITTEN | #1 | n/a |',
].join('\n');

test('reads the MVP prompt rows and their pull requests, not the future ones', () => {
  assert.deepEqual(prompts(tracker), [
    { id: 'UX-01', prs: [] },
    { id: 'HZ-01', prs: [260, 261] },
    { id: 'MB-01', prs: [300] },
  ]);
});

test('a prompt counts only when every named pull request is inside the candidate', () => {
  const rows = judge(prompts(tracker), {
    merges: new Map([
      [260, 'a'],
      [261, 'b'],
      [300, 'c'],
    ]),
    inside: (commit) => commit !== 'c',
    named: () => 0,
  });
  assert.deepEqual(
    rows.map((r) => [r.id, r.state, r.missing]),
    [
      ['UX-01', 'no pull request recorded', []],
      ['HZ-01', 'all inside', []],
      ['MB-01', 'some not inside', [300]],
    ],
  );
});

test('finds GitHub and batch merges, preferring the one inside the candidate', () => {
  const found = mergeCommits(
    'a Merge pull request #1 from x\nb batch: merge #2 (y)\nc batch: merge #2 (y)\nd fix #3',
    (commit) => commit === 'b',
  );
  assert.deepEqual(
    [...found],
    [
      [1, 'a'],
      [2, 'b'],
    ],
  );
});

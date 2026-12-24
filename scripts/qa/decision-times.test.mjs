import { test } from 'node:test';
import assert from 'node:assert/strict';
import { judge, workingDays } from './decision-times.mjs';

test('counts Monday to Friday in India time and skips the weekend', () => {
  // Friday 12:00 IST to Monday 12:00 IST is one working day.
  assert.equal(workingDays('2027-01-01T06:30:00Z', '2027-01-04T06:30:00Z'), 1);
});

test('lists decisions without a reason and cases beyond two working days', () => {
  const at = '2027-01-04T06:30:00Z';
  const result = judge(
    [
      {
        id: 'a',
        status: 'verified',
        submitted_at: at,
        decided_at: '2027-01-05T06:30:00Z',
        reason: 'ok',
      },
      {
        id: 'b',
        status: 'rejected',
        submitted_at: at,
        decided_at: '2027-01-08T06:30:00Z',
        reason: ' ',
      },
      { id: 'c', status: 'pending', submitted_at: at, decided_at: null, reason: null },
      { id: 'd', status: 'withdrawn', submitted_at: at, decided_at: null, reason: null },
    ],
    '2027-01-07T06:30:00Z',
  );
  assert.deepEqual([result.decided, result.withoutReason, result.late], [2, ['b'], ['b', 'c']]);
});

import { describe, expect, it } from 'vitest';
import {
  AI_FAILURE_COPY,
  AI_USAGE_COPY,
  allowanceLine,
  costLine,
  limitLine,
  runFailureLine,
  usageLine,
} from './ai-usage-copy';

const entry = { capability: 'room_redesign', limit: 10, remaining: 7 } as const;

describe('AI-10 allowance words', () => {
  it('says what is left, and all of it used, with the day more frees up', () => {
    expect(allowanceLine(entry, '14 Jan')).toBe('7 of 10 designs left. More free up on 14 Jan.');
    expect(limitLine(entry, '14 Jan')).toBe(
      'You have used all 10 designs. More free up on 14 Jan.',
    );
    expect(limitLine({ ...entry, limit: 1 }, '14 Jan')).toBe(
      'You have used your design. It frees up on 14 Jan.',
    );
    expect(costLine(entry, '14 Jan')).toBe(
      'This uses 1 design. 7 of 10 designs left. More free up on 14 Jan.',
    );
    expect(costLine(null, null)).toBe('This uses 1 design.');
  });

  it('never says nothing was used unless the use came back', () => {
    expect(runFailureLine({ status: 'cancelled', use_returned: true })).toBe(
      'Cancelled. No design was used.',
    );
    expect(runFailureLine({ status: 'cancelled', use_returned: false })).toBeNull();
    const late = { status: 'failed', error_code: 'TIMED_OUT' };
    expect(runFailureLine({ ...late, use_returned: true })).toMatch(/No design was used\.$/);
    expect(runFailureLine({ ...late, use_returned: false })).not.toMatch(/No design/);
    expect(
      runFailureLine({ status: 'failed', error_code: 'INTERNAL', use_returned: true }),
    ).toBeNull();
  });

  it('says what a run used', () => {
    const run = { run_id: 'x', capability: 'room_redesign', at: '', uses: 1 } as const;
    expect(usageLine({ ...run, use: 'used' })).toBe('Used 1');
    expect(usageLine({ ...run, use: 'returned' })).toBe('No design was used');
    expect(usageLine({ ...run, use: 'pending' })).toBe('Being made');
  });

  it('names no price, plan, pack or payment, never bare "AI", and has no em dash', () => {
    const words: string[] = [];
    const walk = (v: unknown): void => {
      if (typeof v === 'string') words.push(v);
      else if (v && typeof v === 'object') Object.values(v).forEach(walk);
    };
    walk(AI_USAGE_COPY);
    walk(AI_FAILURE_COPY);
    expect(words.length).toBeGreaterThan(25);
    for (const w of words) {
      expect(w).not.toMatch(
        /₹|\bRs\b|rupee|price|\bpay|\bbuy|upgrade|subscri|\bplan\b|\bpack\b|credit|top.?up/i,
      );
      expect(w).not.toMatch(/(?<!Tatva )\bAI\b|\u2014/);
    }
  });
});

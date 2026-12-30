import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { AiCapabilityLive } from './ai';
import {
  AI_FAILURE_COPY,
  AI_USAGE_COPY,
  AI_GATE_COPY,
  allowanceLine,
  costLine,
  limitLine,
  partHeldLine,
  runFailureLine,
  usageLine,
} from './ai-usage-copy';

const entry = { capability: 'room_redesign', limit: 10, remaining: 7 } as const;

describe('AI-10 allowance words', () => {
  it('names what every counted allowance is for', () => {
    for (const c of AiCapabilityLive.options) expect(AI_USAGE_COPY.nouns[c], c).toBeDefined();
  });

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
    // An old run opened again: Tatva AI may be there by now.
    const off = { status: 'failed', error_code: 'NO_ADAPTER', use_returned: true };
    expect(runFailureLine(off)).toBe(
      'Tatva AI was not available then. Try again. No design was used.',
    );
    expect(
      runFailureLine({ status: 'failed', error_code: 'INTERNAL', use_returned: true }),
    ).toBeNull();
  });

  it('says what a run used', () => {
    const run = { run_id: 'x', capability: 'room_redesign', at: '', uses: 1 } as const;
    expect(usageLine({ ...run, use: 'used' })).toBe('Used 1 design');
    expect(usageLine({ ...run, use: 'returned' })).toBe('No design was used');
    expect(usageLine({ ...run, use: 'pending' })).toBe('Being made');
    // Counted apart from the designs left, so it says so.
    const edit = { ...run, capability: 'room_edit' } as const;
    expect(usageLine({ ...edit, use: 'used' })).toBe('Used 1 edit');
    expect(usageLine({ ...edit, uses: 3, use: 'used' })).toBe('Used 3 edits');
    expect(usageLine({ ...edit, use: 'returned' })).toBe('No edit was used');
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

// AI-10 AC-8: the screens that show the allowance, progress, failures, history and staff spend
// (SCR-32, SCR-37, the usage chip on SCR-31 and SCR-08, SCR-83). Read as source, so a word typed
// straight into a screen is caught too. "Plan" alone is a floor plan here, so it is matched only as
// something bought.
describe('AI-10 changed screens', () => {
  const SCREENS = [
    'mobile/src/app/ai/usage.tsx',
    'mobile/src/components/ai/AiUsageScreen.tsx',
    'mobile/src/components/ai/UsageMeter.tsx',
    'mobile/src/components/ai/GenerationProgress.tsx',
    'mobile/src/components/ai/AIStatePanel.tsx',
    'mobile/src/components/ai-workspace/StageIndicator.tsx',
    'web/src/app/site/studio/ai/usage/page.tsx',
    'web/src/components/ai-workspace/ai-usage.tsx',
    'web/src/components/ai-workspace/StageIndicator.tsx',
    'web/src/app/console/(app)/ai/metrics/page.tsx',
    'web/src/components/admin/ai/MetricsTables.tsx',
  ];
  const PAY =
    /₹|\bprice|\bpay(ment|wall)?\b|\bbuy\b|\bpurchase|upgrade|subscri|top.?up|\bpacks?\b|\bcredits?\b|\b(your|free|paid|pro|monthly) plan\b/i;

  it.each(SCREENS)('%s has no payment, plan or credit-pack words', (file) => {
    const source = readFileSync(join(__dirname, '..', '..', '..', 'apps', file), 'utf8')
      // Comments are not on the screen.
      .replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '');
    expect(source.length).toBeGreaterThan(100);
    expect(source.split('\n').filter((line) => PAY.test(line))).toEqual([]);
  });
});

describe('AI-02: a design that changed the room', () => {
  const held = { status: 'failed', error_code: 'IMAGE_GATE_HELD', use_returned: true };

  it('says what moved, that nothing was used and what to do next', () => {
    expect(runFailureLine({ ...held, held_count: 1, held_reason: 'window_moved' })).toBe(
      'This one moved your window, so we did not show it. No design was used. Try again, or choose Keep the room exactly.',
    );
    expect(runFailureLine({ ...held, held_count: 3 })).toMatch(/^None of the designs kept/);
    expect(runFailureLine({ ...held, use_returned: false })).not.toMatch(/No design was used/);
    expect(partHeldLine(1)).toBe('1 option was not shown because it changed your room.');
    expect(partHeldLine(2)).toBe('2 options were not shown because they changed your room.');
  });

  it('shows no number, no percent sign, no long dash and no bare AI', () => {
    const words = (v: unknown): string[] =>
      typeof v === 'string'
        ? [v]
        : typeof v === 'function'
          ? [(v as (s: string) => string)('walls')]
          : Object.values(v as object).flatMap(words);
    for (const w of words(AI_GATE_COPY)) {
      expect(w).not.toMatch(/[\d%\u2013\u2014]/);
      expect(w).not.toMatch(/(?<!Tatva )\bAI\b/);
    }
  });
});

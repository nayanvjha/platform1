import { describe, expect, it } from 'vitest';
import { HONESTY_LABELS, HONESTY_LABEL_KINDS, STATE_COPY, offlineLine } from './labels';

function allStrings(v: unknown): string[] {
  if (typeof v === 'string') return [v];
  if (v && typeof v === 'object') return Object.values(v).flatMap(allStrings);
  return [];
}

describe('labels catalogue (UX-03)', () => {
  const strings = [
    ...allStrings(HONESTY_LABELS),
    ...allStrings(STATE_COPY),
    offlineLine(new Date()),
  ];

  it('has a label for every kind, with an icon', () => {
    for (const kind of HONESTY_LABEL_KINDS) {
      expect(HONESTY_LABELS[kind].text.length).toBeGreaterThan(0);
      expect(HONESTY_LABELS[kind].icon.length).toBeGreaterThan(0);
    }
  });

  it('names the assistant "Tatva AI", never the bare word', () => {
    for (const s of strings) {
      expect(s.replace(/Tatva AI/g, '')).not.toMatch(/\bAI\b/);
    }
    expect(HONESTY_LABELS.ai_concept.text).toContain('Tatva AI');
  });

  it('contains no em dash and no accuracy percentage', () => {
    for (const s of strings) {
      expect(s).not.toContain('—');
      expect(s).not.toMatch(/\d+\s?%/);
    }
  });

  it('adds the clock time only when it is known', () => {
    expect(offlineLine()).toBe(STATE_COPY.offline.line);
    expect(offlineLine(new Date(2026, 11, 19, 9, 5))).toContain('09:05');
  });
});

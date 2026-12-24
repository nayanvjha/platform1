import { describe, expect, it } from 'vitest';
import {
  HONESTY_LABELS,
  HONESTY_LABELS_HI,
  HONESTY_LABEL_KINDS,
  LABELS_HI_REVIEW,
  STATE_COPY,
  STATE_COPY_HI,
  offlineLine,
  type CopyReview,
} from './labels';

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

describe('Hindi draft of the labels and states (UX-09)', () => {
  const keysDeep = (v: unknown, at = ''): string[] =>
    v && typeof v === 'object'
      ? Object.entries(v).flatMap(([k, x]) => keysDeep(x, `${at}.${k}`))
      : [at];
  const hiStrings = [
    ...allStrings(HONESTY_LABELS_HI),
    ...allStrings(STATE_COPY_HI),
    offlineLine(new Date(), 'phone', 'hi'),
    offlineLine(new Date(), 'web', 'hi'),
  ];

  it('covers every English key and stays a draft until a reviewer is recorded', () => {
    expect(keysDeep(STATE_COPY_HI)).toEqual(keysDeep(STATE_COPY));
    for (const kind of HONESTY_LABEL_KINDS) {
      expect(HONESTY_LABELS_HI[kind].text.trim()).not.toBe('');
      expect(HONESTY_LABELS_HI[kind].hint.trim()).not.toBe('');
    }
    expect(LABELS_HI_REVIEW).toEqual({ state: 'draft' });
  });

  it('cannot be marked reviewed without a name and a day (AC-3)', () => {
    // @ts-expect-error a review with no reviewer and no day does not compile
    const bare: CopyReview = { state: 'reviewed' };
    // @ts-expect-error nor does one with no day
    const noDay: CopyReview = { state: 'reviewed', reviewed_by: 'A reader' };
    const whole: CopyReview = {
      state: 'reviewed',
      reviewed_by: 'A reader',
      reviewed_on: '2027-01-05',
    };
    const complete = (r: CopyReview) =>
      r.state === 'draft' || (!!r.reviewed_by?.trim() && !Number.isNaN(Date.parse(r.reviewed_on)));
    expect([bare, noDay, whole].map(complete)).toEqual([false, false, true]);
    expect(complete(LABELS_HI_REVIEW)).toBe(true);
  });

  it('keeps "Tatva AI", no bare AI, no dash, and the same honesty limits', () => {
    for (const s of hiStrings) {
      expect(s.replace(/Tatva AI/g, '')).not.toMatch(/\bAI\b/);
      expect(s).not.toMatch(/[—–]/);
    }
    expect(HONESTY_LABELS_HI.ai_concept.text).toContain('Tatva AI');
    // Verified never promises workmanship; Estimate is never a quote.
    expect(HONESTY_LABELS_HI.verified.hint).toContain('गारंटी नहीं');
    expect(HONESTY_LABELS_HI.estimate.text).toContain('कोटेशन नहीं');
  });

  it('writes the clock time in the Hindi offline line', () => {
    expect(offlineLine(null, 'phone', 'hi')).toBe(STATE_COPY_HI.offline.line);
    expect(offlineLine(new Date(2026, 11, 19, 9, 5), 'web', 'hi')).toBe(
      `${STATE_COPY_HI.offlineWeb.line} आख़िरी सिंक 09:05।`,
    );
  });
});

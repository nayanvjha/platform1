import { PortfolioConsentStage } from '@tatva/contracts';
import { describe, expect, it } from 'vitest';
import {
  IMPORT_COPY,
  REFUSED,
  REQUESTS_COPY,
  refusalWords,
  shortDay,
  STAGE_LINE,
} from './portfolio-import-copy';

/** HZ-04 web: the words are the phone's, every stage has a line, refusals are plain. */
describe('portfolio import words', () => {
  it('has a line for every consent stage the server can name', () => {
    for (const s of PortfolioConsentStage.options) expect(STAGE_LINE).toHaveProperty(s);
    expect(STAGE_LINE.not_needed).toBe('');
    expect(STAGE_LINE.waiting).toBe('Waiting for the client.');
  });
  it('turns a refusal rule into its words, and anything else into a plain failure', () => {
    expect(refusalWords({ rule: 'images_not_ready' })).toBe(REFUSED.images_not_ready);
    expect(refusalWords({ rule: 'nonsense' })).toBe(IMPORT_COPY.failed);
    expect(refusalWords({})).toBe(IMPORT_COPY.failed);
    expect(refusalWords({ reasons: ['IMAGES_NOT_READY'] })).toBe(IMPORT_COPY.photosChecking);
  });
  it('writes the job line and the day in India time', () => {
    expect(IMPORT_COPY.jobMeta('Whitefield', '6 Dec 2026', 1)).toBe(
      'Whitefield · Finished 6 Dec 2026 · 1 photo',
    );
    expect(IMPORT_COPY.jobMeta(null, null, 3)).toBe('3 photos');
    expect(shortDay('2026-12-05T20:00:00.000Z')).toBe('6 Dec 2026');
    expect(shortDay(null)).toBeNull();
  });
  it('uses no em dashes and writes no legal wording of its own', () => {
    const all = JSON.stringify([IMPORT_COPY, REQUESTS_COPY, STAGE_LINE, REFUSED]);
    expect(all).not.toContain('—');
    expect(JSON.stringify(REQUESTS_COPY)).not.toMatch(/I agree that/);
  });
});

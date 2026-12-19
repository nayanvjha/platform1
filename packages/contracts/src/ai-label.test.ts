import { describe, expect, it } from 'vitest';
import { AI_CONCEPT_LABEL, aiConceptLabelLine } from './ai-label';

describe('AI-12 concept label', () => {
  it('is one wording, with no em dash and the naming rule', () => {
    expect(AI_CONCEPT_LABEL).toBe('Tatva AI concept, not measured');
    expect(AI_CONCEPT_LABEL).not.toMatch(/—/);
  });
  it('adds not to scale and the picture date', () => {
    expect(aiConceptLabelLine('2026-12-19T10:00:00.000Z')).toBe(
      'Tatva AI concept, not measured. Not to scale. 19 Dec 2026',
    );
    expect(aiConceptLabelLine(null)).toBe('Tatva AI concept, not measured. Not to scale.');
    expect(aiConceptLabelLine('not a date')).toBe(
      'Tatva AI concept, not measured. Not to scale.',
    );
  });
});

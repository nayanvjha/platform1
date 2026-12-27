import { describe, expect, it } from 'vitest';
import { CONCEPT_MESSAGE_NOTE, CONSULTATION_MESSAGE_MAX, withConceptNote } from './consultation';

describe('AI-12 FR-9: the note that goes with a concept', () => {
  it('is its own line, once, and goes away without touching the words', () => {
    expect(CONCEPT_MESSAGE_NOTE).toBe('This is a concept picture, not a plan.');
    expect(withConceptNote('', true)).toBe(CONCEPT_MESSAGE_NOTE);
    const both = withConceptNote('Can we do this?', true);
    expect(both).toBe(`Can we do this?\n\n${CONCEPT_MESSAGE_NOTE}`);
    expect(withConceptNote(both, true)).toBe(both);
    expect(withConceptNote(both, false)).toBe('Can we do this?');
    expect(withConceptNote('Two\n\nlines \n', false)).toBe('Two\n\nlines \n');
  });
  it('is left out when it would not fit', () => {
    const full = 'a'.repeat(CONSULTATION_MESSAGE_MAX - 5);
    expect(withConceptNote(full, true)).toBe(full);
  });
});

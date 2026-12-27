import { describe, expect, it } from 'vitest';
import { notesAsMessage } from './moodboard-notes';

describe('notes of a moodboard as an enquiry message (MB-07 FR-6)', () => {
  it('keeps the reading order, one note to a line', () => {
    expect(notesAsMessage(['Sofa: darker', ' ', 'Lamp: warmer '], 500)).toEqual({
      text: 'Sofa: darker\nLamp: warmer',
      used: 2,
      total: 2,
    });
    expect(notesAsMessage([], 500)).toEqual({ text: '', used: 0, total: 0 });
  });
  it('takes whole notes only, and says how many', () => {
    expect(notesAsMessage(['12345', '12345', '1'], 9)).toEqual({
      text: '12345',
      used: 1,
      total: 3,
    });
  });
  it('cuts a first note that is longer than the message at a word', () => {
    expect(notesAsMessage(['Sofa: a much darker one'], 12)).toEqual({
      text: 'Sofa: a much',
      used: 1,
      total: 1,
    });
    expect(notesAsMessage(['x'.repeat(30)], 12).text).toHaveLength(12);
  });
});

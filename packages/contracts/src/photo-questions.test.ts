import { describe, expect, it } from 'vitest';
import { CommunityLimitsSetting } from './community-follows';
import { askOpen, PhotoQuestionAnswer, PhotoQuestionCreate } from './photo-questions';

const limits = CommunityLimitsSetting.parse({});

describe('PT-09 limits and the answer-rate rule', () => {
  it('defaults to the proposed figures', () => {
    expect(limits).toEqual({
      follows_max: 200,
      questions_per_day: 3,
      question_min_chars: 5,
      question_max_chars: 280,
      answer_max_chars: 1000,
      answer_hours: 72,
      rate_window_days: 90,
      rate_min_questions: 5,
      rate_min_percent: 50,
    });
  });

  it('shows Ask below five settled questions, and from half answered', () => {
    expect(askOpen(null, limits)).toBe(true);
    expect(askOpen({ sample: 4, answered: 0 }, limits)).toBe(true);
    expect(askOpen({ sample: 6, answered: 3 }, limits)).toBe(true);
    expect(askOpen({ sample: 5, answered: 2 }, limits)).toBe(false);
    expect(askOpen({ sample: 5, answered: 0 }, limits)).toBe(false);
    expect(askOpen({ sample: 101, answered: 50 }, limits)).toBe(false);
  });

  it('trims the words, refuses empty ones, and answers privately unless asked', () => {
    expect(PhotoQuestionCreate.parse({ question: '  Which stone? ' }).question).toBe(
      'Which stone?',
    );
    expect(PhotoQuestionCreate.safeParse({ question: '    ' }).success).toBe(false);
    expect(PhotoQuestionAnswer.parse({ answer: 'Kota stone' }).publish).toBe(false);
  });
});

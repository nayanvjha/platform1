import { describe, expect, it } from 'vitest';
import {
  PROJECT_WORDS,
  PROJECT_WORD_KINDS,
  ResolvedProject,
  type ProjectWord,
  jobTitle,
  projectWord,
} from './project-words';

const textsOf = ({ singular, plural, help }: ProjectWord): string[] => [singular, plural, help];
const all: string[] = PROJECT_WORD_KINDS.flatMap((k) => [
  ...textsOf(PROJECT_WORDS[k].en),
  ...textsOf(PROJECT_WORDS[k].hi),
]);

describe('project words (UX-07)', () => {
  it('names the four records', () => {
    expect(PROJECT_WORD_KINDS.map((k) => projectWord(k).singular)).toEqual([
      'Project',
      'Job',
      'Room design',
      'Portfolio work',
    ]);
  });

  it('has Hindi for every word, no em dash and no bare AI', () => {
    for (const k of PROJECT_WORD_KINDS) {
      for (const text of textsOf(PROJECT_WORDS[k].hi)) expect(text).toMatch(/[\u0900-\u097F]/);
    }
    for (const text of all) {
      expect(text).not.toContain('\u2014');
      expect(text).not.toMatch(/(?<!Tatva )\bAI\b/);
    }
  });

  it('never calls a job a project', () => {
    for (const text of textsOf(PROJECT_WORDS.job.en)) expect(text).not.toMatch(/project/i);
    for (const text of textsOf(PROJECT_WORDS.job.hi)) expect(text).not.toContain('प्रोजेक्ट');
  });

  it('titles a job by its professional', () => {
    expect(jobTitle('Asha Interiors')).toBe('Job with Asha Interiors');
    expect(jobTitle('  ')).toBe('Job');
    expect(jobTitle(null)).toBe('Job');
    expect(jobTitle('Asha Interiors', 'hi')).toBe('Asha Interiors के साथ काम');
    expect(projectWord('project', 'fr').singular).toBe('Project');
  });

  it('refuses an answer that says more than the kind', () => {
    const ok = {
      kind: 'job',
      id: '00000000-0000-4000-8000-000000000001',
      project_id: null,
      href_hint: null,
    };
    expect(ResolvedProject.parse(ok)).toEqual(ok);
    expect(ResolvedProject.safeParse({ ...ok, title: 'Kitchen' }).success).toBe(false);
    expect(ResolvedProject.safeParse({ ...ok, kind: 'none' }).success).toBe(false);
  });
});

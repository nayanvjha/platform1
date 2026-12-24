import { jobTitle, projectWord } from '@tatva/contracts';
import { ACTIVITY_JOB } from './activity-copy';
import { CARD_JOB, EDITOR_JOB, ESTIMATE_JOB, HOME_SCREEN_JOB, LIST_JOB, START_JOB } from './copy';

/** UX-07 AC-1: with `mvx_project_words` on, no job screen string calls the job a "project". */

/** Every string in a word set; functions are called with TEST FIXTURE values. */
function strings(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (typeof value === 'function') {
    const fn = value as (...a: unknown[]) => unknown;
    return strings(fn('Asha', 'Kitchen', 'Kitchen'));
  }
  if (value && typeof value === 'object') return Object.values(value).flatMap(strings);
  return [];
}

it('UX-07 AC-1: a scan of job strings finds 0 that say project', () => {
  const all = strings([
    ACTIVITY_JOB,
    CARD_JOB,
    EDITOR_JOB,
    ESTIMATE_JOB,
    HOME_SCREEN_JOB,
    LIST_JOB,
    START_JOB,
    projectWord('job'),
    jobTitle('Asha'),
  ]);
  expect(all.length).toBeGreaterThanOrEqual(40);
  expect(all.filter((s) => /\bprojects?\b/i.test(s))).toEqual([]);
});

import { APPROVALS } from './approvals-copy';
import { ACTIVITY_JOB } from './activity-copy';
import { HOME_SCREEN, HOME_SCREEN_JOB, PILL } from './copy';
import { HANDOVER } from './handover-copy';
import { ISSUE } from './issue-copy';
import { MILESTONE } from './milestone-copy';

// QA-07 AC-7: approvals and the job's first page stayed in English on a Hindi phone (30 Dec 2026).
let mockHindi = false;
jest.mock('@/lib/i18n', () => ({
  ...jest.requireActual<object>('@/lib/i18n'),
  activeLocale: () => (mockHindi ? 'hi' : 'en'),
  localeOverride: () => (mockHindi ? 'hi' : null),
}));

const words = () => [
  APPROVALS.title,
  APPROVALS.lastUpdated('9:14 pm'),
  PILL.active,
  HOME_SCREEN.tabs.files,
  HOME_SCREEN.agreedAccepted('30 Dec'),
  HOME_SCREEN_JOB.more,
  HOME_SCREEN_JOB.frozenBody,
  MILESTONE.openSub,
  ISSUE.openSub,
  HANDOVER.rowSub.activeHome,
  ACTIVITY_JOB.open,
  ACTIVITY_JOB.openSub,
];

it('the words change with the language, also in the sets made from another set', () => {
  mockHindi = false;
  const english = words();
  expect(english).toContain('What was agreed, checked line by line at the end');
  expect(english.filter((w) => /[\u0900-\u097F]/.test(w))).toEqual([]);
  mockHindi = true;
  expect(words().filter((w) => !/[\u0900-\u097F]/.test(w))).toEqual([]);
});

import type * as ReactModule from 'react';
import { act, screen } from '@testing-library/react-native';
import type * as ApiModule from '@/lib/api';
import { resetLocale, setLocaleOverride } from '@/lib/i18n';
import { estimate, issue, LATER, milestone, PID, project, summaryOf } from './fixtures';
import { ISSUE } from './issue-copy';
import { IssuesScreen } from './IssuesScreen';
import { JOB } from './job-copy';
import { MILESTONE } from './milestone-copy';
import { MilestonesScreen } from './MilestonesScreen';
import { flush, wrap } from './testing';

// The Milestones and snag pages in the Hindi draft. Every name and figure is a TEST FIXTURE.
const mockRequest = jest.fn<Promise<unknown>, [string]>();
jest.mock('@/lib/api', () => {
  const actual = jest.requireActual<typeof ApiModule>('@/lib/api');
  return { ...actual, api: { request: (path: string) => mockRequest(path) } };
});
jest.mock('@/lib/auth', () => ({
  ...jest.requireActual<object>('@/lib/auth'),
  useAuth: () => ({ state: { kind: 'signed_out' }, setMe: jest.fn() }),
  useSignedInName: () => null,
}));
jest.mock('expo-router', () => ({
  useFocusEffect: (cb: () => void | (() => void)) =>
    jest.requireActual<typeof ReactModule>('react').useEffect(cb, [cb]),
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true },
}));

const p = project({
  status: 'active',
  needs_me: [],
  accepted_estimate_version: 1,
  accepted_at: LATER,
  current_estimate: summaryOf(estimate({ status: 'accepted', decided_at: LATER })),
});

beforeEach(() => {
  mockRequest.mockImplementation((path) => {
    if (path === `/projects/${PID}`) return Promise.resolve(p);
    if (path === `/projects/${PID}/milestones`)
      return Promise.resolve({ data: [milestone({ status: 'submitted' })] });
    if (path.startsWith(`/projects/${PID}/issues`))
      return Promise.resolve({ data: [issue()], rooms: [], next_cursor: null });
    return Promise.reject(new Error(`unexpected ${path}`));
  });
});
afterEach(() => resetLocale());

/** Every string of a word set, functions called with TEST FIXTURE values. */
function strings(value: unknown, skip: readonly string[] = []): string[] {
  if (typeof value === 'string') return [value];
  if (typeof value === 'function') {
    const fn = value as (...a: unknown[]) => unknown;
    return strings(fn(2, 3, 'x'));
  }
  if (!value || typeof value !== 'object') return [];
  return Object.entries(value)
    .filter(([k]) => !skip.includes(k))
    .flatMap(([, v]) => strings(v));
}

/** The professional's builder, and the money note that waits for a legal check. */
const ENGLISH_STILL = [
  'agreedAmountNote',
  'sectionHelp',
  'edit',
  'remove',
  'save',
  'fieldTitle',
  'fieldTitleHint',
  'fieldTitleNeeded',
  'fieldDate',
  'fieldCondition',
  'fieldConditionHint',
  'fieldAmount',
  'fieldAmountHelp',
  'fieldAmountError',
  'datePast',
  'overTotal',
  'outOfOrder',
  'fixMilestones',
  'datePastSend',
  'listed',
];

it('every word of the three sets is Hindi, but for the ones named', async () => {
  await setLocaleOverride('hi');
  const all = [
    ...strings(MILESTONE, ENGLISH_STILL),
    ...strings(ISSUE, ['severityLabel']),
    ...(['minor', 'major', 'critical'] as const).map((s) => ISSUE.severityLabel(s)),
    ...strings(JOB, ['movedFrom']),
    JOB.movedFrom('2026-12-12', '2027-01-03', 'x'),
    JOB.movedFrom('2026-12-12', '2027-01-03', null),
  ];
  expect(all.length).toBeGreaterThan(250);
  expect(all.filter((w) => !/[\u0900-\u097F]/.test(w))).toEqual([]);
  expect(all.filter((w) => w.includes('—') || /गारंटी|भुगतान हो गया|सुरक्षित/.test(w))).toEqual([]);
});

it('the Milestones page reads in Hindi, and in English when the choice is cleared', async () => {
  await act(() => setLocaleOverride('hi'));
  wrap(<MilestonesScreen id={PID} />);
  await flush();
  for (const words of ['तय कुल रकम', 'आपके इंतज़ार में', 'दिक्कत दर्ज करें', 'पुष्टि करें'])
    expect(screen.getByText(words)).toBeTruthy();
  await act(() => setLocaleOverride(null));
  for (const words of ['Agreed total', 'Waiting for you', 'Raise an issue', 'Confirm'])
    expect(screen.getByText(words)).toBeTruthy();
});

it('the snag list reads in Hindi', async () => {
  await act(() => setLocaleOverride('hi'));
  wrap(<IssuesScreen id={PID} />);
  await flush();
  for (const words of ['कमी जोड़ें', 'खुली', 'देर हो चुकी', 'सुलझी हुई'])
    expect(screen.getByText(words)).toBeTruthy();
});

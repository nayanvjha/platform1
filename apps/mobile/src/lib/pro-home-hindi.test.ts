import {
  HOME_NEXT_STEP_IDS,
  JOURNEY_STAGE_KEYS,
  JourneyStageState,
  PIPELINE_STAGES,
  evaluateBadges,
  profileMinimum,
  type BadgeFacts,
} from '@tatva/contracts';
import { verificationBannerCopy } from '@/components/verification/VerificationBanner';
import { P10_COPY, greeting, homeChecklist } from './dashboard';
import { setLocaleOverride } from './i18n';
import { countWords, factWords, stageName, stateWord } from './journey-words';
import { needWords } from './pro-completeness';
import { stageSummary } from './pro-pipeline';
import { MISSING_ORDER } from './professional';
import { SPINE_COPY } from './project-spine';
import { SHORTLIST_COPY } from './shortlist';
import { orServer, t } from './t';
import { badgeWords } from './trust-badges';

// QA-07 AC-7: no English is left on either Home once Hindi is chosen; English is as it was.
const HINDI = /[\u0900-\u097F]/;
const none: BadgeFacts = {
  verified: false,
  coaChecked: false,
  replySample: 0,
  medianFirstReplyS: null,
  jobs: 0,
  reviewCount: 0,
  reviewAverage: null,
  completeDays: null,
};
const some: BadgeFacts = {
  ...none,
  replySample: 12,
  medianFirstReplyS: 6 * 3600,
  jobs: 3,
  reviewCount: 7,
  reviewAverage: 4.2,
  completeDays: 9,
};
const needs = profileMinimum({
  headline: null,
  bio: null,
  serviceAreas: 0,
  budgetBands: 0,
  languages: 0,
  hasCoverOrLogo: false,
  bestProjectPhotos: 0,
});
const counts = Object.fromEntries(PIPELINE_STAGES.map((s) => [s, 1])) as Parameters<
  typeof stageSummary
>[0]['counts'];
const badge = (f: BadgeFacts, code: string) =>
  badgeWords(evaluateBadges(f).find((b) => b.code === code)!);

const everyLine = () => [
  ...Object.values(P10_COPY),
  ...homeChecklist(MISSING_ORDER, { cover_file_id: null }).map((r) => r.label),
  ...needs.map(needWords),
  ...[none, some].flatMap((f) => evaluateBadges(f).flatMap((b) => Object.values(badgeWords(b)))),
  ...(['not_started', 'draft', 'pending'] as const).flatMap((state) => {
    const c = verificationBannerCopy({ state });
    return [c.title, c.message, c.action];
  }),
  ...stageSummary({ counts }).split(', '),
  greeting('Meera', new Date('2026-12-30T04:00:00Z')),
];

afterEach(() => setLocaleOverride(null));

it('every line of the professional Home has Hindi', async () => {
  await setLocaleOverride('hi');
  expect(everyLine().filter((l) => !HINDI.test(l))).toEqual([]);
});

it('the numbers behind a badge are the ones the server sent', async () => {
  await setLocaleOverride('hi');
  expect(badge(some, 'well_reviewed').how).toBe('10 में से 7 रिव्यू, औसत 4.2 (4.5 चाहिए)।');
  expect(badge(some, 'responds_quickly').how).toBe(
    '10 में से 12 जवाब, आम तौर पर 6 घंटे में (4 घंटे या कम चाहिए)।',
  );
  expect(badge(some, 'jobs_on_tatva').label).toBe('Tatva पर काम: 3');
  expect(badge(some, 'complete_profile').how).toBe('30 में से 9 दिन पूरे।');
  expect(badge(none, 'well_reviewed').how).toContain('अभी नहीं');
});

it('every next step of the homeowner Home has Hindi', async () => {
  await setLocaleOverride('hi');
  for (const id of HOME_NEXT_STEP_IDS)
    for (const part of ['title', 'line', 'go'] as const)
      expect(orServer('English', () => t(`home.step.${id}.${part}`))).toMatch(HINDI);
});

// Every shape `project-journey.rules.ts` on the server writes, one and many.
const COUNTS = [
  '1 saved idea',
  '5 saved ideas',
  '1 board',
  '67% complete',
  '3 concepts',
  '2 chosen',
  '1 plan',
  '2 rooms with no size yet',
  '3 shortlisted',
  '1 enquiry',
  '4 enquiries',
  '1 job',
  '1 received',
  '1 accepted',
  '2 of 6 milestones confirmed',
];
const projectLines = () => [
  ...JOURNEY_STAGE_KEYS.map(stageName),
  ...JourneyStageState.options.map(stateWord),
  ...COUNTS.map(countWords),
  SPINE_COPY.projects,
  SPINE_COPY.newProject,
  SPINE_COPY.emptyProjects,
  SPINE_COPY.projectMenu('Asha'),
  SHORTLIST_COPY.title,
  SHORTLIST_COPY.empty,
  t('states.error.again'),
  factWords('Quote version 1 accepted'),
];

it("a project's steps, counts and the Projects tab have Hindi, with the same numbers", async () => {
  expect(COUNTS.map(countWords)).toEqual(COUNTS);
  expect(projectLines().filter((l) => HINDI.test(l))).toEqual([]);
  await setLocaleOverride('hi');
  expect(projectLines().filter((l) => !HINDI.test(l))).toEqual([]);
  for (const line of COUNTS)
    expect((countWords(line).match(/\d+/g) ?? []).sort()).toEqual(line.match(/\d+/g)!.sort());
  expect(factWords('Teak, honey finish')).toBe('Teak, honey finish');
  expect(countWords('something new')).toBe('something new');
});

it('in English the server speaks for itself', () => {
  expect(everyLine().filter((l) => HINDI.test(l))).toEqual([]);
  for (const f of [none, some])
    for (const b of evaluateBadges(f))
      expect(badgeWords(b)).toEqual({ label: b.label, how: b.how });
  expect(needs.map(needWords)).toEqual(needs.map((n) => n.label));
  expect(orServer('A new line', () => 'x')).toBe('A new line');
});

import { bandOfPaise, overBudgetBand, weeklyUpdateLine } from '@tatva/contracts';
import { describe, expect, it } from 'vitest';
import { checklistShows } from '../project-record/job-start.service';
import { journeyStages, type JourneyFacts, type SeatFacts } from './project-journey.rules';

/** INT-07 AC-1: each stage's state from counted records, two fixtures a stage. */
const ID = '11111111-1111-4111-8111-111111111111';
const seat: SeatFacts = {
  received: 0,
  accepted: 0,
  quoteJobId: null,
  startedJobId: null,
  closed: false,
  waiting: false,
  milestones: 0,
  confirmed: 0,
};
const empty: JourneyFacts = {
  projectId: ID,
  saves: 0,
  boards: 0,
  brief: { rooms: false, budget: false, place: false },
  concepts: 0,
  chosenConcepts: 0,
  plans: 0,
  planId: null,
  rooms: null,
  shortlist: 0,
  enquiries: 0,
  jobs: 0,
  seat,
  skipped: new Set(),
};
const stateOf = (f: Partial<JourneyFacts>, key: string) =>
  journeyStages({ ...empty, ...f }, 'owner').find((s) => s.key === key)!.state;
const current = (f: Partial<JourneyFacts>) =>
  journeyStages({ ...empty, ...f }, 'owner').find((s) => s.state === 'current')?.key;

describe('journey stages (INT-07 FR-2)', () => {
  it.each([
    ['ideas', { saves: 5 }, 'done'],
    ['ideas', { saves: 4 }, 'current'],
    ['brief', { brief: { rooms: true, budget: true, place: true } }, 'done'],
    ['brief', { brief: { rooms: true, budget: true, place: false } }, 'todo'],
    ['concept', { concepts: 2, chosenConcepts: 1 }, 'done'],
    // A concept that exists but that nobody chose is not done.
    ['concept', { concepts: 2 }, 'todo'],
    ['plan', { plans: 1, planId: ID, rooms: { total: 3, unsized: 0 } }, 'done'],
    ['plan', { plans: 1, planId: ID, rooms: { total: 3, unsized: 1 } }, 'todo'],
    ['professional', { enquiries: 1 }, 'done'],
    // Saving someone to the shortlist is not yet asking them.
    ['professional', { shortlist: 3 }, 'todo'],
    ['quote', { seat: { ...seat, received: 2, accepted: 1 } }, 'done'],
    ['quote', { seat: { ...seat, received: 2, waiting: true } }, 'current'],
    ['job', { seat: { ...seat, startedJobId: ID, closed: true } }, 'done'],
    [
      'job',
      { seat: { ...seat, startedJobId: ID, milestones: 4, confirmed: 4 } },
      'current', // Every milestone confirmed is not a closed job.
    ],
  ] as [string, Partial<JourneyFacts>, string][])('%s with %j is %s', (key, facts, state) => {
    expect(stateOf(facts, key)).toBe(state);
  });

  it('has one current stage, and passes over one marked "Not needed"', () => {
    expect(current({})).toBe('ideas');
    expect(current({ saves: 5 })).toBe('brief');
    const skipped = new Set(['brief', 'concept'] as const);
    expect(current({ saves: 5, skipped })).toBe('plan');
    expect(stateOf({ saves: 5, skipped }, 'brief')).toBe('skipped');
    // Doing it anyway counts: done wins over "Not needed".
    expect(stateOf({ chosenConcepts: 1, skipped }, 'concept')).toBe('done');
  });

  it('a viewer sees counts and no links; a member with no seat never hears of a quote', () => {
    const facts = { ...empty, saves: 5, seat: null };
    const viewer = journeyStages(facts, 'viewer');
    expect(viewer.map((s) => s.key)).toEqual(['ideas', 'brief', 'concept', 'plan', 'professional']);
    expect(viewer.every((s) => s.link === null)).toBe(true);
    expect(viewer[0]!.counts).toEqual(['5 saved ideas']);
  });

  it('a professional sees their own quote and job only', () => {
    const stages = journeyStages(
      { ...empty, saves: 9, seat: { ...seat, received: 1, quoteJobId: ID, waiting: true } },
      'professional',
    );
    expect(stages.map((s) => s.key)).toEqual(['quote', 'job']);
    expect(JSON.stringify(stages)).not.toContain('idea');
  });
});

describe('budget band against a quote (INT-07 AC-6)', () => {
  const lakh = 1_00_000_00;
  it('is over only above 20% past the top of the band', () => {
    expect(overBudgetBand(18 * lakh, '5_to_15l')).toBe(false);
    expect(overBudgetBand(18 * lakh + 1, '5_to_15l')).toBe(true);
    expect(overBudgetBand(6 * lakh, 'under_5l')).toBe(false);
    expect(overBudgetBand(6 * lakh + 1, 'under_5l')).toBe(true);
    expect(overBudgetBand(48 * lakh + 1, '15_to_40l')).toBe(true);
    expect(overBudgetBand(900 * lakh, '40l_plus')).toBe(false);
    expect(overBudgetBand(900 * lakh, null)).toBe(false);
    expect(bandOfPaise(15 * lakh)).toBe('5_to_15l');
    expect(bandOfPaise(15 * lakh + 1)).toBe('15_to_40l');
  });
});

describe('the start checklist and the weekly line (INT-06)', () => {
  it('stays away 7 days, then returns only while something is open', () => {
    const at = new Date('2026-12-01T00:00:00Z');
    const later = (days: number) => new Date(at.getTime() + days * 86_400_000);
    expect(checklistShows(null, false, at)).toBe(true);
    expect(checklistShows(at, false, later(6.9))).toBe(false);
    expect(checklistShows(at, false, later(7))).toBe(true);
    expect(checklistShows(at, true, later(30))).toBe(false);
  });

  it('counts in words', () => {
    expect(weeklyUpdateLine(2, 6, 1)).toBe('2 of 6 milestones confirmed; 1 issue open');
    expect(weeklyUpdateLine(0, 1, 0)).toBe('0 of 1 milestone confirmed; no issues open');
    expect(weeklyUpdateLine(0, 0, 2)).toBe('No milestones agreed; 2 issues open');
  });
});

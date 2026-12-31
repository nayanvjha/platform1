import { describe, expect, it } from 'vitest';
import { chooseNextStep, NEXT_STEP_RULES, type NextStepFacts } from './next-step.rules';

const P = '11111111-1111-4111-8111-111111111111';
const J = '22222222-2222-4222-8222-222222222222';
const base: NextStepFacts = {
  projectId: P,
  hasBrief: false,
  saves: 0,
  hasConcept: false,
  jobs: 0,
  startedJobId: null,
  quoteJobId: null,
};
const pick = (f: Partial<NextStepFacts>, hidden: string[] = []) =>
  chooseNextStep({ ...base, ...f }, new Set(hidden));

describe('Home next step rule table (UX-04 FR-2)', () => {
  it('no brief: add your room and budget', () => {
    expect(pick({})?.id).toBe('add_brief');
    expect(pick({})?.title).toBe('Add your room and budget');
  });
  it('a brief with no ideas: find ideas for this room, carrying the project', () => {
    const s = pick({ hasBrief: true })!;
    expect(s.id).toBe('find_ideas');
    expect(s.action.route).toContain(`project=${P}`);
  });
  it('five or more saves and no concept: create a Tatva AI concept', () => {
    expect(pick({ hasBrief: true, saves: 4 })?.id).toBe('find_ideas');
    expect(pick({ hasBrief: true, saves: 5 })?.id).toBe('create_concept');
    expect(pick({ hasBrief: true, saves: 5 })?.title).toBe('Create a Tatva AI concept');
  });
  it('a concept and nobody contacted: find professionals for this look', () => {
    expect(pick({ hasBrief: true, saves: 6, hasConcept: true })?.id).toBe('find_professionals');
  });
  it('a quote waiting: compare quotes; a started job: see progress (furthest stage wins)', () => {
    const q = pick({ hasConcept: true, jobs: 1, quoteJobId: J })!;
    expect(q.id).toBe('compare_quotes');
    expect(q.action.route).toBe(`/projects/${J}`);
    expect(pick({ hasConcept: true, jobs: 1, quoteJobId: J, startedJobId: J })?.id).toBe(
      'see_progress',
    );
  });
  it('a quote waiting on another job comes before the work under way; "Not now" gives that back', () => {
    const both = { hasConcept: true, jobs: 2, startedJobId: J, quoteJobId: P };
    expect(pick(both)?.id).toBe('compare_quotes');
    expect(pick(both)?.action.route).toBe(`/projects/${P}`);
    expect(pick(both, ['compare_quotes'])?.id).toBe('see_progress');
  });
  it('a concept and a professional contacted but no quote: check your messages', () => {
    expect(pick({ hasBrief: true, hasConcept: true, jobs: 1 })?.id).toBe('check_messages');
  });
  it('"Not now" skips that step and shows the next lower one, then null when none are left', () => {
    expect(pick({ hasBrief: true, saves: 5 }, ['create_concept'])?.id).toBe('find_ideas');
    expect(pick({ hasBrief: true, saves: 5 }, ['create_concept', 'find_ideas'])).toBeNull();
  });
  it('every step names its source and never the assistant', () => {
    for (const r of NEXT_STEP_RULES) {
      const s = r.build({ ...base, startedJobId: J, quoteJobId: J });
      expect(JSON.stringify(s)).not.toMatch(/\bAI\b(?<!Tatva AI)/);
      expect(JSON.stringify(s)).not.toContain('—');
    }
    expect(pick({})?.reason).toBe('Suggested by your project');
  });
});

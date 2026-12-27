import type { HomeNextStep, HomeNextStepId } from '@tatva/contracts';
import { describe, expect, it } from 'vitest';
import { nextStepWebHref } from './next-step-web';

const PID = '00000000-0000-4000-8000-0000000000a1';
const JOB = '00000000-0000-4000-8000-0000000000c1';
const ALL = { ideas: true, canvas: true, design: true };
const step = (id: HomeNextStepId, route: string): HomeNextStep => ({
  id,
  title: '',
  line: '',
  action: { label: '', route },
  reason: 'Suggested by your project',
});

describe('where a next step opens on the web', () => {
  it('opens a job on its own page, not the phone address', () => {
    for (const id of ['see_progress', 'compare_quotes'] as const)
      expect(nextStepWebHref(step(id, `/projects/${JOB}`), PID, ALL)).toBe(
        `/projects/${PID}/jobs/${JOB}`,
      );
    expect(nextStepWebHref(step('see_progress', '/elsewhere'), PID, ALL)).toBeNull();
  });
  it('links only to tools that are on', () => {
    const none = { ideas: false, canvas: false, design: false };
    const ideas = step('find_ideas', '/canvas');
    expect(nextStepWebHref(ideas, PID, ALL)).toBe('/ideas');
    expect(nextStepWebHref(ideas, PID, { ...none, canvas: true })).toBe(`/canvas?project=${PID}`);
    expect(nextStepWebHref(ideas, PID, none)).toBeNull();
    expect(nextStepWebHref(step('create_concept', '/ai'), PID, ALL)).toBe('/studio/ai');
    // AI-01 FR-1: the guided flow, already filed in this project.
    expect(nextStepWebHref(step('create_concept', '/ai'), PID, { ...ALL, designer: true })).toBe(
      `/studio/ai/designer?project=${PID}`,
    );
    expect(nextStepWebHref(step('create_concept', '/ai'), PID, none)).toBeNull();
  });
  it('opens messages in the inbox, and has no web page for the brief', () => {
    expect(nextStepWebHref(step('add_brief', `/home-projects/${PID}`), PID, ALL)).toBeNull();
    expect(nextStepWebHref(step('check_messages', '/messages'), PID, ALL)).toBe('/inbox');
  });
});

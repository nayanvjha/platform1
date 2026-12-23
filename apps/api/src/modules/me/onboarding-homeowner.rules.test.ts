import { describe, expect, it } from 'vitest';
import { OnboardingHomeownerRequest, ProjectContext, ProjectRequestBrief } from '@tatva/contracts';
import { readRequestBrief } from '../home-projects/project-context.service';
import { answersFrom, briefChange } from './onboarding-homeowner.rules';

/** UX-05: the answers kept on the project. TEST FIXTURES only. */
describe('onboarding answers', () => {
  it('takes the intent alone', () => {
    expect(briefChange({ intent: 'just_looking' })).toEqual({ set: {}, clear: [] });
  });

  it('writes the names and values HZ-09 reads', () => {
    const { set } = briefChange({
      intent: 'redesign',
      room: 'kitchen',
      budget_band: '5_to_15l',
      pincode: '122011',
      city: 'Gurugram',
    });
    expect(set).toEqual({
      room_focus: 'kitchen',
      budget_band: '5_to_15l',
      pincode: '122011',
      city: 'Gurugram',
    });
    expect(ProjectRequestBrief.parse(set)).toEqual({
      room_focus: 'kitchen',
      budget_band: '5_to_15l',
      pincode: '122011',
    });
  });

  it('keeps "Whole home" out of room_focus, which would make HZ-09 drop the whole column', () => {
    const change = briefChange({ intent: 'plan', room: 'whole_home' });
    expect(change).toEqual({ set: { whole_home: true }, clear: ['room_focus'] });
    expect(ProjectRequestBrief.safeParse(change.set).success).toBe(true);
  });

  it('clears only its own keys on null', () => {
    const { clear } = briefChange({
      intent: 'plan',
      city: null,
      pincode: null,
      room: null,
      budget_band: null,
    });
    expect(clear.sort()).toEqual(
      ['budget_band', 'city', 'pincode', 'room_focus', 'whole_home'].sort(),
    );
  });

  it('refuses a bad pincode, an unknown intent and unknown fields', () => {
    for (const bad of [
      { intent: 'redesign', pincode: '012345' },
      { intent: 'redesign', pincode: '1220' },
      { intent: 'sell' },
      { intent: 'redesign', budget_band: 'not_sure' },
      { intent: 'redesign', interests: [] },
    ])
      expect(OnboardingHomeownerRequest.safeParse(bad).success).toBe(false);
  });

  it('reads the answers back for editing', () => {
    expect(answersFrom(null)).toEqual({ city: null, pincode: null, room: null, budget_band: null });
    expect(answersFrom({ whole_home: true, city: 'Pune', timeline: 'exploring' })).toEqual({
      city: 'Pune',
      pincode: null,
      room: 'whole_home',
      budget_band: null,
    });
  });

  it('gives the project context HZ-09 fields and the city apart', () => {
    const stored = { room_focus: 'living', city: 'Pune', whole_home: true };
    expect(readRequestBrief(stored)).toEqual({ room_focus: 'living' });
    expect(answersFrom(stored).city).toBe('Pune');
  });
});

// `packages/contracts/src/project-context.ts` is the same file on main, so this is the schema an
// installed app holds.
describe('the project context an app built from main reads', () => {
  it('accepts the city and drops the two keys it does not know', () => {
    const { set } = briefChange({
      intent: 'plan',
      room: 'whole_home',
      city: 'Pune',
      budget_band: '5_to_15l',
    });
    expect(set).toMatchObject({ city: 'Pune', whole_home: true });
    const requestBrief = readRequestBrief(set);
    const { city } = answersFrom(set);
    expect(requestBrief).toEqual({ budget_band: '5_to_15l' });
    const sent = {
      context_version: 1,
      project: { kind: 'project' },
      place: { city },
      request_brief: requestBrief,
    };
    expect(ProjectContext.parse(sent)).toEqual(sent);
    // Even sent whole, the stored object is read, not refused.
    expect(ProjectContext.parse({ ...sent, request_brief: set }).request_brief).toEqual(
      requestBrief,
    );
  });
});

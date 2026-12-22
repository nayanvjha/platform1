import { describe, expect, it } from 'vitest';
import { consultationPrefill, ProjectContext, ProjectContextQuery } from './project-context';

const PID = '11111111-1111-4111-8111-111111111111';

describe('ProjectContext (INT-01)', () => {
  it('accepts a context that knows only the project', () => {
    const c = { context_version: 1, project: { id: PID, name: 'My home', kind: 'project' } };
    expect(ProjectContext.parse(c)).toEqual(c);
  });

  it('ignores a field a later server adds, at every level', () => {
    const c = ProjectContext.parse({
      context_version: 1,
      project: { id: PID, name: 'My home', kind: 'project', colour: 'x' },
      request_brief: { room_focus: 'kitchen', intent: 'later' },
      mood: 'later',
    });
    expect(c).toEqual({
      context_version: 1,
      project: { id: PID, name: 'My home', kind: 'project' },
      request_brief: { room_focus: 'kitchen' },
    });
  });

  it('a pincode area is three digits, never the whole pincode', () => {
    const at = (pincode_area: string) =>
      ProjectContext.safeParse({
        context_version: 1,
        project: { kind: 'project' },
        place: { pincode_area },
      }).success;
    expect(at('452')).toBe(true);
    expect(at('452001')).toBe(false);
  });

  it('reads as the member by default and knows no professional audience', () => {
    expect(ProjectContextQuery.parse({})).toEqual({ for: 'self' });
    expect(ProjectContextQuery.safeParse({ for: 'professional' }).success).toBe(false);
  });
});

describe('consultationPrefill (HZ-09 FR-2)', () => {
  const base = { context_version: 1 as const, project: { kind: 'project' as const } };
  const room = (type: 'kitchen' | 'bedroom', area_sqft?: number) => ({
    name: type,
    type,
    ...(area_sqft ? { area_sqft } : {}),
    evidence: 'project_provided' as const,
  });
  const kept = {
    room_focus: 'kitchen' as const,
    area_sqft: 120,
    budget_band: '5_to_15l' as const,
    timeline: 'exploring' as const,
    pincode: '122011',
  };

  it('gives every kept answer, and nothing for a project that holds none', () => {
    const { room_focus: _r, ...rest } = kept;
    expect(consultationPrefill({ ...base, request_brief: kept })).toEqual({
      room_type: 'kitchen',
      ...rest,
    });
    expect(consultationPrefill(base)).toEqual({});
  });

  it('never gives the area of one room to another', () => {
    const c = { ...base, request_brief: kept, rooms: [room('kitchen'), room('bedroom', 140)] };
    expect(consultationPrefill(c, 'bedroom').area_sqft).toBe(140);
    expect(consultationPrefill(c, 'study').area_sqft).toBeUndefined();
  });

  it('takes the room from the plan only when it has one, and no area when two match', () => {
    expect(consultationPrefill({ ...base, rooms: [room('kitchen', 90)] })).toEqual({
      room_type: 'kitchen',
      area_sqft: 90,
    });
    const two = { ...base, rooms: [room('bedroom', 140), room('bedroom', 110)] };
    expect(consultationPrefill(two)).toEqual({});
    expect(consultationPrefill(two, 'bedroom').area_sqft).toBeUndefined();
  });
});

import type { ConsultationCreate } from '@tatva/contracts';
import { ConsultationCreate as Schema } from '@tatva/contracts';
import { describe, expect, it } from 'vitest';
import { projectFacts, requestText, responseText, windowsIssue } from './consultation-rules';

const base: ConsultationCreate = Schema.parse({
  professional_id: '11111111-1111-4111-8111-111111111111',
  room_type: 'kitchen',
  area_sqft: 120,
  budget_band: '5_to_15l',
  timeline: 'within_1_month',
  pincode: '122011',
  mode: 'video_call',
  windows: [{ date: '2026-12-22', part: 'morning' }],
  message: 'We want an L-shaped kitchen.',
  client_msg_id: '22222222-2222-4222-8222-222222222222',
});

describe('windowsIssue', () => {
  it('accepts days from today to 90 days ahead and refuses the rest', () => {
    expect(windowsIssue(base.windows, '2026-12-19')).toBeNull();
    expect(windowsIssue([{ date: '2026-12-18', part: 'morning' }], '2026-12-19')).toBe(
      'window_in_the_past',
    );
    expect(windowsIssue([{ date: '2027-04-01', part: 'morning' }], '2026-12-19')).toBe(
      'window_too_far',
    );
    expect(
      windowsIssue(
        [
          { date: '2026-12-22', part: 'morning' },
          { date: '2026-12-22', part: 'morning' },
        ],
        '2026-12-19',
      ),
    ).toBe('window_repeated');
  });
});

describe('contract', () => {
  it('refuses a bad band, a bad pincode, four windows and a long message', () => {
    expect(Schema.safeParse({ ...base, budget_band: 'rich' }).success).toBe(false);
    expect(Schema.safeParse({ ...base, pincode: '012345' }).success).toBe(false);
    expect(Schema.safeParse({ ...base, windows: Array(4).fill(base.windows[0]) }).success).toBe(
      false,
    );
    expect(Schema.safeParse({ ...base, message: 'x'.repeat(501) }).success).toBe(false);
  });
  it('needs the project for a concept or an update, and at most five different concepts', () => {
    const project = { home_project_id: '33333333-3333-4333-8333-333333333333' };
    const v = (n: number) => `44444444-4444-4444-8444-44444444444${n}`;
    expect(Schema.safeParse({ ...base, update_project: true }).success).toBe(false);
    expect(Schema.safeParse({ ...base, concept_version_ids: [v(1)] }).success).toBe(false);
    const ok = { ...base, ...project, update_project: true };
    expect(Schema.safeParse({ ...ok, concept_version_ids: [v(1)] }).success).toBe(true);
    expect(Schema.safeParse({ ...ok, concept_version_ids: [v(1), v(1)] }).success).toBe(false);
    expect(
      Schema.safeParse({ ...ok, concept_version_ids: [1, 2, 3, 4, 5, 6].map(v) }).success,
    ).toBe(false);
  });
});

describe('projectFacts', () => {
  it('keeps the answers about the project, never the message, the times or an empty field', () => {
    expect(projectFacts(base)).toEqual({
      room_focus: 'kitchen',
      budget_band: '5_to_15l',
      timeline: 'within_1_month',
      area_sqft: 120,
      pincode: '122011',
    });
    const { area_sqft: _a, pincode: _p, ...less } = base;
    expect(Object.keys(projectFacts(less))).toEqual(['room_focus', 'budget_band', 'timeline']);
  });
});

describe('requestText', () => {
  it('writes the facts in plain words, then the member message', () => {
    const t = requestText(base, 'Sector 56');
    expect(t).toContain('Consultation request: kitchen, about 120 sq ft.');
    expect(t).toContain('Budget 5 to 15 lakh rupees. Timeline: within 1 month.');
    expect(t).toContain('Area: Sector 56. Pincode: 122011.');
    expect(t).toContain('Preferred: video call.');
    expect(t).toMatch(/22 Dec.*morning/);
    expect(t.endsWith('We want an L-shaped kitchen.')).toBe(true);
    expect(t.length).toBeGreaterThan(40);
  });
  it('names the room as the form does', () => {
    const first = (room_type: ConsultationCreate['room_type']) =>
      requestText({ ...base, room_type, area_sqft: undefined }, null).split('\n')[0];
    expect(first('living')).toBe('Consultation request: living room.');
    expect(first('pooja')).toBe('Consultation request: pooja room.');
    expect(first('master_bedroom')).toBe('Consultation request: master bedroom.');
    expect(first('other')).toBe('Consultation request: whole home, or other.');
  });
  it('replies in words', () => {
    expect(responseText('accept', base.windows[0]!)).toMatch(
      /^I can do .*morning\. That time is agreed\.$/,
    );
    expect(responseText('propose', base.windows[0]!)).toMatch(/Could we do/);
  });
});

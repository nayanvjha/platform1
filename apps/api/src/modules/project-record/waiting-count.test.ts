import { describe, expect, it } from 'vitest';
import {
  jobSideOf,
  toProject,
  toProjectSummary,
  waitingCountOf,
  type ProjectRow,
  type SummaryRow,
  type WaitingCountRow,
} from './project-record.views';

/**
 * 104 V1 (option 1): the two pure pieces the jobs list and `toProject` share, so the project hub's
 * badge and the job's own badge cannot drift.
 *
 * `jobSideOf` is the privacy-bearing half. `GET /home-projects/{id}/jobs` is reachable by every
 * member who passes `view` in the project CAN table, which includes `professional`, `editor`,
 * `commenter` and `viewer`, and only two of those people are party to any one job. A resolver that
 * answered "homeowner or professional" would hand a viewer the professional's count.
 */

const HO = '11111111-1111-4111-8111-111111111111';
const PRO = '22222222-2222-4222-8222-222222222222';
const OTHER = '33333333-3333-4333-8333-333333333333';

const row = (over: Partial<WaitingCountRow> = {}): WaitingCountRow => ({
  status: 'active',
  blocked: false,
  accepted_estimate_version: 1,
  has_sent: true,
  submitted_milestones: 0,
  fixed_for_ho: 0,
  fixed_for_pro: 0,
  ...over,
});

describe('jobSideOf: the viewer is party to the job, or they are not', () => {
  it('names the homeowner and the professional from the ids on the row', () => {
    const r = { homeowner_user_id: HO, pro_user_id: PRO };
    expect(jobSideOf(r, HO)).toBe('homeowner');
    expect(jobSideOf(r, PRO)).toBe('professional');
  });

  it('gives null for a member who is party to neither side, not "professional"', () => {
    expect(jobSideOf({ homeowner_user_id: HO, pro_user_id: PRO }, OTHER)).toBeNull();
  });

  it('prefers homeowner when one person is somehow both', () => {
    expect(jobSideOf({ homeowner_user_id: HO, pro_user_id: HO }, HO)).toBe('homeowner');
  });
});

describe('waitingCountOf: what waits on this side', () => {
  it('counts the homeowner estimate need, submitted milestones and the snags they raised', () => {
    const count = waitingCountOf(
      row({ accepted_estimate_version: null, submitted_milestones: 2, fixed_for_ho: 1 }),
      'homeowner',
    );
    // review_estimate (1) + two milestones to confirm + one fixed snag they raised.
    expect(count).toBe(4);
  });

  it('counts only the snags the professional raised, not the homeowner-side work', () => {
    const count = waitingCountOf(
      row({ submitted_milestones: 2, fixed_for_ho: 3, fixed_for_pro: 1 }),
      'professional',
    );
    expect(count).toBe(1);
  });

  it('gives the two sides different numbers for the same job', () => {
    const r = row({
      accepted_estimate_version: null,
      submitted_milestones: 1,
      fixed_for_ho: 1,
      fixed_for_pro: 2,
    });
    expect(waitingCountOf(r, 'homeowner')).toBe(3);
    expect(waitingCountOf(r, 'professional')).toBe(2);
  });

  it('counts a handover for the homeowner once every line is checked, and for nobody else', () => {
    const asked = { status: 'handover' as const, handover_ready: true };
    expect(waitingCountOf(row(asked), 'homeowner')).toBe(1);
    expect(waitingCountOf(row(asked), 'professional')).toBe(0);
    expect(waitingCountOf(row({ ...asked, handover_ready: false }), 'homeowner')).toBe(0);
    expect(waitingCountOf(row({ ...asked, blocked: true }), 'homeowner')).toBe(0);
  });

  it('is zero while the job is frozen by a block, and zero once it is closed or cancelled', () => {
    const busy = { submitted_milestones: 5, fixed_for_ho: 5, fixed_for_pro: 5 };
    expect(waitingCountOf(row({ ...busy, blocked: true }), 'homeowner')).toBe(0);
    expect(waitingCountOf(row({ ...busy, status: 'closed' }), 'homeowner')).toBe(0);
    expect(waitingCountOf(row({ ...busy, status: 'cancelled' }), 'professional')).toBe(0);
  });

  it('counts send_estimate for the professional on a proposed job with nothing sent', () => {
    expect(
      waitingCountOf(
        row({ status: 'proposed', has_sent: false, accepted_estimate_version: null }),
        'professional',
      ),
    ).toBe(1);
    // Nothing waits on the homeowner before anything is sent.
    expect(
      waitingCountOf(
        row({ status: 'proposed', has_sent: false, accepted_estimate_version: null }),
        'homeowner',
      ),
    ).toBe(0);
  });

  it('reads the counts when Postgres hands them back as strings', () => {
    expect(
      waitingCountOf(
        row({ accepted_estimate_version: null, submitted_milestones: '2', fixed_for_ho: '3' }),
        'homeowner',
      ),
    ).toBe(6);
  });

  it('treats an absent count as nothing, so an older query shape cannot inflate the badge', () => {
    const bare: WaitingCountRow = {
      status: 'active',
      blocked: false,
      accepted_estimate_version: 1,
      has_sent: true,
    };
    // The estimate need still counts: a newer version is sent over an agreed one, so the homeowner
    // owes a review_change. What an absent count must not do is add anything of its own.
    expect(waitingCountOf(bare, 'homeowner')).toBe(1);
    expect(waitingCountOf(bare, 'professional')).toBe(0);
  });
});

/**
 * The shared formula is only shared if `toProject` really calls it. Covering `waitingCountOf` alone
 * would pass with `toProject` holding a copy, or a constant, which is the R-06 mistake: a test of
 * the piece rather than of the wiring.
 */
describe('toProject reports the same count as the shared formula', () => {
  const projectRow = (over: Partial<ProjectRow> = {}): ProjectRow =>
    ({
      id: '0000000b-0000-4000-8000-00000000000b',
      conversation_id: '0000000c-0000-4000-8000-00000000000c',
      conversation_status: 'open',
      homeowner_user_id: HO,
      professional_id: '0000000d-0000-4000-8000-00000000000d',
      pro_user_id: PRO,
      professional_name: 'Meera Nair',
      title: 'Kitchen',
      status: 'active',
      design_project_id: null,
      design_version: null,
      board_id: null,
      accepted_estimate_version: null,
      accepted_total_paise: null,
      accepted_at: null,
      closed_at: null,
      cancelled_at: null,
      cancel_reason: null,
      cancel_code: null,
      created_at: '2026-12-14T05:00:00.000Z',
      updated_at: '2026-12-14T05:00:00.000Z',
      ho_name: 'Priya Kapoor',
      ho_status: 'active',
      pro_display_name: 'Meera Nair',
      pro_business_name: 'Nair Interiors',
      pro_deleted: false,
      pro_user_status: 'active',
      blocked: false,
      home_project_name: 'Rao residence',
      submitted_milestones: 1,
      fixed_for_ho: 1,
      fixed_for_pro: 2,
      ...over,
    }) as unknown as ProjectRow;

  const sent = [{ status: 'sent', version: 1, total_paise: 100_000, lines: [] }];
  const estimates = sent as unknown as Parameters<typeof toProject>[2];

  it('matches the formula for the homeowner', () => {
    const row = projectRow();
    const expected = waitingCountOf({ ...row, has_sent: true }, 'homeowner');
    expect(expected).toBe(3);
    expect(toProject(row, HO, estimates).waiting_count).toBe(expected);
  });

  it('matches the formula for the professional', () => {
    const row = projectRow();
    const expected = waitingCountOf({ ...row, has_sent: true }, 'professional');
    expect(expected).toBe(2);
    expect(toProject(row, PRO, estimates).waiting_count).toBe(expected);
  });

  it('still withholds the home project name from the professional side (DEV-04)', () => {
    const row = projectRow();
    expect(toProject(row, HO, estimates).home_project_name).toBe('Rao residence');
    expect(toProject(row, PRO, estimates).home_project_name).toBeNull();
  });

  it('lists an accepted job at its agreed total, and a newer version at its own', () => {
    const listed = (over: Partial<SummaryRow>) =>
      toProjectSummary(
        {
          ...projectRow({ accepted_estimate_version: 6, accepted_total_paise: '1975100' }),
          current: { version: 6, total_paise: '1075100' },
          has_sent: false,
          ...over,
        } as SummaryRow,
        HO,
      ).current_total_paise;
    expect(listed({})).toBe(1_975_100);
    expect(listed({ current: { version: 7, total_paise: '1200000' } })).toBe(1_200_000);
    expect(listed({ accepted_estimate_version: null, accepted_total_paise: null })).toBe(1_075_100);
    expect(listed({ current: null })).toBeNull();
  });
});

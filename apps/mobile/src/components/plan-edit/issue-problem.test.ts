import { ApiError, NetworkError } from '@/lib/api';
import { issueProblem } from './IssueSheet';

/** PS-05 (FR-5): the phone says what to fix when the approval gate refuses a construction issue. */
describe('issueProblem', () => {
  it('a gate refusal lists the blocker in words with where to fix it', () => {
    const e = new ApiError('PLAN_APPROVAL_NOT_READY', 409, 'r', {
      reason: 'plan_has_errors',
      transition: 'construction_issue',
      version: 4,
      rule_ids: ['PL-GEO-01'],
      blockers: [
        { rule_id: 'PL-GEO-01', message: 'Bedroom is not closed by walls.', element_ids: [] },
      ],
      more: 0,
    });
    const words = issueProblem(e);
    expect(words).toContain('Fix these first. Version 4 has an error');
    expect(words).toContain('Bedroom is not closed by walls.');
    expect(words).toContain('Open Checks in the Plan Studio');
  });

  it('other refusals keep their own words', () => {
    expect(issueProblem(new NetworkError('r', false))).not.toContain('Fix these first');
    expect(
      issueProblem(
        new ApiError('PLAN_APPROVAL_NOT_READY', 409, 'r', { reason: 'not_site_verified' }),
      ),
    ).not.toContain('Fix these first');
  });
});

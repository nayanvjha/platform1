import { act, fireEvent, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import { GateNotice } from '@/components/plans/GateNotice';
import { ApiError, NetworkError } from '@/lib/api';
import { planDrawingsApi } from '@/lib/plan-drawings';
import { show } from '@/lib/testing/fixtures';
import { IssueSheet, issueProblem } from './IssueSheet';

/** PS-05 (FR-5): the phone says what to fix when the approval gate refuses a construction issue. */
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
const details = {
  reason: 'plan_has_errors' as const,
  transition: 'construction_issue',
  version: 4,
  rule_ids: ['PL-GEO-01'],
  blockers: [
    { rule_id: 'PL-GEO-01', message: 'Bedroom is not closed by walls.', element_ids: ['r1'] },
  ],
  more: 2,
};

describe('a refused construction issue', () => {
  it('lists the blocker in words, and Open Checks closes the sheet and leads there', async () => {
    jest
      .spyOn(planDrawingsApi, 'issue')
      .mockRejectedValue(new ApiError('PLAN_APPROVAL_NOT_READY', 409, 'r', details));
    const onClose = jest.fn();
    show(<IssueSheet planId="p1" version={4} onClose={onClose} onIssued={jest.fn()} />);
    await act(async () => {
      fireEvent.press(screen.getByTestId('issue-send'));
      await Promise.resolve();
    });
    expect(screen.getByText('Fix these first')).toBeTruthy();
    expect(screen.getByText('Bedroom is not closed by walls.')).toBeTruthy();
    expect(screen.getByText('And 2 more.')).toBeTruthy();
    // The refused button stays, so it can be tried again after the fix.
    expect(screen.getByTestId('issue-send')).toBeTruthy();
    fireEvent.press(screen.getByTestId('gate-open-checks'));
    expect(onClose).toHaveBeenCalled();
    expect(router.push).toHaveBeenCalledWith({
      pathname: '/plans/[id]',
      params: { id: 'p1', tab: 'checks' },
    });
  });

  it('a blocker opens the plan with its parts marked; one about the whole plan is only words', () => {
    const onLeave = jest.fn();
    const blockers = [
      { rule_id: 'A', message: 'The door is wider than its wall.', element_ids: ['o1', 'w2'] },
      { rule_id: 'B', message: 'The plan has no way in.', element_ids: [] },
    ];
    show(<GateNotice refusal={{ ...details, blockers }} planId="p1" onLeave={onLeave} />);
    expect(screen.getAllByTestId('gate-blocker')).toHaveLength(1);
    fireEvent.press(screen.getByRole('button', { name: 'The door is wider than its wall.' }));
    expect(onLeave).toHaveBeenCalled();
    expect(router.push).toHaveBeenLastCalledWith({
      pathname: '/plans/[id]',
      params: { id: 'p1', show: 'o1,w2', rule: 'A' },
    });
    expect(screen.getByText('The plan has no way in.')).toBeTruthy();
  });

  it('shows at most 5 blockers', () => {
    const blockers = Array.from({ length: 7 }, (_, i) => ({
      rule_id: `R-${i}`,
      message: `Blocker ${i}.`,
      element_ids: [],
    }));
    show(<GateNotice refusal={{ ...details, blockers }} planId="p1" />);
    expect(screen.getAllByText(/^Blocker \d\.$/)).toHaveLength(5);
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

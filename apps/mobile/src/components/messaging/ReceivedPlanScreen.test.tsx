import type { ConversationPlan } from '@tatva/contracts';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { ApiError } from '@/lib/api';
import { homeDetail } from '@/lib/plan-test-fixtures';
import { ReceivedPlanScreen } from './ReceivedPlanScreen';

const mockPlan = jest.fn();
jest.mock('@/lib/enquiry-share', () => ({
  enquiryShareApi: { plan: (...a: unknown[]): unknown => mockPlan(...a) as unknown },
}));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), canGoBack: () => true, replace: jest.fn() },
}));

const detail = homeDetail();
const shared = {
  title: 'My home',
  version: 4,
  sent_version: 3,
  status: detail.status,
  scene: detail.scene,
  findings: detail.findings,
  ladder: [],
  updated_at: '2026-12-16T00:00:00.000Z',
  homeowner_first_name: 'Nayan',
} as ConversationPlan;

describe('ReceivedPlanScreen', () => {
  it('shows the plan shared with the conversation, to look at only', async () => {
    mockPlan.mockResolvedValue(shared);
    render(<ReceivedPlanScreen planId="p1" conversationId="c1" />);
    const line = await screen.findByTestId('received-plan-line');
    expect(mockPlan).toHaveBeenCalledWith('c1', 'p1');
    expect(line).toHaveTextContent(
      /Shared by Nayan\. Version 4 \(version 3 was sent\)\..*View only\./,
    );
    expect(screen.queryByTestId('viewer-edit-plan')).toBeNull();
    fireEvent.press(screen.getByText('Checks'));
    expect(await screen.findByTestId('plan-checks')).toBeTruthy();
  });

  it('says so when the homeowner has stopped sharing it', async () => {
    mockPlan.mockRejectedValue(new ApiError('NOT_FOUND', 404, 'r'));
    render(<ReceivedPlanScreen planId="p1" conversationId="c1" />);
    expect(await screen.findByText('This plan is no longer shared with you.')).toBeTruthy();
  });
});

import { render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import { PlanReviewGate } from './PlanReviewGate';

let mockLoaded = true;
let mockFeatures: Record<string, { state: string }> = {};
jest.mock('@/lib/features', () => {
  const actual = jest.requireActual<Record<string, unknown>>('@/lib/features');
  return { ...actual, useFeatures: () => mockFeatures, useFeaturesLoaded: () => mockLoaded };
});
jest.mock('expo-router', () => ({ router: { replace: jest.fn() } }));

const page = () => (
  <PlanReviewGate>
    <Text testID="review-screen">Review</Text>
  </PlanReviewGate>
);

describe('P2.18 PlanReviewGate (plan_app_review, seed 146)', () => {
  beforeEach(() => {
    mockLoaded = true;
    mockFeatures = {};
  });

  it('shows nothing before the features answer', () => {
    mockLoaded = false;
    mockFeatures = { plan_app_review: { state: 'on' } };
    render(page());
    expect(screen.queryByTestId('review-screen')).toBeNull();
    expect(screen.queryByText("This part of Tatva isn't available yet.")).toBeNull();
  });

  it('refuses the route while the switch is off or unknown', () => {
    render(page());
    expect(screen.queryByTestId('review-screen')).toBeNull();
    expect(screen.getByText("This part of Tatva isn't available yet.")).toBeTruthy();
  });

  it('refuses the route when the switch is on but not set up', () => {
    mockFeatures = { plan_app_review: { state: 'not_configured' } };
    render(page());
    expect(screen.queryByTestId('review-screen')).toBeNull();
  });

  it('opens the route while the switch is on', () => {
    mockFeatures = { plan_app_review: { state: 'on' } };
    render(page());
    expect(screen.getByTestId('review-screen')).toBeTruthy();
  });
});

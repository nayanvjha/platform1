import { render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import { PhonePlanEditGate } from './PhonePlanEditGate';

let mockLoaded = true;
let mockFeatures: Record<string, { state: string }> = {};
jest.mock('@/lib/features', () => {
  const actual = jest.requireActual<Record<string, unknown>>('@/lib/features');
  return { ...actual, useFeatures: () => mockFeatures, useFeaturesLoaded: () => mockLoaded };
});
jest.mock('expo-router', () => ({ router: { replace: jest.fn() } }));

const page = () => (
  <PhonePlanEditGate>
    <Text testID="edit-screen">Edit</Text>
  </PhonePlanEditGate>
);

describe('AHS-P08.2 PhonePlanEditGate (D-AHS-17)', () => {
  beforeEach(() => {
    mockLoaded = true;
    mockFeatures = {};
  });

  it('shows nothing before the features answer', () => {
    mockLoaded = false;
    mockFeatures = { phone_plan_edit: { state: 'on' } };
    render(page());
    expect(screen.queryByTestId('edit-screen')).toBeNull();
    expect(screen.queryByText("This part of Tatva isn't available yet.")).toBeNull();
  });

  it('refuses the route while the switch is off or unknown', () => {
    render(page());
    expect(screen.queryByTestId('edit-screen')).toBeNull();
    expect(screen.getByText("This part of Tatva isn't available yet.")).toBeTruthy();
  });

  it('refuses the route when the switch is on but not set up', () => {
    mockFeatures = { phone_plan_edit: { state: 'not_configured' } };
    render(page());
    expect(screen.queryByTestId('edit-screen')).toBeNull();
  });

  it('opens the route while the switch is on', () => {
    mockFeatures = { phone_plan_edit: { state: 'on' } };
    render(page());
    expect(screen.getByTestId('edit-screen')).toBeTruthy();
  });
});

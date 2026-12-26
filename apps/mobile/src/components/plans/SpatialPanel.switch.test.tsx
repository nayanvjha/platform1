import type { SpatialIndex } from '@tatva/contracts';
import { render, screen } from '@testing-library/react-native';
import { SpatialPanel } from './SpatialPanel';

/**
 * QA-09 AC-3: on the phone, `spatial_recommendations` and `spatial_findings` off take only their
 * own list away, and on again show it from the same score.
 */

const mockIndex: SpatialIndex = {
  schema: 'spatial-index-1',
  overall: 4.2,
  band: 'compromised',
  pillars: [
    {
      key: 'light_solar',
      label: 'Light and solar',
      status: 'assessed',
      value: 3,
      method: 'estimated',
      confidence: 'medium',
      reason: 'Few rooms get much direct sun on this plan.',
      provenance: 'tatva_assumption',
      weight: 18,
      needsProfessionalReview: false,
    },
  ],
  rooms: [],
  floors: [],
  weights: { light_solar: 18 },
  notes: [],
  uncalibrated: true,
  assessmentWordingAllowed: false,
  modelVersion: '1',
};
const mockOff = new Set<string>();

jest.mock('@/lib/design', () => ({
  useLoad: () => ({ data: mockIndex, error: null, reload: () => {} }),
}));
jest.mock('@/lib/features', () => ({
  useFeatures: () => ({}),
  featureOn: (_: unknown, id: string) => !mockOff.has(id),
}));
jest.mock('@/lib/plans', () => ({ plansApi: { spatialIndex: jest.fn() } }));
jest.mock('@/lib/plan-assistant', () => ({ explainFinding: jest.fn() }));

beforeEach(() => mockOff.clear());

it.each([
  ['spatial_recommendations', 'spatial-recommendations', 'spatial-findings'],
  ['spatial_findings', 'spatial-findings', 'spatial-recommendations'],
])('%s: off hides its list only, on again shows it', (flag, own, other) => {
  const view = render(<SpatialPanel planId="plan-1" />);
  expect(screen.getByTestId(own)).toBeTruthy();
  mockOff.add(flag);
  view.rerender(<SpatialPanel planId="plan-1" />);
  expect(screen.queryByTestId(own)).toBeNull();
  expect(screen.getByTestId(other)).toBeTruthy();
  expect(screen.getByText('4.2')).toBeTruthy();
  mockOff.clear();
  view.rerender(<SpatialPanel planId="plan-1" />);
  expect(screen.getByTestId(own)).toBeTruthy();
});

import { render, screen } from '@testing-library/react-native';
import type * as RN from 'react-native';
import { Text } from 'react-native';
import { CollectionsGate } from './CollectionsGate';

/**
 * QA-09 AC-3: `design_collections_app` off (with the public data still on) takes the phone's
 * collections screens away, and on again brings them back.
 */

let mockApp: 'on' | 'off' = 'on';
jest.mock('@/lib/features', () => ({
  useFeatures: () => ({
    design_collections: { state: 'on', missing: [] },
    design_collections_app: { state: mockApp, missing: [] },
  }),
  useFeaturesLoaded: () => true,
  featureState: (f: Record<string, { state: string }>, id: string) => f[id]?.state ?? 'off',
}));
jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual<typeof RN>('react-native');
  return { SafeAreaView: View };
});
jest.mock('../AppBar', () => ({ AppBar: () => null }));
jest.mock('../NotAvailable', () => {
  const { Text: T } = jest.requireActual<typeof RN>('react-native');
  return { NotAvailableScreen: () => <T>Not available</T> };
});

const screenOf = () => (
  <CollectionsGate title="Collections">
    <Text>My collections</Text>
  </CollectionsGate>
);

it('off shows "Not available"; on again shows the screen', () => {
  mockApp = 'on';
  const view = render(screenOf());
  expect(screen.getByText('My collections')).toBeTruthy();
  mockApp = 'off';
  view.rerender(screenOf());
  expect(screen.queryByText('My collections')).toBeNull();
  expect(screen.getByText('Not available')).toBeTruthy();
  mockApp = 'on';
  view.rerender(screenOf());
  expect(screen.getByText('My collections')).toBeTruthy();
});

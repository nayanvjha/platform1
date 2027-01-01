/*
 * TalkBack walk, 27 Dec 2026: focus stopped on a tab half off the row, and on a list row hidden
 * under the pinned search box. With a screen reader on, tabs wrap and nothing is pinned.
 */
import { act, render, screen } from '@testing-library/react-native';
import {
  AccessibilityInfo,
  ScrollView,
  StyleSheet,
  Text,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Tabs } from './Display';
import { ProScreen } from './pro/ProScreen';

const reader = (on: boolean) =>
  jest.spyOn(AccessibilityInfo, 'isScreenReaderEnabled').mockResolvedValue(on);
afterEach(() => jest.restoreAllMocks());

const tabs = ['Plan', 'Rooms', '3D', 'Checks', 'Estimate', 'Specification'].map((label) => ({
  key: label,
  label,
}));
const row = <Tabs tabs={tabs} value="Plan" onChange={jest.fn()} testID="row" />;
const page = (
  <SafeAreaProvider
    initialMetrics={{
      frame: { x: 0, y: 0, width: 360, height: 800 },
      insets: { top: 0, left: 0, right: 0, bottom: 0 },
    }}
  >
    <ProScreen before={<Text>Where do you work?</Text>} pinned={<Text>Search localities</Text>}>
      <Text>Sector 57</Text>
    </ProScreen>
  </SafeAreaProvider>
);

it.each([
  [false, undefined],
  [true, 'wrap'],
])('tabs with a screen reader %s: every tab is there, wrap is %s', async (on, wrap) => {
  reader(on);
  render(row);
  await act(() => Promise.resolve());
  expect(screen.getAllByRole('tab')).toHaveLength(6);
  const { style } = screen.getByTestId('row').props as { style: StyleProp<ViewStyle> };
  expect(StyleSheet.flatten(style).flexWrap).toBe(wrap);
});

it.each([
  [false, [1]],
  [true, undefined],
])('a pinned search box with a screen reader %s', async (on, pinned) => {
  reader(on);
  render(page);
  await act(() => Promise.resolve());
  expect(screen.UNSAFE_getByType(ScrollView).props.stickyHeaderIndices).toEqual(pinned);
  expect(screen.getByText('Search localities')).toBeTruthy();
  expect(screen.getByText('Sector 57')).toBeTruthy();
});

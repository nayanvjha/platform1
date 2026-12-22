import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { useState } from 'react';
import { Platform, ScrollView, TextInput } from 'react-native';
import type { RefreshControlProps } from 'react-native';
import type { ReactElement } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Screen } from './Screen';

/**
 * UX-03: when the connection drops, the page keeps its refresh control (only turned off). React
 * Native's Android ScrollView wraps itself in that control, so taking it away rebuilt the page:
 * Home jumped to the top and typed words were lost (phone walk, 22 Dec 2026).
 */
function Field() {
  const [text, setText] = useState('');
  return <TextInput accessibilityLabel="Notes" value={text} onChangeText={setText} />;
}
const pull = jest.fn();
const page = (offline: boolean) => (
  <SafeAreaProvider
    initialMetrics={{
      frame: { x: 0, y: 0, width: 390, height: 844 },
      insets: { top: 0, left: 0, right: 0, bottom: 0 },
    }}
  >
    <Screen title="Page" appBar={false} onRefresh={pull} refreshDisabled={offline} refreshing>
      <Field />
    </Screen>
  </SafeAreaProvider>
);
const control = () =>
  (
    screen.UNSAFE_getByType(ScrollView).props as {
      refreshControl?: ReactElement<RefreshControlProps>;
    }
  ).refreshControl;

const os = Platform.OS;
beforeEach(() => {
  Platform.OS = 'android';
  pull.mockClear();
});
afterEach(() => {
  Platform.OS = os;
});

it('keeps the control and the typed words through offline and back', () => {
  render(page(false));
  fireEvent.changeText(screen.getByLabelText('Notes'), 'Warm wood');
  for (const offline of [true, false]) {
    screen.rerender(page(offline));
    expect(control()).toBeTruthy();
    expect(control()!.props.enabled).toBe(!offline);
    expect(screen.getByLabelText('Notes').props.value).toBe('Warm wood');
  }
});

it('offline a pull does nothing and no spinner stays', () => {
  render(page(true));
  expect(control()!.props.refreshing).toBe(false);
  act(() => control()!.props.onRefresh?.());
  expect(pull).not.toHaveBeenCalled();
  screen.rerender(page(false));
  act(() => control()!.props.onRefresh?.());
  expect(pull).toHaveBeenCalledTimes(1);
});

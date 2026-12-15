import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { useState } from 'react';
import { Pressable, Text as RNText, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { BottomSheet, ToastProvider, useToast } from './Overlays';

const frame = { x: 0, y: 0, width: 360, height: 800 };
const insets = { top: 24, left: 0, right: 0, bottom: 16 };

function Page() {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  return (
    <View testID="page">
      <Pressable testID="open" onPress={() => setOpen(true)} />
      <BottomSheet visible={open} onClose={() => setOpen(false)} title="Fill">
        <View testID="in-sheet" />
        <Pressable testID="go" onPress={() => toast('It did not work')} />
        <Pressable testID="shut" onPress={() => setOpen(false)} />
      </BottomSheet>
      <RNText>Page</RNText>
    </View>
  );
}

/** The sheet's surface: the toast must be drawn inside the same native modal. */
const inModal = (node: ReturnType<typeof screen.getByText>) => {
  for (let n = node.parent; n; n = n.parent) if (String(n.type) === 'Modal') return true;
  return false;
};

describe('a toast while a sheet is open', () => {
  it('is drawn once, inside the sheet, and goes back to the page when the sheet closes', async () => {
    await render(
      <SafeAreaProvider initialMetrics={{ frame, insets }}>
        <ToastProvider>
          <Page />
        </ToastProvider>
      </SafeAreaProvider>,
    );
    await fireEvent.press(screen.getByTestId('open'));
    await fireEvent.press(screen.getByTestId('go'));
    expect(screen.getAllByText('It did not work')).toHaveLength(1);
    expect(inModal(screen.getByText('It did not work'))).toBe(true);
    await act(async () => {
      fireEvent.press(screen.getByTestId('shut'));
    });
    expect(screen.getAllByText('It did not work')).toHaveLength(1);
    expect(inModal(screen.getByText('It did not work'))).toBe(false);
  });
});

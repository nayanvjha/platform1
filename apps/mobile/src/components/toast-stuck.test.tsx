import { act, fireEvent, screen } from '@testing-library/react-native';
import { router, Stack } from 'expo-router';
import { renderRouter } from 'expo-router/testing-library';
import { Animated, Pressable, Text } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { BottomSheet, ToastProvider, useToast } from './Overlays';

const frame = { x: 0, y: 0, width: 360, height: 800 };
const insets = { top: 24, left: 0, right: 0, bottom: 16 };
const shown = jest.fn();

function First() {
  return (
    <BottomSheet visible onClose={() => {}} title="Left open">
      <Pressable testID="on" onPress={() => router.push('/second')} />
    </BottomSheet>
  );
}
function Second() {
  const toast = useToast();
  return (
    <>
      <Text>Second</Text>
      <Pressable
        testID="say"
        onPress={() => toast('Discarded.', { label: 'Undo', onPress: () => {}, onShown: shown })}
      />
      <Pressable testID="next" onPress={() => toast('Next message')} />
    </>
  );
}
const open = (initialUrl: string) =>
  renderRouter(
    {
      _layout: () => (
        <SafeAreaProvider initialMetrics={{ frame, insets }}>
          <ToastProvider>
            <Stack />
          </ToastProvider>
        </SafeAreaProvider>
      ),
      index: First,
      second: Second,
    },
    { initialUrl },
  );
const drawnOnPage = () =>
  screen.queryAllByText('Discarded.', { includeHiddenElements: true }).filter((node) => {
    for (let n = node.parent; n; n = n.parent) if (String(n.type) === 'Modal') return false;
    return true;
  });

beforeEach(() => {
  jest.useFakeTimers();
  shown.mockClear();
});
afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

describe('a message is never lost', () => {
  it('is drawn on the page in front when the page behind still has a sheet open', () => {
    open('/');
    act(() => router.push('/second'));
    fireEvent.press(screen.getByTestId('say', { includeHiddenElements: true }));
    expect(drawnOnPage()).toHaveLength(1);
    expect(shown).toHaveBeenCalled();
  });

  it('leaves as soon as its one button is pressed', () => {
    open('/second');
    fireEvent.press(screen.getByTestId('say'));
    fireEvent.press(screen.getByRole('button', { name: 'Undo' }));
    expect(screen.queryByText('Discarded.')).toBeNull();
  });

  it('gives way to the next one even when the end of its fade is never reported', () => {
    open('/second');
    const never = { start: () => {}, stop: () => {}, reset: () => {} };
    jest.spyOn(Animated, 'timing').mockReturnValue(never);
    fireEvent.press(screen.getByTestId('say'));
    fireEvent.press(screen.getByTestId('next'));
    expect(screen.getByText('Discarded.')).toBeTruthy();
    expect(screen.queryByText('Next message')).toBeNull();
    act(() => jest.advanceTimersByTime(6000));
    expect(screen.queryByText('Discarded.')).toBeNull();
    expect(screen.getByText('Next message')).toBeTruthy();
  });
});

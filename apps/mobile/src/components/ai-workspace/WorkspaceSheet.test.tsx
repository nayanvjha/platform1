import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { useState } from 'react';
import { AccessibilityInfo, Animated, BackHandler, ScrollView, Text } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import {
  WorkspaceSheet,
  nearestSnap,
  snapHeights,
  stepSnap,
  type SheetSnap,
} from './WorkspaceSheet';

// ARD 04B: the persistent settings sheet (02-SCREEN-SPECS section 2 "App sheet"). Gesture handler
// mocks come from `react-native-gesture-handler/jestSetup` (jest.setup.ts); dragging is never the
// only way, so these tests drive the handle button and its accessibility actions.

const metrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 47, left: 0, right: 0, bottom: 34 },
};

let backHandler: (() => boolean) | null = null;
beforeEach(() => {
  backHandler = null;
  jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_e, h) => {
    backHandler = h as () => boolean;
    return { remove: () => undefined };
  });
});
afterEach(() => jest.restoreAllMocks());

function Host({ initial = 'peek' as SheetSnap }) {
  const [snap, setSnap] = useState<SheetSnap>(initial);
  return (
    <SafeAreaProvider initialMetrics={metrics}>
      <Text testID="snap">{snap}</Text>
      <WorkspaceSheet snap={snap} onSnap={setSnap} footer={<Text>Generate</Text>}>
        <Text>Settings body</Text>
      </WorkspaceSheet>
    </SafeAreaProvider>
  );
}
const snapNow = () => screen.getByTestId('snap').props.children as string;
const handle = () => screen.getByTestId('ws-sheet-handle');
const action = (name: string) =>
  act(() => {
    fireEvent(handle(), 'accessibilityAction', { nativeEvent: { actionName: name } });
  });

describe('WorkspaceSheet (04B)', () => {
  it('has three snap points from the window height', () => {
    expect(snapHeights(844, 47, 140)).toEqual({ peek: 140, half: 422, full: 781 });
    expect(nearestSnap(400, snapHeights(844, 47, 140))).toBe('half');
    expect(nearestSnap(300, snapHeights(844, 47, 140), -1200)).toBe('half');
    expect(nearestSnap(430, snapHeights(844, 47, 140), -1200)).toBe('full');
    expect(stepSnap('full', 1)).toBe('full');
    expect(stepSnap('peek', -1)).toBe('peek');
  });

  it('the handle button steps up and, at full, collapses; its label says what it does', () => {
    render(<Host />);
    expect(handle().props.accessibilityLabel).toBe('Show more settings');
    expect(handle().props.accessibilityValue).toEqual({ text: 'Settings, closed' });
    fireEvent.press(handle());
    expect(snapNow()).toBe('half');
    fireEvent.press(handle());
    expect(snapNow()).toBe('full');
    expect(handle().props.accessibilityLabel).toBe('Show fewer settings');
    fireEvent.press(handle());
    expect(snapNow()).toBe('peek');
  });

  it('increment and decrement accessibility actions move between snap points', () => {
    render(<Host />);
    action('increment');
    expect(snapNow()).toBe('half');
    action('increment');
    expect(snapNow()).toBe('full');
    action('decrement');
    expect(snapNow()).toBe('half');
    action('decrement');
    action('decrement');
    expect(snapNow()).toBe('peek');
  });

  it('announces the snap point', () => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    render(<Host />);
    action('increment');
    expect(announce).toHaveBeenLastCalledWith('Settings, half open');
  });

  it('Android back collapses to peek first, then lets the screen go back', () => {
    render(<Host initial="full" />);
    let handled = false;
    act(() => {
      handled = backHandler!();
    });
    expect(handled).toBe(true);
    expect(snapNow()).toBe('peek');
    act(() => {
      handled = backHandler!();
    });
    expect(handled).toBe(false);
  });

  it('the content scrolls only at full', () => {
    render(<Host />);
    // At rest the content is there but kept from a screen reader.
    expect(screen.queryByTestId('ws-sheet-scroll')).toBeNull();
    expect(
      screen.getByTestId('ws-sheet-scroll', { includeHiddenElements: true }).props.scrollEnabled,
    ).toBe(false);
    action('increment');
    action('increment');
    expect(screen.getByTestId('ws-sheet-scroll').props.scrollEnabled).toBe(true);
  });

  it('springs with the native driver, and jumps without animation under reduced motion', async () => {
    const timing = jest.spyOn(Animated, 'timing');
    const { unmount } = render(<Host />);
    action('increment');
    expect(timing).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ useNativeDriver: true }),
    );
    unmount();
    timing.mockClear();
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
    render(<Host />);
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    timing.mockClear();
    action('increment');
    expect(timing).not.toHaveBeenCalled();
    expect(snapNow()).toBe('half');
  });
});

describe('AI-08 follow-up: the conversation sheet shows its newest message', () => {
  function Chat({
    follow,
    initial = 'peek',
    sent,
  }: {
    follow: boolean;
    initial?: SheetSnap;
    sent?: string;
  }) {
    const [snap, setSnap] = useState<SheetSnap>(initial);
    return (
      <SafeAreaProvider initialMetrics={metrics}>
        <WorkspaceSheet
          snap={snap}
          onSnap={setSnap}
          footer={<Text>Send</Text>}
          followEnd={follow}
          followKey={sent}
        >
          <Text>Oldest message</Text>
          <Text>Newest reply</Text>
        </WorkspaceSheet>
      </SafeAreaProvider>
    );
  }
  // The prototype spy can outlive a test, so each test starts it from zero calls.
  const scrolled = () => {
    const spy = jest.spyOn(ScrollView.prototype, 'scrollToEnd').mockImplementation(() => undefined);
    spy.mockClear();
    return spy;
  };
  const size = (h: number) =>
    fireEvent(screen.getByTestId('ws-sheet-scroll'), 'contentSizeChange', 390, h);
  const scrollTo = (y: number) =>
    fireEvent.scroll(screen.getByTestId('ws-sheet-scroll'), {
      nativeEvent: {
        contentOffset: { x: 0, y },
        layoutMeasurement: { width: 390, height: 400 },
        contentSize: { width: 390, height: 2000 },
      },
    });

  it('opening the sheet goes to the newest message, and a new reply keeps it there', () => {
    const end = scrolled();
    render(<Chat follow />);
    expect(end).not.toHaveBeenCalled();
    act(() => fireEvent.press(screen.getByTestId('ws-sheet-handle')));
    expect(end).toHaveBeenCalledTimes(1);
    size(2400);
    expect(end).toHaveBeenCalledTimes(2);
  });

  it('sending a message goes down to it, also from older messages, and the reply keeps it there', () => {
    const end = scrolled();
    const view = render(<Chat follow initial="full" sent="m1" />);
    scrollTo(200);
    end.mockClear();
    view.rerender(<Chat follow initial="full" sent="m2" />);
    expect(end).toHaveBeenCalledTimes(1);
    size(2400);
    expect(end).toHaveBeenCalledTimes(2);
  });

  it('a member reading older messages is not pulled down by a new reply', () => {
    const end = scrolled();
    render(<Chat follow initial="full" />);
    end.mockClear();
    scrollTo(200);
    size(2400);
    expect(end).not.toHaveBeenCalled();
    scrollTo(1600);
    size(2600);
    expect(end).toHaveBeenCalledTimes(1);
  });

  it('a panel that takes the place of the conversation opens at its title (fault 24)', () => {
    scrolled();
    const to = jest.spyOn(ScrollView.prototype, 'scrollTo').mockImplementation(() => undefined);
    const view = render(<Chat follow initial="full" />);
    to.mockClear();
    view.rerender(<Chat follow={false} initial="full" />);
    expect(to).toHaveBeenCalledWith({ y: 0, animated: false });
    to.mockRestore();
  });

  it('a sheet of settings (not a conversation) never jumps', () => {
    const end = scrolled();
    render(<Chat follow={false} initial="full" />);
    size(2400);
    act(() => fireEvent.press(screen.getByTestId('ws-sheet-handle')));
    expect(end).not.toHaveBeenCalled();
  });
});

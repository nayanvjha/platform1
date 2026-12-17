import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { useState } from 'react';
import { BackHandler, Text as RNText } from 'react-native';
import { State } from 'react-native-gesture-handler';
import { fireGestureHandler, getByGestureTestId } from 'react-native-gesture-handler/jest-utils';
import type * as ReactModule from 'react';
import { DetentSheet, nearestDetent, type Detent } from './DetentSheet';

// 008 to 010: a sheet that stays on the page, at three heights.

jest.mock('expo-router', () => {
  const React = jest.requireActual<typeof ReactModule>('react');
  return { useFocusEffect: (cb: () => void | (() => void)) => React.useEffect(cb, [cb]) };
});

const HEAD = 80;
const onClose = jest.fn();
const seen = jest.fn<void, [Detent]>();

function Page() {
  const [detent, setDetent] = useState<Detent>('peek');
  return (
    <DetentSheet
      title="TEST Kitchen"
      aside="13 ft x 11 ft"
      label="TEST Kitchen, 13 ft by 11 ft"
      detent={detent}
      onDetent={(d) => {
        seen(d);
        setDetent(d);
      }}
      onClose={onClose}
      footer={<RNText>TEST Edit</RNText>}
      headTestID="head"
    >
      <RNText>TEST Facts</RNText>
    </DetentSheet>
  );
}

const open = () => {
  render(<Page />);
  act(() => {
    fireEvent(screen.getByTestId('detent-sheet-head'), 'layout', {
      nativeEvent: { layout: { width: 360, height: HEAD, x: 0, y: 0 } },
    });
  });
};
const drag = async (translationY: number, velocityY = 0) => {
  // The gesture library hands over the newest callbacks a moment after each render.
  await act(async () => {
    jest.runOnlyPendingTimers();
    await Promise.resolve();
  });
  act(() => {
    fireGestureHandler(getByGestureTestId('detent-sheet-drag'), [
      { state: State.BEGAN, translationY: 0 },
      { state: State.ACTIVE, translationY: 0 },
      { state: State.ACTIVE, translationY, velocityY },
      { state: State.END, translationY, velocityY },
    ]);
  });
};

beforeEach(() => {
  jest.useFakeTimers();
  onClose.mockReset();
  seen.mockReset();
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('DetentSheet', () => {
  it('at peek shows its head only, and leaves the page alone: no modal, no scrim', () => {
    open();
    expect(screen.getByText('TEST Kitchen')).toBeTruthy();
    expect(screen.getByText('13 ft x 11 ft')).toBeTruthy();
    expect(screen.queryByText('TEST Facts')).toBeNull();
    expect(screen.queryByText('TEST Edit')).toBeNull();
    expect(screen.getByTestId('detent-sheet').props.accessibilityViewIsModal).toBeUndefined();
  });

  it('never needs a drag: the handle steps through the heights and says which way', () => {
    open();
    fireEvent.press(screen.getByLabelText('Show more'));
    expect(screen.getByText('TEST Facts')).toBeTruthy();
    expect(screen.getByText('TEST Edit')).toBeTruthy();
    fireEvent.press(screen.getByLabelText('Show more'));
    fireEvent.press(screen.getByLabelText('Show less'));
    expect(seen.mock.calls.map(([d]) => d)).toEqual(['half', 'full', 'peek']);
    expect(screen.queryByText('TEST Facts')).toBeNull();
  });

  it('the head opens it too, and Close takes it away', () => {
    open();
    fireEvent.press(screen.getByTestId('head'));
    expect(seen).toHaveBeenLastCalledWith('half');
    fireEvent.press(screen.getByLabelText('Close'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('a drag settles at the nearest height, up and back down', async () => {
    open();
    // The test window is 1334 tall: half is 600 and full is 1067.
    await drag(-450);
    expect(seen).toHaveBeenLastCalledWith('half');
    await drag(-400);
    expect(seen).toHaveBeenLastCalledWith('full');
    await drag(900);
    expect(seen).toHaveBeenLastCalledWith('peek');
    seen.mockReset();
    await drag(-20);
    expect(seen).not.toHaveBeenCalled();
  });

  it('the Android back button lowers it first, and is left alone at peek', () => {
    const handlers: (() => unknown)[] = [];
    const remove = jest.fn();
    jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_e, h) => {
      handlers.push(h as () => unknown);
      return { remove };
    });
    open();
    expect(handlers).toHaveLength(0);
    fireEvent.press(screen.getByLabelText('Show more'));
    expect(handlers.length).toBeGreaterThan(0);
    act(() => {
      expect(handlers[handlers.length - 1]!()).toBe(true);
    });
    expect(seen).toHaveBeenLastCalledWith('peek');
    expect(remove).toHaveBeenCalledTimes(handlers.length);
  });

  it('a flick carries further than the finger went', () => {
    const heights = { peek: 80, half: 600, full: 1067 };
    expect(nearestDetent(200, heights)).toBe('peek');
    expect(nearestDetent(200 + 3000 * 0.1, heights)).toBe('half');
  });
});

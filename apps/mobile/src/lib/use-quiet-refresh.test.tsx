import type * as ReactModule from 'react';
import { act, renderHook } from '@testing-library/react-native';
import { AppState } from 'react-native';
import { QUIET_REFRESH_MS, useQuietRefresh } from './use-quiet-refresh';

jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<typeof ReactModule>('react');
  return { useFocusEffect: (fn: () => void) => useEffect(fn, [fn]) };
});

let change: (s: string) => void = () => undefined;
beforeEach(() => {
  jest.useFakeTimers();
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_e, fn) => {
    change = fn as (s: string) => void;
    return { remove: () => undefined };
  });
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('useQuietRefresh', () => {
  it('reads again within 30 seconds, and stops when the screen closes', () => {
    const read = jest.fn();
    const { unmount } = renderHook(() => useQuietRefresh(true, read));
    expect(QUIET_REFRESH_MS).toBeLessThan(30_000);
    act(() => jest.advanceTimersByTime(30_000));
    expect(read).toHaveBeenCalledTimes(1);
    unmount();
    act(() => jest.advanceTimersByTime(90_000));
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('is still in the background and reads at once on return', () => {
    const read = jest.fn();
    renderHook(() => useQuietRefresh(true, read));
    act(() => change('background'));
    act(() => jest.advanceTimersByTime(90_000));
    expect(read).not.toHaveBeenCalled();
    act(() => change('active'));
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('does nothing for a board nobody else can change', () => {
    const read = jest.fn();
    renderHook(() => useQuietRefresh(false, read));
    act(() => jest.advanceTimersByTime(90_000));
    expect(read).not.toHaveBeenCalled();
  });
});

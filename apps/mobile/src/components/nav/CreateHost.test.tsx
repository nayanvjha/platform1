import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { createRef } from 'react';
import { Modal } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { CreateHost, type CreateHandle } from './CreateHost';

// UX-02 AC-4: the Create menu's window is made while the finger is down and shown when it lifts.
jest.mock('@/lib/latest-project', () => ({ useLatestProject: () => null }));
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));

const metrics = {
  frame: { x: 0, y: 0, width: 360, height: 800 },
  insets: { top: 24, left: 0, right: 0, bottom: 16 },
};
const ref = createRef<CreateHandle>();
const show = () =>
  render(
    <SafeAreaProvider initialMetrics={metrics}>
      <CreateHost ref={ref} features={{}} boards role="homeowner" />
    </SafeAreaProvider>,
  );
const up = () => screen.UNSAFE_getByType(Modal).props.visible as boolean;
const touch = (down: boolean) => act(() => ref.current!.touch(down));
const wait = (ms: number) => act(() => jest.advanceTimersByTime(ms));

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

describe('Create host', () => {
  it('has no window until Create is touched', () => {
    show();
    expect(up()).toBe(false);
  });

  it('opens on the lift, and the touch ending does not close it, in either order', () => {
    show();
    touch(true);
    expect(up()).toBe(true);
    act(() => ref.current!.open());
    touch(false);
    wait(3000);
    expect(up()).toBe(true);
    fireEvent.press(screen.getByLabelText('Close'));
    wait(1000);
    expect(up()).toBe(false);
    touch(true);
    touch(false);
    act(() => ref.current!.open());
    wait(3000);
    expect(up()).toBe(true);
  });

  it('a finger that slides off Create leaves no window behind', () => {
    show();
    touch(true);
    touch(false);
    wait(1000);
    expect(up()).toBe(false);
  });

  it('a touch that never ends cannot leave an unseen window over the app', () => {
    show();
    touch(true);
    wait(1000);
    wait(1000);
    expect(up()).toBe(false);
  });

  it('opens without a touch, as TalkBack presses it', () => {
    show();
    act(() => ref.current!.open());
    expect(up()).toBe(true);
  });
});

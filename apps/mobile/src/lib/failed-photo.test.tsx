import { act, fireEvent, screen } from '@testing-library/react-native';
import type * as ReactModule from 'react';
import { Image } from 'react-native';
import { wrap } from '@/components/canvas/test-utils';
import { PHOTO_RETRY_MS, useFailedPhoto } from './failed-photo';

const mockListeners = new Set<() => void>();
jest.mock('./connection', () => {
  const React = jest.requireActual<typeof ReactModule>('react');
  return {
    useOnReconnect: (active: boolean, back: () => void) =>
      React.useEffect(() => {
        const l = () => {
          if (active) back();
        };
        mockListeners.add(l);
        return () => {
          mockListeners.delete(l);
        };
      }),
  };
});

function Photo() {
  const [failed, setFailed] = useFailedPhoto<boolean>(false);
  return failed ? null : (
    <Image testID="photo" source={{ uri: 'https://x/p.jpg' }} onError={() => setFailed(true)} />
  );
}
const fail = () => fireEvent(screen.getByTestId('photo'), 'error');
const shown = () => screen.queryByTestId('photo') !== null;

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

describe('useFailedPhoto', () => {
  it('asks again after each wait, then keeps the fallback', () => {
    wrap(<Photo />);
    for (const wait of PHOTO_RETRY_MS) {
      fail();
      expect(shown()).toBe(false);
      act(() => jest.advanceTimersByTime(wait - 1));
      expect(shown()).toBe(false);
      act(() => jest.advanceTimersByTime(1));
      expect(shown()).toBe(true);
    }
    fail();
    act(() => jest.advanceTimersByTime(600_000));
    expect(shown()).toBe(false);
  });

  it('asks again at once when the connection returns, also after the last wait', () => {
    wrap(<Photo />);
    for (const wait of PHOTO_RETRY_MS) {
      fail();
      act(() => jest.advanceTimersByTime(wait));
    }
    fail();
    act(() => mockListeners.forEach((l) => l()));
    expect(shown()).toBe(true);
  });
});

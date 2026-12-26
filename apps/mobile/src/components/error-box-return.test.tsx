import { act, render, screen } from '@testing-library/react-native';
import { ErrorState } from './States';

const net = jest.requireMock<{ __emit: (s: object) => void }>('@react-native-community/netinfo');
const go = (on: boolean) => act(() => net.__emit({ isConnected: on, isInternetReachable: on }));
const box = (retry: () => void, more: object = {}) => (
  <ErrorState title="Could not load" message="Try again." onRetry={retry} {...more} />
);

describe('an error box when the connection returns (QA-06)', () => {
  afterEach(() => {
    screen.unmount();
    jest.restoreAllMocks();
  });

  it('reads again once by itself, and not before', () => {
    const retry = jest.fn();
    render(box(retry));
    go(false);
    expect(retry).not.toHaveBeenCalled();
    go(true);
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it('reads again when the failure shows only after the return, three times at most', () => {
    const retry = jest.fn();
    render(box(jest.fn(), { title: 'Another page' }));
    go(false);
    go(true);
    for (let i = 0; i < 6; i += 1) {
      screen.unmount();
      render(box(retry));
    }
    expect(retry).toHaveBeenCalledTimes(3);
  });

  it('leaves a failure long after the return to the member', () => {
    const retry = jest.fn();
    render(box(jest.fn(), { title: 'Another page' }));
    go(false);
    go(true);
    jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 60_000);
    screen.unmount();
    render(box(retry));
    expect(retry).not.toHaveBeenCalled();
  });

  it('never repeats what does more than read, or a page that is gone', () => {
    const retry = jest.fn();
    render(
      <>
        {box(retry, { autoRetry: false })}
        {box(retry, { variant: 'not-available' })}
      </>,
    );
    go(false);
    go(true);
    expect(retry).not.toHaveBeenCalled();
  });
});

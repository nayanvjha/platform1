import { act, fireEvent, screen } from '@testing-library/react-native';
import { wrap } from '@/components/canvas/test-utils';
import { PrivateImage } from './PrivateImage';

const mock = { back: null as null | (() => void), linkFailed: false, asked: [] as number[] };
jest.mock('@/lib/connection', () => ({
  ...jest.requireActual<object>('@/lib/connection'),
  useOnReconnect: (active: boolean, back: () => void) => {
    mock.back = active ? back : null;
  },
}));
jest.mock('@/lib/private-link', () => ({
  usePrivateLink: (_id: string, _v: string, attempt: number) => {
    if (mock.asked.at(-1) !== attempt) mock.asked.push(attempt);
    return mock.linkFailed
      ? { url: null, failed: true }
      : { url: `https://x/${attempt}.jpg`, failed: false };
  },
}));
jest.mock('@/lib/private-image-report', () => ({
  reportImageDrawn: jest.fn(),
  reportImageFailure: jest.fn(),
}));

const picture = () =>
  wrap(
    <PrivateImage
      fileId="f1"
      style={{}}
      label="Look A"
      states={{ failed: 'No', retry: 'Again' }}
    />,
  );

beforeEach(() => {
  jest.useFakeTimers();
  Object.assign(mock, { back: null, linkFailed: false, asked: [] });
});
afterEach(() => jest.useRealTimers());

describe('a private picture that failed with no connection', () => {
  it('is asked for again when the connection returns, with its quiet retry', () => {
    picture();
    expect(mock.back).toBeNull();
    fireEvent(screen.getByLabelText('Look A'), 'error', { nativeEvent: {} });
    act(() => jest.advanceTimersByTime(800));
    fireEvent(screen.getByLabelText('Look A'), 'error', { nativeEvent: {} });
    expect(screen.getByTestId('private-image-failed')).toBeTruthy();
    act(() => mock.back!());
    expect(screen.queryByTestId('private-image-failed')).toBeNull();
    expect(mock.asked).toEqual([0, 1, 2]);
    fireEvent(screen.getByLabelText('Look A'), 'error', { nativeEvent: {} });
    act(() => jest.advanceTimersByTime(800));
    expect(mock.asked).toEqual([0, 1, 2, 3]);
  });

  it('also when its address could not be fetched', () => {
    mock.linkFailed = true;
    picture();
    expect(screen.getByTestId('private-image-failed')).toBeTruthy();
    mock.linkFailed = false;
    act(() => mock.back!());
    expect(screen.getByLabelText('Look A')).toBeTruthy();
  });

  it('tries twice more when the network was not ready yet, then leaves "Again" to the member', () => {
    mock.linkFailed = true;
    picture();
    act(() => jest.advanceTimersByTime(60_000));
    expect(mock.asked).toEqual([0]);
    act(() => mock.back!());
    act(() => jest.advanceTimersByTime(4_000));
    expect(mock.asked).toEqual([0, 1, 2]);
    act(() => jest.advanceTimersByTime(12_000));
    expect(mock.asked).toEqual([0, 1, 2, 3]);
    act(() => jest.advanceTimersByTime(600_000));
    expect(mock.asked).toEqual([0, 1, 2, 3]);
    expect(screen.getByText('Again')).toBeTruthy();
  });
});

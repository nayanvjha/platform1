import { act, fireEvent, screen } from '@testing-library/react-native';
import type * as ReactNS from 'react';
import type * as RNNS from 'react-native';
import { AppState } from 'react-native';
import type * as LinksModule from '@/lib/links';
import { show } from '@/lib/testing/fixtures';
import { THREE_D, WALK } from './copy';
import { RoomWalk } from './RoomWalk';
import fixture from '../../../../../packages/core/testing/bedroom-steps.json';

/**
 * "Stand inside" on the phone. A WebView stand-in records its props and what the app posts; the
 * page itself is walked in a browser (apps/web e2e/room-walk.spec.ts).
 */
jest.mock('@/lib/links', () => ({
  ...jest.requireActual<typeof LinksModule>('@/lib/links'),
  websiteUrl: (path: string) => `https://site.test${path}`,
}));
const mockPosted: string[] = [];
const mockProps: { current: Record<string, unknown> } = { current: {} };
jest.mock('react-native-webview', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const React = require('react') as typeof ReactNS;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const RN = require('react-native') as typeof RNNS;
  const WebView = React.forwardRef(function MockWebView(props: Record<string, unknown>, ref) {
    React.useImperativeHandle(ref, () => ({ postMessage: (s: string) => mockPosted.push(s) }));
    React.useEffect(() => {
      mockProps.current = props;
    });
    return React.createElement(RN.View, { testID: props.testID as string });
  });
  return { WebView };
});
const page = (type: string, v = 1) =>
  act(() =>
    (mockProps.current.onMessage as (e: object) => void)({
      nativeEvent: { data: JSON.stringify({ v, type }) },
    }),
  );
const drawing = fixture.drawing;
const open = () => {
  show(<RoomWalk drawing={drawing} />);
  fireEvent.press(screen.getByText(THREE_D.stand));
};
beforeEach(() => {
  mockPosted.length = 0;
});
afterEach(() => jest.useRealTimers());

describe('walking through the planned room on the phone', () => {
  it('loads nothing until it is asked for, then hands the page the drawing and no address data', () => {
    show(<RoomWalk drawing={drawing} />);
    expect(screen.queryByTestId('room-walk')).toBeNull();
    fireEvent.press(screen.getByText(THREE_D.stand));
    expect(mockProps.current.source).toEqual({ uri: 'https://site.test/studio/room/phone-walk' });
    expect(mockProps.current.sharedCookiesEnabled).toBe(false);
    const may = mockProps.current.onShouldStartLoadWithRequest as (r: { url: string }) => boolean;
    expect(may({ url: 'https://site.test/studio/room/phone-walk' })).toBe(true);
    expect(may({ url: 'https://site.test/account' })).toBe(false);
    expect(may({ url: 'https://other.test/studio/room/phone-walk' })).toBe(false);
    expect(screen.getByText(WALK.opening)).toBeTruthy();
    page('listening', 2);
    expect(mockPosted).toHaveLength(0);
    page('listening');
    expect(mockPosted.map((m) => JSON.parse(m) as unknown)).toEqual([
      { v: 1, type: 'walk', drawing },
    ]);
    expect(screen.queryByText(WALK.opening)).toBeNull();
  });

  it('goes back to the plan when the page says so', () => {
    open();
    page('listening');
    page('closed');
    expect(screen.queryByTestId('room-walk')).toBeNull();
    expect(screen.getByText(THREE_D.stand)).toBeTruthy();
    expect(screen.queryByText(WALK.failed)).toBeNull();
  });

  it('says it when this phone cannot show it or runs short of memory, and does not offer it again', () => {
    open();
    page('listening');
    page('failed');
    expect(screen.getByText(WALK.failed)).toBeTruthy();
    expect(screen.queryByText(THREE_D.stand)).toBeNull();
    screen.unmount();

    const { addEventListener: listen } = AppState as unknown as { addEventListener: jest.Mock };
    listen.mockClear();
    open();
    const [, low] = (listen.mock.calls as [string, () => void][]).find(
      ([type]) => type === 'memoryWarning',
    )!;
    act(() => low());
    expect(screen.queryByTestId('room-walk')).toBeNull();
    expect(screen.getByText(WALK.failed)).toBeTruthy();
  });

  it('can be tried again when the page never answered', () => {
    jest.useFakeTimers();
    open();
    act(() => void jest.advanceTimersByTime(15_000));
    expect(screen.queryByTestId('room-walk')).toBeNull();
    expect(screen.getByText(WALK.unreachable)).toBeTruthy();
    fireEvent.press(screen.getByText(THREE_D.stand));
    expect(screen.getByTestId('room-walk')).toBeTruthy();
    expect(screen.queryByText(WALK.unreachable)).toBeNull();
  });
});

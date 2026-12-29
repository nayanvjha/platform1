import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import * as Clipboard from 'expo-clipboard';
import { router } from 'expo-router';
import type * as ReactNS from 'react';
import type * as RNNS from 'react-native';
import { BackHandler, Linking } from 'react-native';
import type * as ApiModule from '@/lib/api';
import { show } from '@/lib/testing/fixtures';
import { AppPage } from './AppPage';

/** A web page inside the app. A WebView stand-in records its props; the pages are walked in a browser. */
const mockRequest = jest.fn<Promise<unknown>, [string, unknown?]>();
jest.mock('@/lib/api', () => ({
  ...jest.requireActual<typeof ApiModule>('@/lib/api'),
  api: { request: (path: string, o?: unknown) => mockRequest(path, o) },
}));
const { ApiError, NetworkError } = jest.requireActual<typeof ApiModule>('@/lib/api');
jest.mock('@/lib/session/store', () => ({ sessionStore: { get: () => Promise.resolve('tok') } }));
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(() => Promise.resolve(true)) }));
jest.mock('expo-router', () => ({
  router: {
    push: jest.fn(),
    replace: jest.fn(),
    back: jest.fn(),
    dismissTo: jest.fn(),
    canGoBack: () => true,
  },
}));
const mockProps: { current: Record<string, unknown> } = { current: {} };
const mockBack = jest.fn();
jest.mock('react-native-webview', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const React = require('react') as typeof ReactNS;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const RN = require('react-native') as typeof RNNS;
  const WebView = React.forwardRef(function MockWebView(props: Record<string, unknown>, ref) {
    React.useImperativeHandle(ref, () => ({ goBack: mockBack }));
    React.useEffect(() => {
      mockProps.current = props;
    });
    return React.createElement(RN.View, { testID: props.testID as string });
  });
  return { WebView };
});

const O = 'https://site.test';
const ADDRESS = `${O}/api/v1/auth/app-page?page=%2Ffirm`;
const opened = async () => {
  mockRequest.mockResolvedValue({ url: ADDRESS });
  show(<AppPage title="Your firm" page="/firm" here="/firm" />);
  await waitFor(() => expect(screen.getByTestId('app-page')).toBeTruthy());
};
const may = (url: string) => {
  let ok = false;
  act(() => {
    ok = (mockProps.current.onShouldStartLoadWithRequest as (r: { url: string }) => boolean)({
      url,
    });
  });
  return ok;
};
const now = (url: string, canGoBack: boolean) =>
  act(() =>
    (mockProps.current.onNavigationStateChange as (s: object) => void)({
      url,
      canGoBack,
      loading: false,
    }),
  );
beforeEach(() => jest.clearAllMocks());

it('opens the page with this phone’s session in the first request only', async () => {
  await opened();
  expect(mockRequest.mock.calls[0]).toEqual([
    '/auth/app-page',
    expect.objectContaining({ method: 'POST', body: { page: '/firm' } }),
  ]);
  expect(mockProps.current.source).toMatchObject({
    uri: ADDRESS,
    headers: { Authorization: 'Bearer tok' },
  });
  expect(mockProps.current.applicationNameForUserAgent).toBe('TatvaApp');
  const first = mockProps.current.source;
  now(`${O}/firm`, false);
  expect(mockProps.current.source).toBe(first);
});

it('keeps its own pages, and hands every other address to the app or the phone', async () => {
  const out = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
  await opened();
  expect(may(`${O}/firm/a/jobs/b`)).toBe(true);
  expect(may(`${O}/studio/room?room=r1`)).toBe(false);
  expect(router.dismissTo).toHaveBeenCalledWith('/room?id=r1');
  expect(may('https://files.test/set.zip')).toBe(false);
  expect(out).toHaveBeenCalledWith('https://files.test/set.zip');
  // The page changed its own address: it goes back, and the app opens its own screen.
  now(`${O}/messages/m1`, true);
  expect(mockBack).toHaveBeenCalledTimes(1);
  expect(router.dismissTo).toHaveBeenLastCalledWith('/messages/m1');
});

it('steps back inside the page before it leaves', async () => {
  const listen = jest.spyOn(BackHandler, 'addEventListener');
  await opened();
  const hardware = listen.mock.calls.at(-1)![1] as () => boolean;
  now(`${O}/firm/a`, true);
  fireEvent.press(screen.getByLabelText('Back'));
  expect(mockBack).toHaveBeenCalledTimes(1);
  expect(hardware()).toBe(true);
  now(`${O}/firm`, false);
  expect(hardware()).toBe(false);
  fireEvent.press(screen.getByLabelText('Back'));
  expect(router.back).toHaveBeenCalledTimes(1);
});

it('copies for its own page only', async () => {
  await opened();
  const post = (url: string) =>
    act(() =>
      (mockProps.current.onMessage as (e: object) => void)({
        nativeEvent: { url, data: '{"tatva":1,"type":"copy","text":"link"}' },
      }),
    );
  post('https://other.test/');
  expect(Clipboard.setStringAsync).not.toHaveBeenCalled();
  post(`${O}/firm`);
  expect(Clipboard.setStringAsync).toHaveBeenCalledWith('link');
});

it.each([
  ['Sign in to open this page', () => new ApiError('UNAUTHENTICATED', 401, 'r')],
  ['This page is not here', () => new ApiError('NOT_FOUND', 404, 'r')],
  ['You’re offline', () => new NetworkError('r', false)],
])('says what is wrong: %s', async (title, error) => {
  mockRequest.mockRejectedValue(error());
  show(<AppPage title="Your firm" page="/firm" here="/firm" />);
  await waitFor(() => expect(screen.getByText(title)).toBeTruthy());
  expect(screen.queryByTestId('app-page')).toBeNull();
});

it('asks to sign in when the page itself finds the session ended', async () => {
  await opened();
  expect(may(`${O}/sign-in?next=%2Ffirm`)).toBe(false);
  expect(screen.getByText('Sign in to open this page')).toBeTruthy();
});

import { act, screen } from '@testing-library/react-native';
import { router, Stack, Tabs } from 'expo-router';
import { renderRouter } from 'expo-router/testing-library';
import { useSyncExternalStore } from 'react';
import { Text } from 'react-native';
import { SessionPages } from './SessionPages';

const mock: { state: unknown; tell: () => void } = { state: null, tell: () => {} };
const useMockState = () =>
  useSyncExternalStore(
    (tell) => {
      mock.tell = tell;
      return () => {};
    },
    () => mock.state,
  );
jest.mock('@/lib/auth', () => ({ useAuth: () => ({ state: useMockState() }) }));

const setu = { kind: 'signed_in', me: { id: 'setu' } };
const sample = { kind: 'signed_in', me: { id: 'sample' } };
const out = { kind: 'signed_out' };
const become = (state: unknown) =>
  act(() => {
    mock.state = state;
    mock.tell();
  });
const page = (name: string) =>
  function Page() {
    return <Text>{name}</Text>;
  };
const open = (state: unknown, initialUrl = '/') => {
  mock.state = state;
  renderRouter(
    {
      _layout: () => (
        <>
          <Stack />
          <SessionPages />
        </>
      ),
      '(tabs)/_layout': () => <Tabs />,
      '(tabs)/index': page('First page'),
      '(tabs)/account': page('Account'),
      'boards/[id]/publish': page('Publish this board'),
      'ai/_layout': () => <Stack />,
      'ai/index': page('Tatva AI'),
      'ai/run': page('A design'),
      'sign-in': page('Sign in'),
    },
    { initialUrl },
  );
};
/** The router's own matcher, typed. */
const pathNow = () => (screen as unknown as { getPathname(): string }).getPathname();
/** Back until there is nothing behind, and every page seen on the way. */
const behind = () => {
  const seen = [pathNow()];
  for (let i = 0; i < 9 && router.canGoBack(); i += 1) {
    act(() => router.back());
    seen.push(pathNow());
  }
  return seen;
};

const wander = () => {
  act(() => router.push('/boards/b1/publish'));
  act(() => router.push('/ai'));
  act(() => router.push('/ai/run'));
  act(() => router.push('/account'));
};

it('sign-out closes every page the member had open', () => {
  open(setu);
  wander();
  expect(router.canGoBack()).toBe(true);
  become(out);
  // Account asks for the first page as well, once sign-out is done.
  act(() => router.replace('/'));
  expect(behind()).toEqual(['/']);
});

it('the next member has none of them behind their own', () => {
  open(setu);
  wander();
  become(out);
  act(() => router.push('/sign-in'));
  become(sample);
  act(() => router.replace('/account'));
  expect(behind().join()).not.toMatch(/boards|ai/);
});

it('a page opened by a link while the app was closed goes too', () => {
  open(setu, '/boards/b1/publish');
  become(out);
  expect(behind()).toEqual(['/']);
});

it('leaves a guest where they were when they sign in, and a member whose name changed', () => {
  open(out);
  act(() => router.push('/boards/b1/publish'));
  become(setu);
  become({ kind: 'signed_in', me: { id: 'setu', name: 'Setu' } });
  expect(pathNow()).toBe('/boards/b1/publish');
  expect(router.canGoBack()).toBe(true);
});

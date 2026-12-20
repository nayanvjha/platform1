import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { router, Stack, Tabs } from 'expo-router';
import { renderRouter } from 'expo-router/testing-library';
import { Text } from 'react-native';
import { AppBar } from '../AppBar';
import { RootBarContext } from './RootBarContext';
import { InboxSegments } from './InboxSegments';

/**
 * UX-02 FR-2 in the real router: Messages is a hidden tab and Updates is a stack screen over the
 * tabs, so moving between them must keep the tab shell and Back must leave the Inbox in one press.
 */
const app = (initialUrl: string) =>
  renderRouter(
    {
      _layout: () => <Stack screenOptions={{ headerShown: false }} />,
      '(tabs)/_layout': () => (
        <Tabs backBehavior="history" screenOptions={{ headerShown: false }} />
      ),
      '(tabs)/home': () => <Text>Home page</Text>,
      '(tabs)/messages': () => (
        <>
          <Text>Messages page</Text>
          <InboxSegments active="messages" />
        </>
      ),
      notifications: () => (
        <>
          <Text>Updates page</Text>
          <InboxSegments active="updates" />
        </>
      ),
    },
    { initialUrl },
  );

describe('Inbox segments in the real router', () => {
  it('moves Messages to Updates and back, and Back then leaves the Inbox', () => {
    const view = app('/home');
    act(() => router.navigate('/messages'));
    expect(view.getPathname()).toBe('/messages');
    fireEvent.press(screen.getByLabelText('Updates, 2 of 2'));
    expect(view.getPathname()).toBe('/notifications');
    expect(screen.getByText('Updates page')).toBeTruthy();
    fireEvent.press(screen.getByLabelText('Messages, 1 of 2'));
    expect(view.getPathname()).toBe('/messages');
    expect(screen.getByText('Messages page')).toBeTruthy();
    // The tab history is intact: Back leaves the Inbox for Home, not the app.
    act(() => router.back());
    expect(view.getPathname()).toBe('/home');
  });

  it('one Back from Updates returns to Messages', () => {
    const view = app('/home');
    act(() => router.navigate('/messages'));
    fireEvent.press(screen.getByLabelText('Updates, 2 of 2'));
    expect(view.getPathname()).toBe('/notifications');
    act(() => router.back());
    expect(view.getPathname()).toBe('/messages');
  });
});

describe('the Inbox bell replaces the notifications bell in a root bar', () => {
  const actions = [
    { icon: 'search' as const, label: 'Search', onPress: () => undefined },
    { icon: 'notifications' as const, label: 'Notifications', onPress: () => undefined },
  ];
  it('drops it only when the header carries the Inbox', () => {
    const bar = (inbox: boolean) =>
      render(
        <RootBarContext.Provider value={{ inbox }}>
          <AppBar variant="root" actions={actions} />
        </RootBarContext.Provider>,
      );
    const first = bar(true);
    expect(screen.getByLabelText('Search')).toBeTruthy();
    expect(screen.queryByLabelText('Notifications')).toBeNull();
    first.unmount();
    bar(false);
    expect(screen.getByLabelText('Notifications')).toBeTruthy();
  });
});

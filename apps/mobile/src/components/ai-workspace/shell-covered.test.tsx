/*
 * The full sheet covers the page (TalkBack walk, 27 Dec 2026): a screen reader must stay on the
 * conversation in front, not go on to the picture and the looks hidden behind it.
 */
import { act, render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { WorkspaceShell, type ShellControls } from './WorkspaceShell';

it('hides the page and its bar from a screen reader only while the sheet is full', () => {
  let sheet: ShellControls | null = null;
  render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 0, left: 0, right: 0, bottom: 0 },
      }}
    >
      <GestureHandlerRootView>
        <WorkspaceShell
          topBar={<Text>Room redesign</Text>}
          canvas={<Text>The picture</Text>}
          settings={(c) => {
            sheet = c;
            return <Text>The conversation</Text>;
          }}
          generate={<Text>Ask</Text>}
        />
      </GestureHandlerRootView>
    </SafeAreaProvider>,
  );
  expect(screen.getByText('Room redesign')).toBeTruthy();
  expect(screen.getByText('The picture')).toBeTruthy();

  act(() => sheet!.openFull());
  // The library leaves out what a screen reader cannot reach.
  const reach = { includeHiddenElements: false };
  expect(screen.queryByText('Room redesign', reach)).toBeNull();
  expect(screen.queryByText('The picture', reach)).toBeNull();
  expect(screen.getByText('The conversation', reach)).toBeTruthy();
  expect(screen.getByText('Ask', reach)).toBeTruthy();

  act(() => sheet!.rest());
  expect(screen.getByText('The picture', reach)).toBeTruthy();
});

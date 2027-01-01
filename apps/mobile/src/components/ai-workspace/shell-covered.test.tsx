/*
 * The full sheet covers the page (TalkBack walk, 27 Dec 2026): a screen reader must stay on the
 * conversation in front, not go on to the picture and the looks hidden behind it.
 */
import { act, render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { WorkspaceShell, type ShellControls } from './WorkspaceShell';
import { HoldPageStill } from './page-scroll';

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

it('lifts a resting sheet to half when the panel has something to show, and never lowers a full one', () => {
  let sheet: ShellControls | null = null;
  const shell = (key: string | null) => (
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 0, left: 0, right: 0, bottom: 0 },
      }}
    >
      <GestureHandlerRootView>
        <WorkspaceShell
          topBar={null}
          canvas={null}
          sheetRaiseKey={key}
          settings={(c) => {
            sheet = c;
            return <Text>Sofa</Text>;
          }}
          generate={null}
        />
      </GestureHandlerRootView>
    </SafeAreaProvider>
  );
  const snap = () =>
    (screen.getByTestId('ws-sheet-handle').props.accessibilityValue as { text: string }).text;
  const view = render(shell(null));
  const resting = snap();
  view.rerender(shell('object sofa'));
  const half = snap();
  expect(half).not.toBe(resting);
  expect(screen.getByText('Sofa', { includeHiddenElements: false })).toBeTruthy();
  act(() => sheet!.openFull());
  const full = snap();
  expect(full).not.toBe(half);
  view.rerender(shell('object rug'));
  expect(snap()).toBe(full);
  act(() => sheet!.rest());
  view.rerender(shell(null));
  expect(snap()).toBe(resting);
});

it('stays up for "Applied" and Undo while the new picture brings its marking tools', () => {
  const shell = (key: string | null, picture: string) => (
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 0, left: 0, right: 0, bottom: 0 },
      }}
    >
      <GestureHandlerRootView>
        <WorkspaceShell
          topBar={null}
          canvas={<HoldPageStill key={picture} />}
          sheetRaiseKey={key}
          settings={() => <Text>Undo</Text>}
          generate={null}
        />
      </GestureHandlerRootView>
    </SafeAreaProvider>
  );
  const snap = () =>
    (screen.getByTestId('ws-sheet-handle').props.accessibilityValue as { text: string }).text;
  const view = render(shell(null, 'first'));
  const resting = snap();
  view.rerender(shell('said 1 Applied', 'second'));
  const half = snap();
  expect(half).not.toBe(resting);
  // The picture drawn after that, with the same words still standing, does not lower it either.
  view.rerender(shell('said 1 Applied', 'third'));
  expect(snap()).toBe(half);
});

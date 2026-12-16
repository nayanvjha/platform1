import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { useState } from 'react';
import { Modal, Platform, Pressable, Text, type ModalProps } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { CLOSE_LIMIT_MS } from '@/lib/modal-turn';
import { BottomSheet, Dialog } from './Overlays';

jest.unmock('@/lib/modal-turn');

const frame = { x: 0, y: 0, width: 390, height: 844 };
const insets = { top: 47, left: 0, right: 0, bottom: 34 };

/** A menu sheet whose "Delete" closes it and opens the question in the same press. */
function Page({ questionFirst = false }: { questionFirst?: boolean }) {
  const [menu, setMenu] = useState(false);
  const [asking, setAsking] = useState(false);
  const question = (
    <Dialog
      key="q"
      visible={asking}
      title="Delete this canvas?"
      confirmLabel="Delete for good"
      cancelLabel="Keep it"
      onConfirm={() => setAsking(false)}
      onCancel={() => setAsking(false)}
    />
  );
  const sheet = (
    <BottomSheet key="m" visible={menu} onClose={() => setMenu(false)} title="Menu">
      <Pressable
        testID="delete"
        onPress={() => {
          setMenu(false);
          setAsking(true);
        }}
      />
    </BottomSheet>
  );
  return (
    <>
      <Pressable testID="open" onPress={() => setMenu(true)} />
      {questionFirst ? [question, sheet] : [sheet, question]}
      <Text>Page</Text>
    </>
  );
}

/** "Restore this version?" inside the history sheet; agreeing closes both at once. */
function History() {
  const [open, setOpen] = useState(true);
  const [asking, setAsking] = useState(false);
  return (
    <BottomSheet visible={open} onClose={() => setOpen(false)} title="History">
      <Pressable testID="restore" onPress={() => setAsking(true)} />
      <Dialog
        visible={asking}
        title="Restore this version?"
        confirmLabel="Restore"
        cancelLabel="Cancel"
        onConfirm={() => {
          setAsking(false);
          setOpen(false);
        }}
        onCancel={() => setAsking(false)}
      />
    </BottomSheet>
  );
}

const draw = (questionFirst = false) =>
  render(
    <SafeAreaProvider initialMetrics={{ frame, insets }}>
      <Page questionFirst={questionFirst} />
    </SafeAreaProvider>,
  );
/** What iOS would be asked to show now. */
const shown = () =>
  screen
    .UNSAFE_getAllByType(Modal)
    .filter((m) => m.props.visible)
    .map((m) => m.props.animationType as string);
const finishClosing = (kind: string) =>
  act(() => {
    const modal = screen.UNSAFE_getAllByType(Modal).find((m) => m.props.animationType === kind);
    (modal?.props as ModalProps | undefined)?.onDismiss?.({});
  });

describe('one sheet after another on iOS', () => {
  const os = Platform.OS;
  beforeEach(() => {
    jest.useFakeTimers();
    Platform.OS = 'ios';
  });
  afterEach(() => {
    // A modal taken off the page is closing too: let it finish before the next test.
    screen.unmount();
    act(() => void jest.runOnlyPendingTimers());
    jest.useRealTimers();
    Platform.OS = os;
  });

  it.each([false, true])(
    'opens the question only once the menu has gone (question first: %s)',
    (first) => {
      draw(first);
      fireEvent.press(screen.getByTestId('open'));
      expect(shown()).toEqual(['slide']);
      fireEvent.press(screen.getByTestId('delete'));
      expect(shown()).toEqual([]);
      finishClosing('slide');
      expect(shown()).toEqual(['fade']);
    },
  );

  it('closes the question inside a sheet first, then the sheet', () => {
    render(
      <SafeAreaProvider initialMetrics={{ frame, insets }}>
        <History />
      </SafeAreaProvider>,
    );
    fireEvent.press(screen.getByTestId('restore'));
    expect(shown()).toEqual(['slide', 'fade']);
    fireEvent.press(screen.getByText('Restore'));
    expect(shown()).toEqual(['slide']);
    finishClosing('fade');
    expect(shown()).toEqual([]);
  });

  it('closes the sheet alone when only the sheet is told to close', () => {
    render(
      <SafeAreaProvider initialMetrics={{ frame, insets }}>
        <History />
      </SafeAreaProvider>,
    );
    fireEvent.press(screen.getAllByLabelText('Close')[0]!);
    expect(shown()).toEqual([]);
  });

  it('does not wait for ever when iOS never says the menu has gone', () => {
    draw();
    fireEvent.press(screen.getByTestId('open'));
    fireEvent.press(screen.getByTestId('delete'));
    expect(shown()).toEqual([]);
    act(() => void jest.advanceTimersByTime(CLOSE_LIMIT_MS));
    expect(shown()).toEqual(['fade']);
  });

  it('does not wait on Android', () => {
    Platform.OS = 'android';
    draw();
    fireEvent.press(screen.getByTestId('open'));
    fireEvent.press(screen.getByTestId('delete'));
    expect(shown()).toEqual(['fade']);
  });
});

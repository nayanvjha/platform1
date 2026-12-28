import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { useState } from 'react';
import { ToolBar } from '@/components/canvas/CanvasChrome';
import { BarButton } from '@/components/canvas/MoodboardTopBar';

const mockDrawn: string[] = [];
jest.mock('@tatva/icons/native', () => ({
  Icon: ({ name }: { name: string }) => {
    mockDrawn.push(name);
    return null;
  },
}));

/** MB-04 AC-2: the editor is drawn on every change; its buttons are not, and still do the newest thing. */
describe('the moodboard editor bars', () => {
  it('draw their buttons again only when a button looks different, and a press runs the newest handler', () => {
    const did: string[] = [];
    let next = (_: number): void => undefined;
    function Editor() {
      const [n, setN] = useState(0);
      next = setN;
      return (
        <>
          <BarButton
            icon="undo"
            label="Undo"
            disabled={n > 1}
            onPress={() => did.push(`undo ${n}`)}
          />
          <ToolBar tools={[{ label: 'Add', icon: 'add', onPress: () => did.push(`add ${n}`) }]} />
        </>
      );
    }
    render(<Editor />);
    expect(mockDrawn).toEqual(['undo', 'add']);
    mockDrawn.length = 0;
    act(() => next(1));
    expect(mockDrawn).toEqual([]);
    fireEvent.press(screen.getByLabelText('Undo'));
    fireEvent.press(screen.getByLabelText('Add'));
    expect(did).toEqual(['undo 1', 'add 1']);
    act(() => next(2));
    expect(mockDrawn).toEqual(['undo']);
  });

  it('stop naming a step once it is undone', () => {
    const bar = (value: string | null) => (
      <BarButton icon="undo" label="Undo" value={value} onPress={() => undefined} />
    );
    render(bar('Moved Ivory'));
    expect(screen.getByLabelText('Undo').props.accessibilityValue).toMatchObject({
      text: 'Moved Ivory',
    });
    screen.rerender(bar(null));
    // Sent as empty, not left out: Android would go on saying "Moved Ivory".
    expect(screen.getByLabelText('Undo').props.accessibilityValue).toMatchObject({ text: '' });
  });
});

import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { ScrollView, Text as RNText, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { useState } from 'react';
import { Button } from './Button';
import { BottomSheet } from './Overlays';
import { Banner } from './States';
import { Text } from './Text';

const metrics = {
  frame: { x: 0, y: 0, width: 360, height: 800 },
  insets: { top: 24, bottom: 0, left: 0, right: 0 },
};

function Sheet({ plain }: { plain?: boolean }) {
  const [error, setError] = useState(false);
  return (
    <SafeAreaProvider initialMetrics={metrics}>
      <BottomSheet
        visible
        onClose={jest.fn()}
        title="Add a room"
        footer={<Button label="Save" onPress={() => setError(true)} />}
      >
        <Text>A long form</Text>
        {error && !plain ? <Banner tone="danger" title="No space for it" /> : null}
        {error && plain ? (
          <Text tone="danger" accessibilityLiveRegion="polite">
            No space for it
          </Text>
        ) : null}
      </BottomSheet>
    </SafeAreaProvider>
  );
}

describe('a problem that appears below the fold of a sheet', () => {
  const place = (_to: unknown, done: (x: number, y: number) => void) => done(0, 640);
  beforeEach(() => {
    jest.restoreAllMocks();
    (View.prototype as { measureLayout: unknown }).measureLayout = place;
    (RNText.prototype as { measureLayout: unknown }).measureLayout = place;
  });

  it.each([
    ['a danger banner', false],
    ['an announced danger line', true],
  ])('%s scrolls itself into view, once', (_, plain) => {
    const scrollTo = jest
      .spyOn(ScrollView.prototype, 'scrollTo')
      .mockImplementation(() => undefined);
    scrollTo.mockClear();
    render(<Sheet plain={plain} />);
    act(() => fireEvent.press(screen.getByRole('button', { name: 'Save' })));
    const line = plain
      ? screen.getByText('No space for it')
      : screen.UNSAFE_getByProps({ accessibilityRole: 'summary' });
    fireEvent(line, 'layout', { nativeEvent: {} });
    fireEvent(line, 'layout', { nativeEvent: {} });
    expect(scrollTo).toHaveBeenCalledTimes(1);
    expect(scrollTo).toHaveBeenCalledWith(expect.objectContaining({ y: 624 }));
  });

  it('a banner on a page, outside a sheet, is left alone', () => {
    render(<Banner tone="danger" title="No connection" />);
    expect(
      (screen.getByText('No connection').parent as { props?: { onLayout?: unknown } } | null)?.props
        ?.onLayout,
    ).toBeUndefined();
  });
});

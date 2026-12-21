import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { BottomSheet } from '../Overlays';
import { SHEET_STATUS_COPY, SheetActionRow, SheetBody, SheetGroup, SheetStatus } from './SheetKit';

// UX-03 sheet kit: the rows and states SaveShareSheet (AI-12) and ProductsSheet (MB-06) need.
const noop = () => {};

describe('SheetStatus', () => {
  it('loading is one busy element named Loading, with placeholder rows', () => {
    jest.useFakeTimers();
    render(<SheetStatus kind="loading" line="Loading the products" />);
    // The kit's short delay before placeholders, so a quick answer never flashes.
    act(() => jest.advanceTimersByTime(1000));
    const busy = screen.getByLabelText('Loading the products');
    expect(busy.props.accessibilityState).toEqual({ busy: true });
    expect(SHEET_STATUS_COPY.loading).toBe('Loading');
    expect(screen.getByTestId('sheet-status-rows', { includeHiddenElements: true })).toBeTruthy();
    jest.useRealTimers();
  });

  it('failed says the work is safe and offers Retry only when the sheet can retry', () => {
    const onRetry = jest.fn();
    const { rerender } = render(<SheetStatus kind="failed" onRetry={onRetry} />);
    expect(screen.getByText('Could not load this. Your work is safe.')).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: 'Retry' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
    rerender(<SheetStatus kind="failed" />);
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
  });

  it('offline and empty use the sheet own words when given, announced politely', () => {
    const { rerender } = render(
      <SheetStatus kind="offline" line="Connect to the internet to see the products." />,
    );
    expect(screen.getByText('Connect to the internet to see the products.')).toBeTruthy();
    expect(screen.getByTestId('sheet-status').props.accessibilityLiveRegion).toBe('polite');
    rerender(<SheetStatus kind="empty" line="No products on this moodboard yet." />);
    expect(screen.getByText('No products on this moodboard yet.')).toBeTruthy();
  });
});

describe('SheetActionRow', () => {
  it('is a button and its line; pressing runs the action', () => {
    const onPress = jest.fn();
    render(
      <SheetActionRow
        label="Keep"
        says="Saved to your designs. Only you can see it."
        onPress={onPress}
        testID="row-keep"
      />,
    );
    fireEvent.press(screen.getByRole('button', { name: 'Keep' }));
    expect(onPress).toHaveBeenCalled();
    expect(screen.getByText('Saved to your designs. Only you can see it.')).toBeTruthy();
  });

  it('done replaces the button with its line', () => {
    render(<SheetActionRow label="Keep" says="Saved." onPress={noop} done="Kept" />);
    expect(screen.queryByRole('button', { name: 'Keep' })).toBeNull();
    expect(screen.getByText('Kept')).toBeTruthy();
  });

  it('disabled always says why, in the app look and the workspace look', () => {
    const reason = 'Sharing waits until the picture is checked.';
    const { rerender } = render(
      <SheetActionRow
        label="Share"
        says="Anyone with the link."
        onPress={noop}
        disabled
        reason={reason}
      />,
    );
    expect(screen.getByRole('button', { name: 'Share' }).props.accessibilityState).toMatchObject({
      disabled: true,
    });
    expect(screen.getByText(reason)).toBeTruthy();
    rerender(
      <SheetActionRow
        workspace
        label="Share"
        says="Anyone with the link."
        onPress={noop}
        disabled
        reason={reason}
        testID="row-share"
      />,
    );
    expect(screen.getByTestId('row-share-reason')).toBeTruthy();
    expect(screen.getByText(reason)).toBeTruthy();
  });
});

describe('in a sheet', () => {
  it('a grouped list reads the sheet title first, then each group header with its count', () => {
    const metrics = {
      frame: { x: 0, y: 0, width: 390, height: 844 },
      insets: { top: 0, left: 0, right: 0, bottom: 0 },
    };
    render(
      <SafeAreaProvider initialMetrics={metrics}>
        <BottomSheet visible onClose={noop} title="What is on this moodboard">
          <SheetBody>
            <SheetGroup title="Kitchen" count={2}>
              {null}
            </SheetGroup>
          </SheetBody>
        </BottomSheet>
      </SafeAreaProvider>,
    );
    const order = screen.getAllByRole('header');
    expect(order[0]).toBe(screen.getByRole('header', { name: 'What is on this moodboard' }));
    expect(order.indexOf(screen.getByRole('header', { name: 'Kitchen (2)' }))).toBeGreaterThan(0);
  });
});

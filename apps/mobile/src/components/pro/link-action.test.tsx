import { render, screen } from '@testing-library/react-native';
import { StyleSheet, type ViewStyle } from 'react-native';
import { LinkAction } from './parts';

it('a one word link answers a touch at least 48 by 48', () => {
  render(<LinkAction label="Edit" onPress={jest.fn()} />);
  const { hitSlop, style } = screen.getByRole('button', { name: 'Edit' }).props as {
    hitSlop: { top: number; bottom: number; left: number; right: number };
    style: ViewStyle;
  };
  const drawnHigh = Number(StyleSheet.flatten(style).minHeight);
  // "Edit" was 36 wide on the RMX3782 (27 Dec 2026).
  expect(drawnHigh + hitSlop.top + hitSlop.bottom).toBeGreaterThanOrEqual(48);
  expect(36 + hitSlop.left + hitSlop.right).toBeGreaterThanOrEqual(48);
});

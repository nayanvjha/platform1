import { render, screen } from '@testing-library/react-native';
import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import { OutputLevelBadge } from '../ai/OutputLevelBadge';
import { WsButton, WsChips, WsSegmented } from './ws-kit';

// AI-08 AC-9 and AI-12 AC-8 (found on the RMX3782, 26 Dec 2026): the workspace controls were drawn
// 44 high with nothing added round them. Android asks for 48.

const OPTIONS = [
  { value: 'a', label: 'Walls' },
  { value: 'b', label: 'Floor' },
] as const;

it('every shared workspace control is at least 48 high', () => {
  render(
    <>
      <WsButton label="Compare" small onPress={() => undefined} />
      <WsButton label="Save design" onPress={() => undefined} />
      <WsChips label="Part" options={OPTIONS} value="a" onChange={() => undefined} />
      <WsSegmented label="Kind" options={OPTIONS} value="a" onChange={() => undefined} />
      <OutputLevelBadge level={1} quiet />
    </>,
  );
  const controls = [...screen.getAllByRole('button'), ...screen.getAllByRole('radio')];
  expect(controls).toHaveLength(7);
  for (const control of controls) {
    const style = StyleSheet.flatten(control.props.style as StyleProp<ViewStyle>);
    expect(style.minHeight).toBeGreaterThanOrEqual(48);
  }
});

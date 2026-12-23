import { render, screen } from '@testing-library/react-native';
import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import { Button } from './Button';

/** U2: a small button draws 40 high and takes touches over 48, without reaching sideways. */
describe('Button size="sm"', () => {
  it('has a 48 dp touch height and no sideways slop', () => {
    render(<Button label="Remove" size="sm" fullWidth={false} onPress={() => undefined} />);
    const b = screen.getByRole('button', { name: 'Remove' });
    const style = StyleSheet.flatten(b.props.style as StyleProp<ViewStyle>);
    expect(style?.minHeight).toBe(40);
    expect(b.props.hitSlop).toEqual({ top: 4, bottom: 4 });
  });
});

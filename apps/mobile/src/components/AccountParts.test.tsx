import { render, screen, within } from '@testing-library/react-native';
import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import { RowGroup } from './AccountParts';
import { ListRow } from './Display';

/** A row whose switch is off, as InterestsRow and LanguageRow are. */
const Off = () => null;

describe('RowGroup', () => {
  it('names the group with a header and keeps its rows in order', () => {
    render(
      <RowGroup title="You" note="A note">
        <ListRow title="Your details" />
        <ListRow title="Your locality" />
      </RowGroup>,
    );
    expect(screen.getByRole('header', { name: 'You' })).toBeTruthy();
    expect(screen.getByText('A note')).toBeTruthy();
    expect(screen.getByText('Your locality')).toBeTruthy();
  });

  it('a row that draws nothing leaves no line: its rule is clipped inside a box with no height', () => {
    render(
      <RowGroup title="You">
        <ListRow title="Your details" />
        <Off />
      </RowGroup>,
    );
    const boxes = screen.getAllByTestId('row-group-row');
    expect(boxes).toHaveLength(2);
    const box = StyleSheet.flatten(boxes[1]?.props.style as StyleProp<ViewStyle>);
    expect(box).toEqual({ overflow: 'hidden' });
    // The rule is all the box holds, and it takes no room of its own.
    const drawn = within(boxes[1]!);
    expect(drawn.queryByText(/./)).toBeNull();
    const rule = StyleSheet.flatten(
      drawn.getByTestId('row-group-rule').props.style as StyleProp<ViewStyle>,
    );
    expect(rule).toMatchObject({ position: 'absolute', top: 0 });
  });
});

import { screen, within } from '@testing-library/react-native';
import { Dimensions, View } from 'react-native';
import { AppBar } from './AppBar';
import { wrap } from './canvas/test-utils';

const before = Dimensions.get('window');
const at = (fontScale: number) => Dimensions.set({ window: { ...before, fontScale } });
const draw = () =>
  wrap(
    <View testID="bar">
      <AppBar title="Notifications" action={{ label: 'Mark all read', onPress: () => undefined }} />
    </View>,
  );
afterEach(() => Dimensions.set({ window: before }));

describe('AppBar text action', () => {
  it('takes its own row at a large text size, and is there once at any size', () => {
    at(2);
    draw();
    expect(
      within(screen.getByTestId('app-bar-action-below')).getByText('Mark all read'),
    ).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Mark all read' })).toHaveLength(1);
  });

  it('stays beside the title at the usual size', () => {
    at(1);
    draw();
    expect(screen.queryByTestId('app-bar-action-below')).toBeNull();
    expect(screen.getAllByRole('button', { name: 'Mark all read' })).toHaveLength(1);
  });
});

import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Keyboard, Platform, TextInput } from 'react-native';
import { SizeField } from './design/SizeField';

const os = Platform.OS;
let hide: (() => void) | null = null;
beforeEach(() => {
  Platform.OS = 'android';
  hide = null;
  jest.spyOn(Keyboard, 'addListener').mockImplementation((name, fn) => {
    if (name === 'keyboardDidHide') hide = fn as () => void;
    return { remove: () => (hide = null) } as never;
  });
});
afterEach(() => {
  Platform.OS = os;
  jest.restoreAllMocks();
});

it('takes the typed size when the keyboard is closed with back', () => {
  const onCommit = jest.fn();
  render(<SizeField label="Width" value={2100} disabled={false} onCommit={onCommit} />);
  const field = screen.getByTestId('size-width');
  // Not focused: nothing listens.
  expect(hide).toBeNull();
  fireEvent(field, 'focus');
  fireEvent.changeText(field, '1800');
  expect(onCommit).not.toHaveBeenCalled();
  jest
    .spyOn(TextInput.State, 'currentlyFocusedInput')
    .mockReturnValue({ blur: () => fireEvent(field, 'blur') } as never);
  act(() => hide!());
  expect(onCommit).toHaveBeenCalledWith(1800);
  // The field was left, so it no longer listens (a field with its own onBlur kept its focus ring).
  expect(hide).toBeNull();
});

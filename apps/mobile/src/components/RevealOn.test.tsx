import { render } from '@testing-library/react-native';
import { Text } from 'react-native';
import { SheetReveal } from '@/lib/sheet-reveal';
import { RevealOn } from './RevealOn';

it('moves to the field on every press that names it, and at no other time', () => {
  const reveal = jest.fn();
  const at = (press: number) => (
    <SheetReveal.Provider value={reveal}>
      <RevealOn press={press}>
        <Text>Field</Text>
      </RevealOn>
    </SheetReveal.Provider>
  );
  const view = render(at(0));
  expect(reveal).not.toHaveBeenCalled();
  view.rerender(at(1));
  expect(reveal).toHaveBeenCalledTimes(1);
  view.rerender(at(1));
  expect(reveal).toHaveBeenCalledTimes(1);
  view.rerender(at(2));
  expect(reveal).toHaveBeenCalledTimes(2);
  // The next press found another field missing.
  view.rerender(at(0));
  expect(reveal).toHaveBeenCalledTimes(2);
});

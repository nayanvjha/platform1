import { render } from '@testing-library/react-native';
import { SheetReveal } from '@/lib/sheet-reveal';
import { SettingsPanel } from './SettingsPanel';

// AI-02 (phone, 30 Dec 2026): "Change what stays" opened the panel at its top, nine swipes away.
type Props = React.ComponentProps<typeof SettingsPanel>;

it('"Change what stays" scrolls to What stays once for each press', () => {
  const reveal = jest.fn();
  const shown = jest.fn();
  const at = (staysAsked: number) => (
    <SheetReveal.Provider value={reveal}>
      <SettingsPanel
        {...({ draft: {}, onChange: jest.fn(), disabled: false } as unknown as Props)}
        staysAsked={staysAsked}
        onStaysShown={shown}
      />
    </SheetReveal.Provider>
  );
  const view = render(at(0));
  expect(reveal).not.toHaveBeenCalled();
  view.rerender(at(1));
  expect(reveal).toHaveBeenCalledTimes(1);
  expect(shown).toHaveBeenCalledTimes(1);
  view.rerender(at(0));
  expect(reveal).toHaveBeenCalledTimes(1);
  view.unmount();
  // The conversation was open: the panel is drawn with the press already made.
  render(at(1));
  expect(reveal).toHaveBeenCalledTimes(2);
});

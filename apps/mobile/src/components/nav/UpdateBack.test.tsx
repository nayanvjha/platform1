import { fireEvent, render, screen } from '@testing-library/react-native';
import { ForceUpdateScreen } from '../States';

describe('update screen back path (UX-01 dead end P1, UX-02 FR-8)', () => {
  it('offers "Not now" when it was opened by a notice, and not when forced', () => {
    const back = jest.fn();
    const { rerender } = render(<ForceUpdateScreen onUpdate={() => {}} onBack={back} />);
    fireEvent.press(screen.getByText('Not now'));
    expect(back).toHaveBeenCalledTimes(1);
    rerender(<ForceUpdateScreen onUpdate={() => {}} />);
    expect(screen.queryByText('Not now')).toBeNull();
  });
});

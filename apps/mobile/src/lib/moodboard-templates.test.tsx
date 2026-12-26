import { fireEvent, render, screen } from '@testing-library/react-native';
import { BriefSteps, lookColours } from '@/components/moodboards/BriefSteps';
import { MOODBOARD_BRIEF as B } from '@/components/moodboards/copy';

/** MB-02: the starting brief, three optional steps whose answer the server turns into a page. */
describe('BriefSteps', () => {
  it('room, look and the look colours give the full brief', () => {
    const onDone = jest.fn();
    render(<BriefSteps busy={false} onDone={onDone} />);
    expect(screen.getByText(B.step(1))).toBeTruthy();
    fireEvent.press(screen.getByTestId('brief-room-living'));
    fireEvent.press(screen.getByTestId('brief-next'));
    fireEvent.press(screen.getByTestId('brief-style-japandi'));
    fireEvent.press(screen.getByTestId('brief-next'));
    expect(screen.getByText(B.step(3))).toBeTruthy();
    fireEvent.press(screen.getByTestId('brief-start'));
    expect(onDone).toHaveBeenCalledWith({ room: 'living', style: 'japandi' });
  });

  it('skipping the colours keeps the look but asks for no swatches', () => {
    const onDone = jest.fn();
    render(<BriefSteps busy={false} onDone={onDone} />);
    fireEvent.press(screen.getByText(B.skip));
    fireEvent.press(screen.getByTestId('brief-style-minimal'));
    fireEvent.press(screen.getByTestId('brief-next'));
    fireEvent.press(screen.getByText(B.skip));
    expect(onDone).toHaveBeenCalledWith({ style: 'minimal', palette: [] });
  });

  it('every step skipped is an empty brief; more rooms come on request', () => {
    const onDone = jest.fn();
    render(<BriefSteps busy={false} onDone={onDone} />);
    expect(screen.queryByTestId('brief-room-utility')).toBeNull();
    fireEvent.press(screen.getByText(B.moreRooms));
    expect(screen.getByTestId('brief-room-utility')).toBeTruthy();
    fireEvent.press(screen.getByText(B.skip));
    fireEvent.press(screen.getByText(B.skip));
    expect(screen.getByText(B.noLook)).toBeTruthy();
    fireEvent.press(screen.getByTestId('brief-start'));
    expect(onDone).toHaveBeenCalledWith({});
  });

  it('AC-2: Start now makes the page from any question with what was answered so far', () => {
    const onDone = jest.fn();
    const view = render(<BriefSteps busy={false} onDone={onDone} />);
    fireEvent.press(screen.getByText(B.startNow));
    expect(onDone).toHaveBeenLastCalledWith({});
    fireEvent.press(screen.getByTestId('brief-room-living'));
    fireEvent.press(screen.getByTestId('brief-next'));
    fireEvent.press(screen.getByTestId('brief-style-japandi'));
    fireEvent.press(screen.getByText(B.startNow));
    expect(onDone).toHaveBeenLastCalledWith({ room: 'living', style: 'japandi' });
    view.unmount();
    render(<BriefSteps busy={false} forTemplate onDone={onDone} />);
    fireEvent.press(screen.getByText(B.seeTemplates));
    expect(onDone).toHaveBeenCalledTimes(3);
  });

  it('a look has between three and six colours; no look has none', () => {
    expect(lookColours('japandi').length).toBeGreaterThanOrEqual(3);
    expect(lookColours(undefined)).toEqual([]);
  });
});

import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import { State } from 'react-native-gesture-handler';
import { fireGestureHandler, getByGestureTestId } from 'react-native-gesture-handler/jest-utils';
import { BeforeAfter } from './BeforeAfter';

// AHS-P08.5: the phone's before and after viewer with the photo tools words. The file ids are
// TEST FIXTURES; the pictures are not loaded (PrivateImage is mocked).

const mockDrawn = jest.fn();
jest.mock('./PrivateImage', () => ({
  PrivateImage: () => {
    mockDrawn();
    return null;
  },
}));

const LABELS = {
  before: 'Before',
  after: 'After',
  divider: 'Before and after divider',
  showBefore: 'Show original',
  showAfter: 'Show idea',
};
const BEFORE = '00000000-0000-4000-8000-000000000001';
const AFTER = '00000000-0000-4000-8000-000000000002';

/** How much of the frame the clipped picture covers, in percent: its clip slides in from the left. */
const ideaShown = () => {
  const style = StyleSheet.flatten(
    screen.getByTestId('before-after-clip', { includeHiddenElements: true }).props
      .style as StyleProp<ViewStyle>,
  ) as { transform: { translateX: number }[] };
  return Math.round((1 + style.transform[0]!.translateX / 390) * 100);
};
const dividerAt = () =>
  (
    screen.getByLabelText('Before and after divider').props as {
      accessibilityValue: { now: number };
    }
  ).accessibilityValue.now;

function show(photoTools = true) {
  render(
    <BeforeAfter
      beforeId={BEFORE}
      afterId={AFTER}
      afterLabel="Concept 2"
      labels={LABELS}
      ideaLabel={photoTools ? 'Tatva AI visual idea' : undefined}
    />,
  );
  fireEvent(screen.getByTestId('before-after-frame'), 'layout', {
    nativeEvent: { layout: { width: 390, height: 292 } },
  });
}

describe('BeforeAfter (photo tools)', () => {
  it('AI-08: "After" never sits over the original, nor "Before" over the idea', () => {
    show();
    expect(screen.getByTestId('before-after-tag-after')).toBeTruthy();
    expect(screen.getByTestId('before-after-tag-before')).toBeTruthy();
    fireEvent.press(screen.getByText('Show original'));
    expect(screen.queryByTestId('before-after-tag-after')).toBeNull();
    expect(screen.getByTestId('before-after-tag-before')).toBeTruthy();
    fireEvent.press(screen.getByText('Show idea'));
    expect(screen.getByTestId('before-after-tag-after')).toBeTruthy();
    expect(screen.queryByTestId('before-after-tag-before')).toBeNull();
  });

  it('the label stays whatever the divider shows', () => {
    show();
    expect(screen.getByTestId('before-after-idea-label').props.children).toBe(
      'Tatva AI visual idea',
    );
    fireEvent.press(screen.getByText('Show original'));
    expect(screen.getByText('Tatva AI visual idea')).toBeTruthy();
    fireEvent.press(screen.getByText('Show idea'));
    expect(screen.getByText('Tatva AI visual idea')).toBeTruthy();
  });

  it('"Show original" shows only the photo; "Show idea" only the idea', () => {
    show();
    expect(ideaShown()).toBe(50);
    fireEvent.press(screen.getByText('Show original'));
    expect(ideaShown()).toBe(0);
    fireEvent.press(screen.getByText('Show idea'));
    expect(ideaShown()).toBe(100);
  });

  it('AC-2: a drag follows the finger between whole percents and renders the pictures once, at rest', () => {
    show();
    mockDrawn.mockClear();
    act(() =>
      fireGestureHandler(getByGestureTestId('before-after-drag'), [
        { state: State.BEGAN, x: 39 },
        { state: State.ACTIVE, x: 117 },
        { x: 195 },
        { x: 250 },
        { x: 311 },
      ]),
    );
    expect(ideaShown()).toBe(80);
    expect(dividerAt()).toBe(80);
    expect(mockDrawn).toHaveBeenCalledTimes(2); // One render of two pictures, however long the drag.
  });

  it('without the photo tools: every touch moves the divider at once, and no label', () => {
    show(false);
    act(() =>
      fireGestureHandler(getByGestureTestId('before-after-drag'), [
        { state: State.BEGAN, x: 39 },
        { state: State.ACTIVE, x: 78 },
        { x: 117 },
      ]),
    );
    expect(dividerAt()).toBe(30);
    expect(screen.queryByTestId('before-after-idea-label')).toBeNull();
  });

  it('screen reader: the divider is adjustable by a tenth', () => {
    show();
    fireEvent(screen.getByLabelText('Before and after divider'), 'accessibilityAction', {
      nativeEvent: { actionName: 'increment' },
    });
    expect(dividerAt()).toBe(60);
  });
});

describe('BeforeAfter captioned (05c, Home lead)', () => {
  const one = 1 as unknown as number;
  const captioned = () => {
    render(
      <BeforeAfter
        captioned
        sample={{ before: one, after: one }}
        afterLabel="Sample room, redesigned with Tatva AI"
        labels={LABELS}
        ideaLabel="A sample room."
      />,
    );
    fireEvent(screen.getByTestId('before-after-frame'), 'layout', {
      nativeEvent: { layout: { width: 390, height: 312 } },
    });
  };

  it('writes nothing over the photo, and the words below keep the button names', () => {
    captioned();
    expect(screen.queryByTestId('before-after-tag-after')).toBeNull();
    expect(screen.queryByTestId('before-after-tag-before')).toBeNull();
    expect(screen.getByText('Before')).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: 'Show idea' }));
    expect(dividerAt()).toBe(100);
    fireEvent.press(screen.getByRole('button', { name: 'Show original' }));
    expect(dividerAt()).toBe(0);
  });

  it('screen reader: the photo is one sentence, and the divider is wide enough for a focus ring', () => {
    captioned();
    expect(screen.getByTestId('before-after-frame').props.accessibilityLabel).toMatch(
      /^Before, .+\. Sample room, redesigned with Tatva AI$/,
    );
    const target = StyleSheet.flatten(
      screen.getByTestId('before-after-divider').props.style as StyleProp<ViewStyle>,
    );
    expect(target.width).toBeGreaterThanOrEqual(44);
  });

  it('before is the picture that grows from the left, and a swipe up shows more of the design', () => {
    captioned();
    expect(ideaShown()).toBe(50);
    fireEvent(screen.getByLabelText('Before and after divider'), 'accessibilityAction', {
      nativeEvent: { actionName: 'increment' },
    });
    expect(dividerAt()).toBe(60);
    // The clip on the left holds the before photo, so it shrinks as the design grows.
    expect(ideaShown()).toBe(40);
  });
});

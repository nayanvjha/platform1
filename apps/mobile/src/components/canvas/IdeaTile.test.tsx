import { act, fireEvent, screen, within } from '@testing-library/react-native';
import { Image, StyleSheet, type TextStyle } from 'react-native';
import { rgbaToThumbHash } from 'thumbhash';
import { IdeaTile } from './IdeaTile';
import { hitArea, pressedStyle, styleOf, TARGET, wrap } from './test-utils';

let mockScale = 1;
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => ({ width: 360, height: 800, scale: 3, fontScale: mockScale }),
}));
const mockReduce = { value: false };
jest.mock('@/lib/use-reduced-motion', () => ({ useReducedMotion: () => mockReduce.value }));

const image = { uri: 'https://example.test/w400/a.webp', width: 1200, height: 1600 };
const base = {
  image,
  room: 'Bedroom',
  professional: 'Kavya R.',
  width: 180,
  onPress: jest.fn(),
  onSave: jest.fn(),
};

afterEach(() => {
  jest.useRealTimers();
  mockReduce.value = false;
  mockScale = 1;
  jest.clearAllMocks();
});

describe('IdeaTile', () => {
  it('is named "{room}, by {professional}, not saved" and opens the idea on press', () => {
    wrap(<IdeaTile {...base} />);
    const tile = screen.getByRole('button', { name: 'Bedroom, by Kavya R., not saved' });
    fireEvent.press(tile);
    expect(base.onPress).toHaveBeenCalledTimes(1);
  });

  it('puts the caption under the tile in two lines: room, then maker (resolution R1)', () => {
    wrap(<IdeaTile {...base} />);
    expect(screen.getByText('Bedroom')).toBeTruthy();
    expect(screen.getByText('Kavya R.')).toBeTruthy();
  });

  it('at large text a tile with no title gives its name and its level line a second line', () => {
    // Collections, 27 Dec: "Level 1: Visual idea only" read "Level 1: Visual id..." at 1.3.
    mockScale = 1.3;
    wrap(
      <IdeaTile
        {...base}
        onSave={undefined}
        room="Kitchen 1 in white"
        professional="Level 1: Visual idea only"
      />,
    );
    expect(screen.getByText('Kitchen 1 in white').props.numberOfLines).toBe(2);
    expect(screen.getByText('Level 1: Visual idea only').props.numberOfLines).toBe(2);
  });

  it('032: a title takes the room’s place on up to two lines; without one nothing changes', () => {
    const { rerender } = wrap(<IdeaTile {...base} title="Warm kitchen" />);
    expect(screen.getByText('Warm kitchen').props.numberOfLines).toBe(2);
    expect(screen.queryByText('Bedroom')).toBeNull();
    // Collections and Studio designs give no title and keep their one quiet line; so does "".
    for (const title of [undefined, '']) {
      rerender(<IdeaTile {...base} title={title} />);
      expect(screen.getByText('Bedroom').props.numberOfLines).toBe(1);
      const weight = (words: string) =>
        StyleSheet.flatten(screen.getByText(words).props.style as TextStyle).fontFamily;
      expect(weight('Bedroom')).toBe(weight('Kavya R.'));
    }
  });

  it('at large text the title and maker get the whole width, below the save button', () => {
    const caption = () => styleOf(screen.getByTestId('idea-caption')).paddingRight;
    const tile = <IdeaTile {...base} title="Limewashed terrace" source="Licensed photo" />;
    const { rerender } = wrap(tile);
    expect(caption()).toBe(48);
    mockScale = 1.3;
    rerender(<IdeaTile {...base} title="Limewashed terrace" source="Licensed photo" room="Hall" />);
    expect(caption()).toBe(8);
    // The source keeps clear of the button and is as tall as it, so the title starts below it.
    const origin = styleOf(screen.getByTestId('idea-origin'));
    expect(origin).toMatchObject({ paddingRight: 48, minHeight: 48 });
    expect(screen.getByText('Limewashed terrace').props.numberOfLines).toBe(3);
  });

  it('PT-03: says the source first, shows it under the photo, and the maker with the place', () => {
    const onProfessional = jest.fn();
    wrap(
      <IdeaTile
        {...base}
        source="Real project"
        place="Sector 56"
        onProfessional={onProfessional}
      />,
    );
    const tile = screen.getByRole('button', {
      name: 'Real project. Bedroom, by Kavya R., Sector 56, not saved',
    });
    expect(screen.getByTestId('idea-source-corner')).toBeTruthy();
    expect(screen.getByText('Real project')).toBeTruthy();
    // A tap on the maker opens the profile, not the idea.
    fireEvent.press(screen.getByRole('link', { name: 'Kavya R.' }));
    expect(onProfessional).toHaveBeenCalledTimes(1);
    expect(base.onPress).not.toHaveBeenCalled();
    fireEvent.press(tile);
    expect(base.onPress).toHaveBeenCalledTimes(1);
  });

  it('PT-03: the source label and "Sample" sit under the photo, never on it (no words over photographs)', () => {
    wrap(<IdeaTile {...base} source="Licensed photograph" sample />);
    const photo = screen.getByTestId('idea-photo');
    const labels = screen.getByTestId('idea-source-corner');
    // "Sample" leads and the line wraps once, so it is never the part cut (phone walk, 23 Dec 2026).
    expect(within(labels).getByText('Sample · Licensed photograph').props.numberOfLines).toBe(2);
    expect(within(photo).queryByText(/Licensed photograph/)).toBeNull();
    expect(within(photo).queryByText(/Sample/)).toBeNull();
  });

  it('PT-03: without a source the tile is exactly as before', () => {
    wrap(<IdeaTile {...base} />);
    expect(screen.queryByTestId('idea-source-corner')).toBeNull();
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('PT-03 AC-7: each of 20 sampled tiles names its picture and its caption aloud', () => {
    for (let n = 0; n < 20; n++) {
      const room = `Room ${n}`;
      const maker = `Maker ${n}`;
      const source = n % 2 ? 'Real project' : undefined;
      const place = n % 3 ? `Sector ${n}` : null;
      const title = n % 5 === 0 ? `Fixture home ${n}` : undefined;
      const { unmount } = wrap(
        <IdeaTile
          {...base}
          room={room}
          professional={maker}
          source={source}
          place={place}
          title={title}
        />,
      );
      const by = place ? `${maker}, ${place}` : maker;
      // The photo sits inside the tile's button, so the button's name is its text alternative.
      const name = `${source ? `${source}. ` : ''}${title ? `${title}, ` : ''}${room}, by ${by}, not saved`;
      expect(within(screen.getByRole('button', { name })).getByTestId('idea-photo')).toBeTruthy();
      expect(screen.getByText(title ?? room)).toBeTruthy();
      expect(screen.getByText(by)).toBeTruthy();
      unmount();
    }
  });

  it('reserves its exact height from the stored size before the image loads', () => {
    wrap(<IdeaTile {...base} />);
    const photo = styleOf(screen.getByTestId('idea-photo'));
    expect(photo.width).toBe(180);
    expect(photo.height).toBeCloseTo(180 / (3 / 4)); // 3:4 portrait, 240
  });

  it('clamps a 9:16 photograph to 3:4 and a very wide one to 4:3', () => {
    const { rerender } = wrap(
      <IdeaTile {...base} image={{ ...image, width: 900, height: 1600 }} />,
    );
    expect(styleOf(screen.getByTestId('idea-photo')).height).toBeCloseTo(240);
    rerender(<IdeaTile {...base} image={{ ...image, width: 2100, height: 900 }} />);
    expect(styleOf(screen.getByTestId('idea-photo')).height).toBeCloseTo(180 / (4 / 3));
  });

  it('saves from a 44 point control with its own name, and says when it is saved', () => {
    jest.useFakeTimers();
    const { rerender } = wrap(<IdeaTile {...base} />);
    const save = screen.getByRole('button', { name: 'Save Bedroom to a board' });
    expect(hitArea(save).w).toBeGreaterThanOrEqual(TARGET);
    expect(hitArea(save).h).toBeGreaterThanOrEqual(TARGET);
    fireEvent.press(save);
    // CM-3: the finger is answered before the save panel is drawn.
    expect(save.props.accessibilityState).toMatchObject({ busy: true });
    expect(base.onSave).not.toHaveBeenCalled();
    act(() => jest.advanceTimersByTime(20));
    expect(base.onSave).toHaveBeenCalledTimes(1);
    act(() => jest.advanceTimersByTime(1000));
    expect(
      screen.getByRole('button', { name: 'Save Bedroom to a board' }).props.accessibilityState,
    ).toMatchObject({ busy: false });
    expect(base.onPress).not.toHaveBeenCalled();

    rerender(<IdeaTile {...base} saved />);
    expect(screen.getByRole('button', { name: 'Bedroom, by Kavya R., saved' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Bedroom is saved. Change board' })).toBeTruthy();
  });

  it("the maker's name takes touches over 48 dp and opens the maker, not the idea (OX-8)", () => {
    const onProfessional = jest.fn();
    wrap(<IdeaTile {...base} onProfessional={onProfessional} />);
    const maker = screen.getByTestId('idea-tile-maker');
    const words = StyleSheet.flatten(within(maker).getByText(/./).props.style as TextStyle);
    const slop = maker.props.hitSlop as { top: number; bottom: number };
    expect(Number(words.lineHeight) + slop.top + slop.bottom).toBeGreaterThanOrEqual(48);
    fireEvent.press(maker);
    expect(onProfessional).toHaveBeenCalledTimes(1);
    expect(base.onPress).not.toHaveBeenCalled();
  });

  it('Save stands beside the caption, not over the photo, and the words keep clear of it', () => {
    const { rerender } = wrap(<IdeaTile {...base} aiTag />);
    const photo = within(screen.getByTestId('idea-photo'));
    expect(photo.queryByRole('button')).toBeNull();
    expect(photo.queryByLabelText('Made with Tatva AI')).toBeNull();
    // The photo is 240 tall (3:4 at 180 wide): Save starts where it ends.
    expect(styleOf(screen.getByTestId('idea-save')).top).toBeCloseTo(240);
    const pad = () => styleOf(screen.getByTestId('idea-caption')).paddingRight;
    expect(pad()).toBeGreaterThanOrEqual(48);
    // 48 dp here, above the app's usual 44, with the same icon.
    const save = within(screen.getByTestId('idea-save')).getByRole('button');
    expect(hitArea(save)).toEqual({ w: 48, h: 48 });
    rerender(<IdeaTile {...base} onSave={undefined} />);
    expect(screen.queryByTestId('idea-save')).toBeNull();
    expect(pad()).toBeLessThan(TARGET);
  });

  it('shows the blurred thumbhash under the photo when it has one, and nothing flat or shimmering', () => {
    const rgba = new Uint8Array(4 * 4 * 4).fill(200);
    const hash = Buffer.from(rgbaToThumbHash(4, 4, rgba)).toString('base64');
    wrap(<IdeaTile {...base} image={{ ...image, placeholderHash: hash }} />);
    const uris = screen
      .UNSAFE_getAllByType(Image)
      .map((i) => (i.props.source as { uri: string }).uri);
    expect(uris[0]!.startsWith('data:image/png;base64,')).toBe(true);
    expect(uris[1]).toBe(image.uri);
  });

  it('draws only the photo on sunken ground when there is no hash', () => {
    wrap(<IdeaTile {...base} />);
    expect(screen.UNSAFE_getAllByType(Image)).toHaveLength(1);
  });

  it('shows "Tap to try again" when the image fails, and a press retries instead of opening', () => {
    wrap(<IdeaTile {...base} />);
    fireEvent(screen.UNSAFE_getAllByType(Image)[0]!, 'error');
    expect(screen.getByText('Tap to try again')).toBeTruthy();
    expect(screen.getByText('Bedroom')).toBeTruthy(); // the caption stays
    fireEvent.press(screen.getByRole('button', { name: 'Bedroom, by Kavya R., not saved' }));
    expect(base.onPress).not.toHaveBeenCalled();
    expect(screen.queryByText('Tap to try again')).toBeNull();
  });

  it('draws the AITag only when told the image is Tatva AI-made', () => {
    const { rerender } = wrap(<IdeaTile {...base} />);
    expect(screen.queryByLabelText('Made with Tatva AI')).toBeNull();
    rerender(<IdeaTile {...base} aiTag />);
    expect(screen.getByLabelText('Made with Tatva AI')).toBeTruthy();
  });

  it('scales on press, and not when the phone asks for reduced motion', () => {
    const { rerender } = wrap(<IdeaTile {...base} />);
    const tile = () => screen.getByRole('button', { name: 'Bedroom, by Kavya R., not saved' });
    expect(pressedStyle(tile()).transform).toEqual([{ scale: 0.98 }]);

    mockReduce.value = true;
    rerender(<IdeaTile {...base} />);
    expect(pressedStyle(tile()).transform).toBeUndefined();
  });
});

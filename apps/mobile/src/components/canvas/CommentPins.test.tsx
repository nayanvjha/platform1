import { fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet, type ViewStyle } from 'react-native';
import type { Pin } from '@/lib/canvas/comments';
import { CommentPins, spotsOf } from './CommentPins';

const area = { w: 360, h: 640 };
const clear = (a: { left: number; top: number }, b: { left: number; top: number }) =>
  Math.abs(a.left - b.left) >= 48 || Math.abs(a.top - b.top) >= 48;

describe('spotsOf', () => {
  it('leaves pins that do not touch where they are', () => {
    const at = [
      { left: 10, top: 10 },
      { left: 58, top: 10 },
      { left: 10, top: 300 },
    ];
    expect(spotsOf(at, area)).toEqual(at);
  });

  it('parts the two pins seen on the phone by the least move, on the screen', () => {
    // 880,650 and 936,594 in the phone's pixels, at three to a dp, from the page area's top.
    const [a, b] = spotsOf(
      [
        { left: 293, top: 66 },
        { left: 312, top: 47 },
      ],
      area,
    );
    expect(a).toEqual({ left: 293, top: 66 });
    expect(b).toEqual({ left: 312, top: 18 });
    expect(clear(a!, b!)).toBe(true);
  });

  it('parts three pins on one place', () => {
    const [a, b, c] = spotsOf(Array(3).fill({ left: 100, top: 100 }), area);
    expect(clear(a!, b!) && clear(a!, c!) && clear(b!, c!)).toBe(true);
  });

  it('a pin with no free place beside it keeps its own', () => {
    const own = { left: 0, top: 0 };
    expect(spotsOf([own, own], { w: 60, h: 60 })).toEqual([own, own]);
  });
});

it('each of two pins on near items opens its own thread', () => {
  const pin = (key: string, x: number, y: number): Pin => ({
    key,
    x,
    y,
    threads: [],
    replies: 0,
    unread: false,
    resolved: false,
  });
  const onOpen = jest.fn();
  render(
    <CommentPins
      pins={[pin('a', 317, 90), pin('b', 336, 71)]}
      v={{ x: 0, y: 0, scale: 1 }}
      area={area}
      onOpen={onOpen}
    />,
  );
  const spot = (key: string) => {
    const s = StyleSheet.flatten(screen.getByTestId(`comment-pin-${key}`).props.style as ViewStyle);
    return { left: Number(s.left), top: Number(s.top) };
  };
  expect(clear(spot('a'), spot('b'))).toBe(true);
  fireEvent.press(screen.getByTestId('comment-pin-b'));
  expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ key: 'b' }));
});

import { Icon } from '@tatva/icons/native';
import { useEffect, useState } from 'react';
import { Animated, Pressable, StyleSheet, View } from 'react-native';
import type { Pin } from '@/lib/canvas/comments';
import type { View as Vp } from '@/lib/canvas/viewport';
import { useReducedMotion } from '@/lib/use-reduced-motion';
import { color, elevation, radius, size, space } from '@/theme';
import { Text } from '../Text';
import { MINI_TARGET } from './CanvasChrome';
import { COMMENT_WORDS as W } from './comments-copy';

const POP_MS = 150;

interface Spot {
  left: number;
  top: number;
}
const apart = (a: Spot, b: Spot) =>
  Math.abs(a.left - b.left) >= MINI_TARGET || Math.abs(a.top - b.top) >= MINI_TARGET;

/**
 * Where each pin is drawn. Pins on items near each other shared part of their touch area, and a tap on
 * the middle of one opened the other (RMX3782, 27 Dec 2026). The first keeps its place; the next moves
 * by the least that clears the others and stays on the screen. In a crowd with no such place it keeps
 * its own, so a pin never stands far from its item.
 */
export function spotsOf(at: readonly Spot[], area: { w: number; h: number }): Spot[] {
  const placed: Spot[] = [];
  for (const own of at) {
    const near = placed.filter((o) => !apart(own, o));
    const free = near
      .flatMap((o) => [
        { left: own.left, top: o.top + MINI_TARGET },
        { left: o.left - MINI_TARGET, top: own.top },
        { left: o.left + MINI_TARGET, top: own.top },
        { left: own.left, top: o.top - MINI_TARGET },
      ])
      .filter(
        (c) =>
          c.left >= 0 &&
          c.top >= 0 &&
          c.left + MINI_TARGET <= area.w &&
          c.top + MINI_TARGET <= area.h &&
          placed.every((o) => apart(c, o)),
      );
    const moved = (c: Spot) => Math.abs(c.left - own.left) + Math.abs(c.top - own.top);
    placed.push(
      free.reduce<Spot | null>((a, b) => (a && moved(a) <= moved(b) ? a : b), null) ?? own,
    );
  }
  return placed;
}

/**
 * MB-07 FR-2: a pin on each item or spot with comments. Pins keep their size while the page zooms, and
 * the space between them stays the page's, but for pins that would cover each other (`spotsOf`).
 */
export function CommentPins({
  pins,
  v,
  area,
  onOpen,
}: {
  pins: readonly Pin[];
  v: Vp;
  area: { w: number; h: number };
  onOpen: (pin: Pin) => void;
}) {
  // Fully on the screen even for something at its edge.
  const inside = (at: number, max: number) =>
    Math.max(0, Math.min(at - MINI_TARGET / 2, max - MINI_TARGET));
  const shown = pins
    .map((pin) => ({ pin, x: v.x + pin.x * v.scale, y: v.y + pin.y * v.scale }))
    .filter(({ x, y }) => x >= 0 && y >= 0 && x <= area.w && y <= area.h);
  const spots = spotsOf(
    shown.map(({ x, y }) => ({ left: inside(x, area.w), top: inside(y, area.h) })),
    area,
  );
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none" testID="comment-pins">
      {shown.map(({ pin }, i) => (
        <PinMark key={pin.key} pin={pin} {...spots[i]!} onPress={() => onOpen(pin)} />
      ))}
    </View>
  );
}

function PinMark({
  pin,
  left,
  top,
  onPress,
}: {
  pin: Pin;
  left: number;
  top: number;
  onPress: () => void;
}) {
  const reduced = useReducedMotion();
  const [grow] = useState(() => new Animated.Value(reduced ? 1 : 0.6));
  useEffect(() => {
    if (reduced) return grow.setValue(1);
    Animated.timing(grow, { toValue: 1, duration: POP_MS, useNativeDriver: true }).start();
  }, [grow, reduced]);
  const n = pin.threads.length + pin.replies;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={W.pin(pin.threads.length, pin.replies, pin.resolved, pin.unread)}
      onPress={onPress}
      style={[styles.touch, { left, top }]}
      testID={`comment-pin-${pin.key}`}
    >
      <Animated.View
        style={[styles.pin, pin.resolved && styles.done, { transform: [{ scale: grow }] }]}
      >
        {pin.resolved ? (
          <Icon name="check" size={size.iconSm} color={color.textSecondary} />
        ) : (
          <Text variant="label" tone="onInverse" maxFontSizeMultiplier={1.3}>
            {n > 99 ? '99+' : n}
          </Text>
        )}
        {pin.unread ? <View style={styles.dot} testID="pin-dot" /> : null}
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  touch: {
    position: 'absolute',
    width: MINI_TARGET,
    height: MINI_TARGET,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pin: {
    minWidth: space[32],
    height: space[32],
    paddingHorizontal: space[8],
    alignItems: 'center',
    justifyContent: 'center',
    // A drop shape: the straight corner points at the item.
    borderRadius: radius.round,
    borderBottomLeftRadius: 0,
    backgroundColor: color.surfaceInverse,
    borderWidth: 2,
    borderColor: color.surfaceRaised,
    ...elevation.lift,
  },
  done: { backgroundColor: color.bgSunken },
  dot: {
    position: 'absolute',
    top: -space[4],
    right: -space[4],
    width: space[12],
    height: space[12],
    borderRadius: radius.round,
    borderWidth: 2,
    borderColor: color.surfaceRaised,
    backgroundColor: color.dangerText,
  },
});

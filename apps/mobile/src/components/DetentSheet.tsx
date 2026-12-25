import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import {
  Animated,
  BackHandler,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { localised, useLocale } from '@/lib/i18n';
import { useReducedMotion } from '@/lib/use-reduced-motion';
import { color, elevation, motion, radius, size, space } from '@/theme';
import { IconButton } from './IconButton';
import { Text } from './Text';

export type Detent = 'peek' | 'half' | 'full';

const ORDER: readonly Detent[] = ['peek', 'half', 'full'];
const HALF = 0.45;
const FULL = 0.8;
/** How far a flick carries on after the finger lifts, in seconds of its speed. */
const CARRY = 0.1;

const COPY = localised({
  en: { more: 'Show more', less: 'Show less', close: 'Close' },
  hi: { more: 'और दिखाएँ', less: 'कम दिखाएँ', close: 'बंद करें' },
});

/** The height nearest to where the finger let go, a flick counted in. */
export function nearestDetent(at: number, heights: Record<Detent, number>): Detent {
  return ORDER.reduce((best, d) =>
    Math.abs(heights[d] - at) < Math.abs(heights[best] - at) ? d : best,
  );
}

/**
 * 008 to 010: a sheet that stays on the page. It stands at one of three heights (its head only,
 * about half the screen, nearly all of it), never dims what is above it and takes no focus, so the
 * page above stays in use. Dragging is never the only way: the handle is a button that steps
 * through the heights, the head opens it, Close takes it away, and the Android back button lowers
 * it first. Give it to `PushedScreen` as `sheet`.
 */
export function DetentSheet({
  title,
  aside,
  label,
  detent,
  onDetent,
  onClose,
  children,
  footer,
  headTestID,
}: {
  title: string;
  /** Beside the title while only the head shows: the one fact worth reading (a room's size). */
  aside?: string;
  /** What the head says to a screen reader. */
  label?: string;
  detent: Detent;
  onDetent: (next: Detent) => void;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  headTestID?: string;
}) {
  useLocale();
  const { height } = useWindowDimensions();
  const reduced = useReducedMotion();
  const [head, setHead] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [shown] = useState(() => new Animated.Value(0));
  const half = Math.max(head, Math.round(height * HALF));
  const full = Math.max(half, Math.round(height * FULL));
  const heights: Record<Detent, number> = { peek: head, half, full };
  const target = heights[detent];

  const settle = useCallback(
    (to: number) => {
      if (reduced) shown.setValue(to);
      else
        Animated.timing(shown, {
          toValue: to,
          duration: motion.sheet,
          useNativeDriver: false,
        }).start();
    },
    [reduced, shown],
  );
  useEffect(() => settle(target), [settle, target]);

  // Only while this page is the one on screen: a page opened from the sheet keeps its own back.
  useFocusEffect(
    useCallback(() => {
      if (detent === 'peek') return undefined;
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        onDetent('peek');
        return true;
      });
      return () => sub.remove();
    }, [detent, onDetent]),
  );

  const at = (dy: number) => Math.min(full, Math.max(head, target - dy));
  const drag = Gesture.Pan()
    .withTestId('detent-sheet-drag')
    .runOnJS(true)
    .activeOffsetY([-6, 6])
    .onStart(() => setDragging(true))
    .onUpdate((e) => shown.setValue(at(e.translationY)))
    .onEnd((e) => {
      const next = nearestDetent(at(e.translationY) - e.velocityY * CARRY, heights);
      if (next === detent) settle(target);
      else onDetent(next);
    })
    .onFinalize(() => setDragging(false));

  const open = detent !== 'peek';
  const words = (
    <>
      <Text variant="title3" accessibilityRole={open ? 'header' : undefined} style={styles.title}>
        {title}
      </Text>
      {aside && !open ? <Text variant="label">{aside}</Text> : null}
    </>
  );
  return (
    <Animated.View
      // Until the head is measured the sheet is as tall as what it holds: the head alone.
      style={[styles.sheet, head > 0 && { height: shown }]}
      testID="detent-sheet"
    >
      <GestureDetector gesture={drag}>
        <View
          collapsable={false}
          onLayout={(e) => {
            const h = Math.ceil(e.nativeEvent.layout.height);
            if (head === 0) shown.setValue(h);
            setHead(h);
          }}
          testID="detent-sheet-head"
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={detent === 'full' ? COPY.less : COPY.more}
            accessibilityState={{ expanded: open }}
            hitSlop={{ top: space[8], bottom: space[8] }}
            onPress={() =>
              onDetent(detent === 'peek' ? 'half' : detent === 'half' ? 'full' : 'peek')
            }
            style={styles.handle}
            testID="detent-sheet-handle"
          >
            <View style={styles.grab} />
          </Pressable>
          <View style={styles.head}>
            {open ? (
              <View style={styles.row}>{words}</View>
            ) : (
              <Pressable
                hitSlop={space[2]}
                accessibilityRole="button"
                accessibilityLabel={label ?? title}
                accessibilityHint={COPY.more}
                onPress={() => onDetent('half')}
                style={styles.row}
                testID={headTestID}
              >
                {words}
              </Pressable>
            )}
            <IconButton icon="close" label={COPY.close} onPress={onClose} />
          </View>
        </View>
      </GestureDetector>
      {open || dragging ? (
        <>
          <ScrollView style={styles.flex} contentContainerStyle={styles.body}>
            {children}
          </ScrollView>
          {footer ? <View style={styles.footer}>{footer}</View> : null}
        </>
      ) : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  sheet: {
    width: '100%',
    maxWidth: size.sheetMax,
    alignSelf: 'center',
    backgroundColor: color.surfaceRaised,
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    ...elevation.lift,
  },
  handle: { alignItems: 'center', justifyContent: 'center', height: space[24] },
  grab: {
    width: space[32] + space[4],
    height: space[4],
    borderRadius: radius.ctl,
    backgroundColor: color.borderDefault,
  },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[8],
    paddingLeft: size.gutter,
    paddingRight: space[8],
    paddingBottom: space[8],
  },
  row: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[8],
    minHeight: size.target,
  },
  title: { flex: 1 },
  body: { paddingHorizontal: size.gutter, paddingBottom: space[24], gap: space[16] },
  footer: {
    paddingHorizontal: size.gutter,
    paddingTop: space[12],
    paddingBottom: space[16],
    borderTopWidth: size.hairline,
    borderTopColor: color.borderSubtle,
  },
});

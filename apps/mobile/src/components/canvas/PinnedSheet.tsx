import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  AccessibilityInfo,
  Animated,
  BackHandler,
  KeyboardAvoidingView,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useReducedMotion } from '@/lib/use-reduced-motion';
import { color, elevation, motion, radius, size, space } from '@/theme';
import { IconButton } from '../IconButton';
import { Text } from '../Text';
import { EDITOR_WORDS as W } from './ergonomics-copy';

/** MB-04 FR-2: how much of the screen a panel takes when it opens, and when it is pulled up. */
export const SHEET_LOW = 0.4;
export const SHEET_TALL = 0.7;
/** Let go below this and it closes. */
const SHEET_CLOSE = 0.25;

/**
 * Present inside the phone editor: its panels slide over the page instead of covering it, and tell
 * the page how tall they stand (0 when closed), so the chosen item can be kept in view.
 */
export const PinnedSheets = createContext<((height: number) => void) | null>(null);

/** Where a panel let go at `share` of the screen comes to rest; null closes it. */
export function restingShare(share: number, speed: number): number | null {
  // A quick flick goes the way of the finger; otherwise the nearer height.
  if (speed > 900) return share > SHEET_LOW + 0.05 ? SHEET_LOW : null;
  if (speed < -900) return SHEET_TALL;
  if (share < SHEET_CLOSE) return null;
  return share < (SHEET_LOW + SHEET_TALL) / 2 ? SHEET_LOW : SHEET_TALL;
}

export function PinnedSheet({
  onClose,
  title,
  children,
  scrollable = true,
}: {
  onClose: () => void;
  title: string;
  children: ReactNode;
  scrollable?: boolean;
}) {
  const { height: screen } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const tell = useContext(PinnedSheets);
  const rest = useRef(SHEET_LOW);
  const from = useRef(SHEET_LOW);
  const [tall, setTall] = useState(false);
  const [share] = useState(() => new Animated.Value(SHEET_LOW));
  const settle = useCallback(
    (to: number) => {
      rest.current = to;
      setTall(to === SHEET_TALL);
      tell?.(to * screen);
      if (reduced) return share.setValue(to);
      Animated.timing(share, {
        toValue: to,
        duration: motion.sheet,
        useNativeDriver: false,
      }).start();
    },
    [reduced, screen, share, tell],
  );
  useEffect(() => {
    tell?.(rest.current * screen);
    return () => tell?.(0);
  }, [screen, tell]);
  useEffect(() => {
    AccessibilityInfo.announceForAccessibility(title);
    // Android back closes the panel first, then leaves the editor.
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose();
      return true;
    });
    return () => sub.remove();
  }, [onClose, title]);
  // The callbacks run on touch events, never during render (as in CanvasScreen, W0.01).
  /* eslint-disable react-hooks/refs */
  const drag = Gesture.Pan()
    .runOnJS(true)
    .withTestId('canvas-sheet-drag')
    .minDistance(4)
    .onStart(() => {
      from.current = rest.current;
    })
    .onUpdate((e) => {
      const next = from.current - e.translationY / screen;
      share.setValue(Math.max(0.1, Math.min(SHEET_TALL, next)));
    })
    .onEnd((e) => {
      const to = restingShare(from.current - e.translationY / screen, e.velocityY);
      if (to === null) onClose();
      else settle(to);
    });
  /* eslint-enable react-hooks/refs */
  return (
    <KeyboardAvoidingView behavior="padding" style={styles.host} pointerEvents="box-none">
      <Animated.View
        testID="canvas-sheet"
        accessibilityLabel={title}
        style={[
          styles.sheet,
          {
            height: share.interpolate({ inputRange: [0, 1], outputRange: [0, screen] }),
            paddingBottom: insets.bottom,
          },
        ]}
      >
        <GestureDetector gesture={drag}>
          <View collapsable={false} style={styles.head}>
            <View style={styles.grip}>
              <View style={styles.bar} />
            </View>
            <View style={styles.titleRow}>
              <Text variant="title3" accessibilityRole="header" style={styles.title}>
                {title}
              </Text>
              {/* The drag as a button, for anyone who cannot drag. */}
              <IconButton
                icon={tall ? 'chevron-down' : 'chevron-up'}
                label={tall ? W.shorter : W.taller}
                touch={48}
                onPress={() => settle(tall ? SHEET_LOW : SHEET_TALL)}
              />
              <IconButton icon="close" label={W.close} touch={48} onPress={onClose} />
            </View>
          </View>
        </GestureDetector>
        <ScrollView
          contentContainerStyle={styles.body}
          keyboardShouldPersistTaps="handled"
          nestedScrollEnabled
          scrollEnabled={scrollable}
        >
          {children}
        </ScrollView>
      </Animated.View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  host: { ...StyleSheet.absoluteFill, justifyContent: 'flex-end' },
  sheet: {
    width: '100%',
    maxWidth: size.sheetMax,
    alignSelf: 'center',
    backgroundColor: color.surfaceRaised,
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    overflow: 'hidden',
    ...elevation.lift,
  },
  head: { paddingBottom: space[4] },
  grip: { height: space[16], alignItems: 'center', justifyContent: 'center' },
  bar: {
    width: space[32] + space[4],
    height: space[4],
    borderRadius: radius.ctl,
    backgroundColor: color.borderDefault,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: space[16],
    paddingRight: space[4],
  },
  title: { flex: 1 },
  body: { paddingHorizontal: space[16], paddingBottom: space[24], gap: space[12] },
});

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
/** MB-03: the Add panel shows pictures, so it opens taller and pulls up further. */
export const SHEET_GRID = 0.6;
const SHEET_GRID_TALL = 0.9;
/** Let go below this and it closes. */
const SHEET_CLOSE = 0.25;

/**
 * Present inside the phone editor: its panels slide over the page instead of covering it, and tell
 * the page how tall they stand (0 when closed), so the chosen item can be kept in view.
 */
export const PinnedSheets = createContext<((height: number) => void) | null>(null);

/** Where a panel let go at `share` of the screen comes to rest; null closes it. */
export function restingShare(
  share: number,
  speed: number,
  low = SHEET_LOW,
  tall = SHEET_TALL,
): number | null {
  // A quick flick goes the way of the finger; otherwise the nearer height.
  if (speed > 900) return share > low + 0.05 ? low : null;
  if (speed < -900) return tall;
  if (share < low - (SHEET_LOW - SHEET_CLOSE)) return null;
  return share < (low + tall) / 2 ? low : tall;
}

export function PinnedSheet({
  onClose,
  title,
  children,
  scrollable = true,
  head,
  footer,
  opensAt: low = SHEET_LOW,
}: {
  onClose: () => void;
  title: string;
  children: ReactNode;
  scrollable?: boolean;
  head?: ReactNode;
  footer?: ReactNode;
  opensAt?: number;
}) {
  const high = low > SHEET_LOW ? SHEET_GRID_TALL : SHEET_TALL;
  const { height: screen } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const tell = useContext(PinnedSheets);
  const rest = useRef(low);
  const from = useRef(low);
  const [tall, setTall] = useState(false);
  const [share] = useState(() => new Animated.Value(low));
  const settle = useCallback(
    (to: number) => {
      rest.current = to;
      setTall(to === high);
      tell?.(to * screen);
      if (reduced) return share.setValue(to);
      Animated.timing(share, {
        toValue: to,
        duration: motion.sheet,
        useNativeDriver: false,
      }).start();
    },
    [high, reduced, screen, share, tell],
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
      share.setValue(Math.max(0.1, Math.min(high, next)));
    })
    .onEnd((e) => {
      const to = restingShare(from.current - e.translationY / screen, e.velocityY, low, high);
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
                onPress={() => settle(tall ? low : high)}
              />
              <IconButton icon="close" label={W.close} touch={48} onPress={onClose} />
            </View>
          </View>
        </GestureDetector>
        {head ? <View style={styles.fixed}>{head}</View> : null}
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.body}
          keyboardShouldPersistTaps="handled"
          nestedScrollEnabled
          scrollEnabled={scrollable}
        >
          {children}
        </ScrollView>
        {footer ? <View style={styles.fixed}>{footer}</View> : null}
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
  scroll: { flex: 1 },
  fixed: { paddingHorizontal: space[16], paddingBottom: space[8], gap: space[8] },
  body: { paddingHorizontal: space[16], paddingBottom: space[24], gap: space[12] },
});

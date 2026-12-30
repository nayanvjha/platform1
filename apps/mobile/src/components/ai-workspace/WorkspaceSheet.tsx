/*
 * 02-SCREEN-SPECS.md section 2 "App sheet" (and 05-DESIGN-SYSTEM.md section 9 "Bottom sheet"): the
 * persistent settings sheet of the phone workspace. Not a modal. Three snap points: peek (120, the
 * section row and the Generate bar), half (50 percent) and full (to 16 below the status bar).
 *
 * Built with react-native-gesture-handler's `Gesture.Pan()` and React Native's own `Animated`
 * (`useNativeDriver: true` on `translateY`), state changes with `.runOnJS(true)` as in
 * `editor/CanvasViewport.tsx`. No Reanimated and no bottom-sheet library: both add a native module,
 * which needs a new store build under the `appVersion` runtime policy (canonical amendment 16).
 *
 * Dragging is never the only way: the grab handle is a button ("Show more settings" or "Show fewer
 * settings") with increment and decrement actions, and it says which snap point the sheet is at.
 * Android back collapses the sheet to peek before it leaves the screen. Reduced motion jumps
 * without a spring. The inner content scrolls only at full; at peek and half a vertical drag on the
 * content moves the sheet.
 */

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  AccessibilityInfo,
  Animated,
  BackHandler,
  Keyboard,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SheetReveal, type Revealed } from '@/lib/sheet-reveal';
import { useReducedMotion } from '@/lib/use-reduced-motion';
import { motion, radius, size, space } from '@/theme';
import { workspaceColor as c } from '@/theme/workspace';
import { t } from './workspace-copy';

export type SheetSnap = 'peek' | 'half' | 'full';
const ORDER: readonly SheetSnap[] = ['peek', 'half', 'full'];

/**
 * Peek height before the Generate bar is measured (02-SCREEN-SPECS section 2 proposal, 120). Once
 * measured, peek is the handle plus the Generate bar, so the bar is always whole at peek (04B note in
 * the decision register).
 */
export const SHEET_PEEK = 120;

/** The visible height of each snap point for a window height, top inset and peek height. */
export function snapHeights(
  windowHeight: number,
  topInset: number,
  peek: number = SHEET_PEEK,
): Record<SheetSnap, number> {
  const full = Math.max(peek, windowHeight - topInset - space[16]);
  return { peek, half: Math.max(peek, Math.round(windowHeight / 2)), full };
}

/** The snap point nearest a visible height, nudged one step by a fast flick. */
export function nearestSnap(
  visible: number,
  heights: Record<SheetSnap, number>,
  velocityY = 0,
): SheetSnap {
  let best: SheetSnap = 'peek';
  for (const s of ORDER)
    if (Math.abs(heights[s] - visible) < Math.abs(heights[best] - visible)) best = s;
  const i = ORDER.indexOf(best);
  if (velocityY < -800 && heights[best] <= visible) return ORDER[Math.min(2, i + 1)]!;
  if (velocityY > 800 && heights[best] >= visible) return ORDER[Math.max(0, i - 1)]!;
  return best;
}

export const stepSnap = (s: SheetSnap, by: 1 | -1): SheetSnap =>
  ORDER[Math.max(0, Math.min(2, ORDER.indexOf(s) + by))]!;

const STATE_KEY = {
  peek: 'ws.shell.sheet_peek',
  half: 'ws.shell.sheet_half',
  full: 'ws.shell.sheet_full',
} as const;

export function WorkspaceSheet({
  snap,
  onSnap,
  onPeek,
  children,
  footer,
  footerAvoidsKeyboard = false,
  followEnd = false,
  followKey,
  testID = 'ws-sheet',
}: {
  snap: SheetSnap;
  onSnap: (s: SheetSnap) => void;
  /** How much of the screen the resting sheet covers, once its footer is measured. */
  onPeek?: (height: number) => void;
  children: ReactNode;
  /** Pinned under the content at every snap point (the Generate bar). */
  footer: ReactNode;
  /**
   * RR-5: the footer is a text box (the chat composer). It rises by the keyboard height while the
   * keyboard shows, on both platforms: Android draws edge to edge, so the window no longer shrinks
   * for the keyboard by itself.
   */
  footerAvoidsKeyboard?: boolean;
  /**
   * AI-08 follow-up (phone walk): the content is a conversation, oldest first. The sheet shows its
   * newest message when it opens and as replies arrive, unless the member has scrolled up to read.
   */
  followEnd?: boolean;
  /** The member's own newest message: sending one goes down to it, wherever they were reading. */
  followKey?: string | undefined;
  testID?: string;
}) {
  const { height } = useWindowDimensions();
  const scrollRef = useRef<ScrollView>(null);
  const inner = useRef<View>(null);
  // As in every sheet (see sheet-reveal). A frame later: a panel that has just replaced the
  // conversation is first put at its top.
  const reveal = useCallback((node: Revealed) => {
    requestAnimationFrame(() => {
      if (!inner.current) return;
      node.measureLayout(inner.current, (_x, y) =>
        scrollRef.current?.scrollTo({ y: Math.max(0, y - space[16]), animated: false }),
      );
    });
  }, []);
  // Whether the member is reading the newest message (true until they scroll up).
  const atEnd = useRef(true);
  useEffect(() => {
    if (followEnd && snap !== 'peek') {
      atEnd.current = true;
      scrollRef.current?.scrollToEnd({ animated: false });
    }
  }, [followEnd, snap]);
  const sentKey = useRef(followKey);
  useEffect(() => {
    if (sentKey.current === followKey) return;
    sentKey.current = followKey;
    if (!followEnd) return;
    atEnd.current = true;
    scrollRef.current?.scrollToEnd({ animated: false });
  }, [followEnd, followKey]);
  // The conversation gave way to a panel: that is read from its title, not from where the chat was.
  const followed = useRef(followEnd);
  useEffect(() => {
    if (followed.current && !followEnd) scrollRef.current?.scrollTo({ y: 0, animated: false });
    followed.current = followEnd;
  }, [followEnd]);
  const insets = useSafeAreaInsets();
  const [footerH, setFooterH] = useState(0);
  const peek = footerH > 0 ? size.touch + footerH : SHEET_PEEK;
  const heights = useMemo(() => snapHeights(height, insets.top, peek), [height, insets.top, peek]);
  const full = heights.full;
  const offsetFor = (s: SheetSnap) => full - heights[s];

  const reduceMotion = useReducedMotion();

  const [keyboardShown, setKeyboard] = useState(0);
  const keyboard = footerAvoidsKeyboard ? keyboardShown : 0;
  // A box in the content: iOS scrolls it clear itself (`automaticallyAdjustKeyboardInsets`); on
  // Android the content gets shorter, and the scroll view brings the focused box into view.
  const bodyLift = Platform.OS === 'android' ? keyboardShown : 0;
  useEffect(() => {
    const ios = Platform.OS === 'ios';
    const show = Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', (e) =>
      setKeyboard(Math.round(e.endCoordinates.height)),
    );
    const hide = Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', () =>
      setKeyboard(0),
    );
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  const [y] = useState(() => new Animated.Value(offsetFor(snap)));
  useEffect(() => {
    const to = offsetFor(snap);
    if (reduceMotion) {
      y.setValue(to);
    } else {
      Animated.timing(y, { toValue: to, duration: motion.sheet, useNativeDriver: true }).start();
    }
    AccessibilityInfo.announceForAccessibility?.(t(STATE_KEY[snap]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snap, full, heights.half, heights.peek, reduceMotion]);

  // Android back: collapse before leaving.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (snap === 'peek') return false;
      onSnap('peek');
      return true;
    });
    return () => sub.remove();
  }, [snap, onSnap]);

  // A drag starts from the sheet's resting place, the current snap point.
  const start = offsetFor(snap);
  // The inner scroll view's own gesture, so a drag on the content can move the sheet with it. The
  // scroll view is React Native's: gesture-handler's brings a second native gesture of its own, and
  // on Android the two cancelled each other, so the content never scrolled.
  const scroll = Gesture.Native();
  const drag = (enabled: boolean) =>
    Gesture.Pan()
      .runOnJS(true)
      .enabled(enabled)
      .activeOffsetY([-8, 8])
      .onUpdate((e) => {
        y.setValue(Math.max(0, Math.min(full - heights.peek, start + e.translationY)));
      })
      .onEnd((e) => {
        const visible = full - Math.max(0, start + e.translationY);
        const next = nearestSnap(visible, heights, e.velocityY);
        if (next === snap) {
          // Same point: settle back without a state change.
          if (reduceMotion) y.setValue(offsetFor(snap));
          else
            Animated.timing(y, {
              toValue: offsetFor(snap),
              duration: motion.sheet,
              useNativeDriver: true,
            }).start();
        } else onSnap(next);
      });
  const handleDrag = drag(true);
  const bodyDrag = drag(snap !== 'full').simultaneousWithExternalGesture(scroll);

  const more = snap !== 'full';
  const handleLabel = more ? t('ws.shell.sheet_more') : t('ws.shell.sheet_less');

  return (
    <Animated.View
      testID={testID}
      style={[s.sheet, { height: full, transform: [{ translateY: y }] }]}
    >
      <GestureDetector gesture={handleDrag}>
        <View style={s.handleArea}>
          <Pressable
            testID="ws-sheet-handle"
            accessibilityRole="button"
            accessibilityLabel={handleLabel}
            accessibilityHint={t('ws.shell.sheet_handle')}
            accessibilityValue={{ text: t(STATE_KEY[snap]) }}
            accessibilityActions={[
              { name: 'increment', label: t('ws.shell.sheet_more') },
              { name: 'decrement', label: t('ws.shell.sheet_less') },
              { name: 'activate' },
            ]}
            onAccessibilityAction={(e) => {
              const name = e.nativeEvent.actionName;
              if (name === 'increment') onSnap(stepSnap(snap, 1));
              else if (name === 'decrement') onSnap(stepSnap(snap, -1));
              else onSnap(more ? stepSnap(snap, 1) : 'peek');
            }}
            onPress={() => onSnap(more ? stepSnap(snap, 1) : 'peek')}
            style={s.handleHit}
          >
            <View style={s.handle} />
          </Pressable>
        </View>
      </GestureDetector>
      <GestureDetector gesture={bodyDrag}>
        <View
          style={[s.bodyWrap, bodyLift > 0 && { marginBottom: bodyLift }]}
          // At rest none of this is on the screen, so a screen reader must not reach it either: an
          // unseen "Make it" starts a paid design. The handle above opens it.
          accessibilityElementsHidden={snap === 'peek'}
          importantForAccessibility={snap === 'peek' ? 'no-hide-descendants' : 'auto'}
          testID="ws-sheet-body"
        >
          <GestureDetector gesture={scroll}>
            <ScrollView
              ref={scrollRef}
              testID="ws-sheet-scroll"
              scrollEnabled={snap === 'full'}
              scrollEventThrottle={100}
              onScroll={(e) => {
                const { contentOffset, layoutMeasurement, contentSize } = e.nativeEvent;
                atEnd.current =
                  contentOffset.y + layoutMeasurement.height >= contentSize.height - space[48];
              }}
              onContentSizeChange={() => {
                if (followEnd && atEnd.current) scrollRef.current?.scrollToEnd({ animated: false });
              }}
              keyboardShouldPersistTaps="handled"
              automaticallyAdjustKeyboardInsets
              contentContainerStyle={s.body}
            >
              <View ref={inner} collapsable={false}>
                <SheetReveal.Provider value={reveal}>{children}</SheetReveal.Provider>
              </View>
            </ScrollView>
          </GestureDetector>
        </View>
      </GestureDetector>
      <View
        onLayout={(e) => {
          const h = Math.round(e.nativeEvent.layout.height);
          setFooterH(h);
          onPeek?.(size.touch + h);
        }}
        style={[
          s.footer,
          {
            paddingBottom: keyboard > 0 ? space[8] : Math.max(space[16], insets.bottom),
            bottom: full - heights[snap] + keyboard,
          },
        ]}
      >
        {footer}
      </View>
    </Animated.View>
  );
}

const s = StyleSheet.create({
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: c.bgSubtle,
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    borderTopWidth: size.hairline,
    borderColor: c.borderSubtle,
    elevation: 8,
  },
  handleArea: { alignItems: 'center' },
  handleHit: {
    minHeight: size.touch,
    minWidth: size.touch * 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  handle: {
    width: space[40],
    height: space[4],
    borderRadius: radius.ctl,
    backgroundColor: c.borderDefault,
  },
  bodyWrap: { flex: 1 },
  body: { paddingHorizontal: size.gutter, paddingBottom: space[80] + space[64] },
  footer: {
    position: 'absolute',
    left: 0,
    right: 0,
    paddingTop: space[12],
    paddingHorizontal: size.gutter,
    backgroundColor: c.bgSubtle,
    borderTopWidth: size.hairline,
    borderColor: c.borderSubtle,
  },
});

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  AccessibilityInfo,
  Animated,
  KeyboardAvoidingView,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { localised } from '@/lib/i18n';
import { useOnFrontScreen } from '@/lib/nav-focus';
import { useQuickSlide } from '@/lib/quick-slide';
import { SheetReveal, type Revealed } from '@/lib/sheet-reveal';
import { useReducedMotion } from '@/lib/use-reduced-motion';
import { color, elevation, FONT, motion, radius, size, space } from '@/theme';
import { Button } from './Button';
import { IconButton } from './IconButton';
import { Banner } from './States';
import { Text } from './Text';
import { TurnModal } from './TurnModal';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

const CLOSE = localised({ en: { close: 'Close' }, hi: { close: 'बंद करें' } });

/**
 * BottomSheet (06 §12.33): grab handle, title, close button (drag is never the only way out),
 * scrollable content and a sticky footer. Uses the native modal, so focus stays inside and the
 * Android back button closes it unless `dismissible` is false (while submitting).
 */
export function BottomSheet({
  visible,
  onClose,
  title,
  children,
  footer,
  dismissible = true,
  notice,
  tabletPanel = false,
  header,
  quick = false,
  armed = false,
}: {
  visible: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  dismissible?: boolean;
  /** Shown above the sheet, inside the modal: a Toast that must not hide behind it (A-07). */
  notice?: ReactNode;
  /** From 768 wide the sheet is a centred panel, max 640, no grab handle (A-07 tablet frame). */
  tabletPanel?: boolean;
  /**
   * Replaces the title row, for a sheet whose head is its own (C-04: thumbnail, live status and
   * "Done"). The head must still offer a way out; `title` stays the sheet's accessible name.
   */
  header?: ReactNode;
  /** Up at the press, with a short rise in place of the window's full slide (Create, UX-02). */
  quick?: boolean;
  /** With `quick`: get the window ready, showing nothing, before `visible` (finger still down). */
  armed?: boolean;
}) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const panel = tabletPanel && width >= size.tabletMin;
  const toast = useToastOverSheet(visible);
  const above = notice ?? toast;
  const reduced = useReducedMotion();
  const slide = useQuickSlide(quick, visible, reduced, armed);
  const body = useRef<ScrollView>(null);
  const inner = useRef<View>(null);
  // A problem that appears below the fold is brought into view (see sheet-reveal).
  const reveal = useCallback(
    (node: Revealed) => {
      if (!inner.current) return;
      node.measureLayout(inner.current, (_x, y) =>
        body.current?.scrollTo({ y: Math.max(0, y - space[16]), animated: !reduced }),
      );
    },
    [reduced],
  );
  return (
    <TurnModal
      visible={slide.shown}
      transparent
      animationType={quick ? 'none' : 'slide'}
      onRequestClose={() => dismissible && onClose()}
      statusBarTranslucent
    >
      {/* The sheet rides above the keyboard on iOS, so a field and its action stay visible
          (P-13 name sheet, found on the simulator in phase 1.8, D-P6-115). */}
      <KeyboardAvoidingView
        // Android draws edge to edge, so the window no longer shrinks for the keyboard by itself.
        behavior="padding"
        style={[styles.sheetHost, panel && styles.panelHost]}
      >
        {/* Tap outside closes for sighted users. The scrim is not an accessibility element, so
            TalkBack (where accessibilityViewIsModal has no effect) reaches the sheet's heading
            first; the sheet's own Close button and Back close it (UX-02, coordinator decision
            19 Dec 2026). */}
        <AnimatedPressable
          accessible={false}
          importantForAccessibility="no-hide-descendants"
          accessibilityElementsHidden
          testID="sheet-scrim"
          style={[styles.scrim, slide.scrim]}
          onPress={() => dismissible && onClose()}
        />
        <Animated.View
          style={[
            styles.sheet,
            { paddingBottom: (panel ? 0 : insets.bottom) + space[16] },
            panel && styles.panel,
            slide.panel,
          ]}
          accessibilityViewIsModal
        >
          {above ? (
            <View style={styles.sheetNotice} pointerEvents="box-none">
              {above}
            </View>
          ) : null}
          {panel ? null : <View style={styles.grab} />}
          {header ?? (
            <View style={styles.sheetHeader}>
              <Text variant="title3" accessibilityRole="header" style={styles.flex}>
                {title}
              </Text>
              <IconButton
                icon="close"
                label={CLOSE.close}
                onPress={onClose}
                disabled={!dismissible}
              />
            </View>
          )}
          <ScrollView
            ref={body}
            contentContainerStyle={styles.sheetBody}
            keyboardShouldPersistTaps="handled"
          >
            <View ref={inner} collapsable={false} style={styles.sheetGap}>
              <SheetReveal.Provider value={reveal}>{children}</SheetReveal.Provider>
            </View>
          </ScrollView>
          {footer ? <View style={styles.sheetFooter}>{footer}</View> : null}
        </Animated.View>
      </KeyboardAvoidingView>
    </TurnModal>
  );
}

/**
 * Dialog (06 §12.32, kit 40.24): states a decision and its consequences, Cancel plus one action
 * that restates it, stacked with the confirming action first on phones. Destructive dialogs use
 * the destructive-confirm button and put the first focus on Cancel. A failure shows as a danger
 * banner at the top (`error`), or pass any `banner`; `children` hold inputs such as a reason.
 */
export function Dialog({
  visible,
  title,
  body,
  confirmLabel,
  cancelLabel = 'Cancel',
  submittingLabel,
  onConfirm,
  onCancel,
  destructive = false,
  submitting = false,
  error,
  banner,
  children,
  onRequestClose,
  secondary,
  hideCancel = false,
}: {
  visible: boolean;
  title: string;
  /** Left out when the title says it all (B-03 "Discard changes?"). */
  body?: string;
  confirmLabel: string;
  /** The safe way out when it is not "Cancel": "Keep editing", "Go back", "Not now". */
  cancelLabel?: string;
  /** Present participle while submitting, e.g. "Deleting project". */
  submittingLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
  destructive?: boolean;
  submitting?: boolean;
  error?: string | null;
  banner?: ReactNode;
  children?: ReactNode;
  /** Android back and the system dismiss; defaults to `onCancel`. */
  onRequestClose?: () => void;
  /**
   * A second way forward between the main action and the way out (pro-portfolio "This is the
   * last photo homeowners can see": "Hide project", "Save as draft", "Cancel"). With it the way
   * out becomes a tertiary button.
   */
  secondary?: { label: string; onPress: () => void };
  /**
   * One action only (pro-portfolio "Publish blocked": the reasons and "Close"). The confirm
   * action is then the way out, drawn secondary; Android back runs `onConfirm`.
   */
  hideCancel?: boolean;
}) {
  const cancelRef = useRef<View>(null);
  useEffect(() => {
    if (!visible || !destructive) return;
    // After the modal has mounted, move the screen reader to Cancel.
    const t = setTimeout(() => {
      if (cancelRef.current) AccessibilityInfo.sendAccessibilityEvent(cancelRef.current, 'focus');
    }, motion.colour);
    return () => clearTimeout(t);
  }, [visible, destructive]);
  return (
    <TurnModal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={() =>
        !submitting && (onRequestClose ?? (hideCancel ? onConfirm : onCancel))()
      }
      statusBarTranslucent
    >
      <View style={styles.dialogHost}>
        <View style={styles.dialogScrim} />
        <View style={styles.dialog} accessibilityViewIsModal accessibilityRole="alert">
          {banner}
          {error ? <Banner tone="danger" title={error} urgent /> : null}
          <Text variant="title2" accessibilityRole="header">
            {title}
          </Text>
          {body ? (
            <Text variant="body" tone="secondary">
              {body}
            </Text>
          ) : null}
          {children}
          <View style={styles.dialogActions}>
            <Button
              label={confirmLabel}
              loadingLabel={submittingLabel}
              variant={destructive ? 'destructive-confirm' : hideCancel ? 'secondary' : 'primary'}
              onPress={onConfirm}
              loading={submitting}
            />
            {secondary ? (
              <Button
                label={secondary.label}
                variant="secondary"
                onPress={secondary.onPress}
                disabled={submitting}
              />
            ) : null}
            {hideCancel ? null : (
              <Button
                ref={cancelRef}
                label={cancelLabel}
                variant={secondary ? 'tertiary' : 'secondary'}
                size={secondary ? 'md' : 'lg'}
                onPress={onCancel}
                disabled={submitting}
              />
            )}
          </View>
        </View>
      </View>
    </TurnModal>
  );
}

export interface ToastAction {
  label: string;
  onPress: () => void;
  /**
   * Called when the message is really on the screen. A deletion that relies on "Undo" starts counting
   * here, so nothing goes for good behind a message nobody was shown.
   */
  onShown?: () => void;
}

interface ToastMessage {
  id: number;
  text: string;
  /** One, or two ("Undo" and "See board", PT-04 FR-6), which then sit under the words. */
  action?: ToastAction | readonly [ToastAction, ToastAction];
  /** How long it stays; the default is the 4 s token. "Hidden. Undo" keeps 6 s (TC-6a). */
  durationMs?: number;
}

/** The Toast surface on its own, for a toast that must sit inside a modal (A-07 switch failed). */
export function Toast({ text }: { text: string }) {
  return (
    <View style={styles.toast} accessibilityRole="text" accessibilityLiveRegion="polite">
      <Text variant="small" tone="onInverse" style={styles.flex}>
        {text}
      </Text>
    </View>
  );
}

function ToastSurface({
  text,
  action,
  onDone,
}: {
  text: string;
  action: ToastMessage['action'];
  onDone: () => void;
}) {
  const button = (a: ToastAction, onPress: () => void) => (
    <Pressable
      key={a.label}
      accessibilityRole="button"
      accessibilityLabel={a.label}
      onPress={onPress}
      style={styles.toastAction}
    >
      <Text variant="small" tone="onInverse" style={styles.toastActionText}>
        {a.label}
      </Text>
    </Pressable>
  );
  const two = action && 'length' in action ? action : null;
  const shown = useRef(action);
  useEffect(() => {
    for (const a of [shown.current ?? []].flat()) a.onShown?.();
  }, []);
  return (
    <View
      style={[styles.toast, two && styles.toastTall]}
      accessibilityRole="text"
      accessibilityLiveRegion="polite"
    >
      <Text variant="small" tone="onInverse" style={two ? undefined : styles.flex}>
        {text}
      </Text>
      {two ? (
        // Either choice settles it, so the toast leaves with the press.
        <View style={styles.toastActions}>
          {two.map((a) =>
            button(a, () => {
              onDone();
              a.onPress();
            }),
          )}
        </View>
      ) : action && !('length' in action) ? (
        // Pressed, it has done its work: "Discarded." must not stay over a row that is back.
        button(action, () => {
          onDone();
          action.onPress();
        })
      ) : null}
    </View>
  );
}

const ToastContext = createContext<
  ((text: string, action?: ToastMessage['action'], durationMs?: number) => void) | null
>(null);

/** The toast on screen now, for an open sheet to draw: the native modal covers the toast's own host. */
const ToastOverSheetContext = createContext<{
  current: ReactNode;
  /** Called by a sheet while it is open; the host draws nothing until every sheet has let go. */
  hold: () => () => void;
} | null>(null);

function useToastOverSheet(visible: boolean): ReactNode {
  const layer = useContext(ToastOverSheetContext);
  const hold = layer?.hold;
  // A sheet left open on a page that another page now covers is not on the screen. It draws the
  // message for itself, but must not keep the page in front from drawing it.
  const front = useOnFrontScreen();
  const holds = visible && front;
  useEffect(() => (holds && hold ? hold() : undefined), [holds, hold]);
  return visible ? (layer?.current ?? null) : null;
}

/** A toast that offers Undo stays a little longer, so there is time to press it (HZ-07). */
const ACTION_TOAST_MS = 5000;

/**
 * Toast (06 §12.34): one at a time, queued, 4 s (5 s with an action), announced politely. Confirms what just happened;
 * never the only record of an outcome and never used for errors that need action. While a sheet is
 * open the sheet draws it, above itself, so it is never hidden behind one.
 */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [queue, setQueue] = useState<ToastMessage[]>([]);
  const nextId = useRef(1);
  const show = useCallback((text: string, action?: ToastMessage['action'], durationMs?: number) => {
    setQueue((q) => [...q, { id: nextId.current++, text, action, durationMs }]);
  }, []);
  const current = queue[0];
  const [opacity] = useState(() => new Animated.Value(0));
  const insets = useSafeAreaInsets();
  // Reduced motion (TC14.5): the toast appears and leaves without its fade. Kept in a ref so a
  // change of the setting never restarts a toast already on screen.
  const reduce = useReducedMotion();
  const fade = useRef<number>(motion.colour);
  useEffect(() => {
    fade.current = reduce ? 0 : motion.colour;
  }, [reduce]);

  useEffect(() => {
    if (!current) return;
    AccessibilityInfo.announceForAccessibility(current.text);
    Animated.timing(opacity, {
      toValue: 1,
      duration: fade.current,
      useNativeDriver: true,
    }).start();
    const stays = current.durationMs ?? (current.action ? ACTION_TOAST_MS : motion.toast);
    // The clock ends a message, never the fade: a fade whose end is not reported (its view went
    // away, the app was in the background) would leave this one first in line for good.
    const fades = setTimeout(() => {
      Animated.timing(opacity, {
        toValue: 0,
        duration: fade.current,
        useNativeDriver: true,
      }).start();
    }, stays);
    const ends = setTimeout(() => {
      setQueue((q) => (q[0]?.id === current.id ? q.slice(1) : q));
    }, stays + fade.current);
    return () => {
      clearTimeout(fades);
      clearTimeout(ends);
    };
  }, [current, opacity]);

  const [sheets, setSheets] = useState(0);
  const hold = useCallback(() => {
    setSheets((n) => n + 1);
    return () => setSheets((n) => n - 1);
  }, []);
  const surface = useMemo(
    () =>
      current ? (
        <Animated.View style={[styles.toastFade, { opacity }]} pointerEvents="box-none">
          <ToastSurface
            key={current.id}
            text={current.text}
            action={current.action}
            onDone={() => setQueue((q) => (q[0]?.id === current.id ? q.slice(1) : q))}
          />
        </Animated.View>
      ) : null,
    [current, opacity],
  );
  const layer = useMemo(() => ({ current: surface, hold }), [surface, hold]);
  return (
    <ToastContext.Provider value={show}>
      <ToastOverSheetContext.Provider value={layer}>
        {children}
        {surface && sheets === 0 ? (
          <View
            pointerEvents="box-none"
            style={[styles.toastHost, { bottom: insets.bottom + size.bottomNav + space[12] }]}
          >
            {surface}
          </View>
        ) : null}
      </ToastOverSheetContext.Provider>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const show = useContext(ToastContext);
  if (!show) throw new Error('useToast must be used inside ToastProvider');
  return show;
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  sheetHost: { flex: 1, justifyContent: 'flex-end' },
  panelHost: { justifyContent: 'center', padding: space[24] },
  panel: { borderRadius: radius.card },
  sheetNotice: {
    position: 'absolute',
    bottom: '100%',
    left: 0,
    right: 0,
    paddingHorizontal: space[16],
    paddingBottom: space[12],
    alignItems: 'center',
  },
  scrim: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: color.scrim,
  },
  sheet: {
    maxHeight: '90%',
    width: '100%',
    maxWidth: size.sheetMax,
    alignSelf: 'center',
    backgroundColor: color.surfaceRaised,
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    paddingTop: space[8],
    ...elevation.lift,
  },
  grab: {
    width: space[32] + space[4],
    height: space[4],
    borderRadius: radius.ctl,
    backgroundColor: color.borderDefault,
    alignSelf: 'center',
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: space[20],
    paddingRight: space[8],
    paddingTop: space[8],
  },
  sheetBody: { paddingHorizontal: space[20], paddingBottom: space[16] },
  sheetGap: { gap: space[12] },
  sheetFooter: { paddingHorizontal: space[20], paddingTop: space[8], gap: space[8] },
  dialogHost: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: space[24] },
  dialogScrim: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: color.scrim,
  },
  dialog: {
    width: '100%',
    maxWidth: size.dialogMax,
    gap: space[12],
    padding: space[24],
    borderRadius: radius.card,
    backgroundColor: color.surfaceRaised,
    ...elevation.lift,
  },
  dialogActions: { gap: space[8], marginTop: space[8] },
  toastHost: { position: 'absolute', left: space[16], right: space[16], alignItems: 'center' },
  toastFade: { width: '100%', alignItems: 'center' },
  toastAction: {
    minWidth: size.target,
    minHeight: size.target,
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: -space[12],
    marginRight: -space[8],
  },
  // Two actions: the words take the whole width and the actions sit under them.
  toastTall: { flexDirection: 'column', alignItems: 'stretch', gap: space[4] },
  toastActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    gap: space[24],
    paddingTop: space[12],
    paddingRight: space[8],
  },
  toastActionText: { fontFamily: FONT.textMedium, textDecorationLine: 'underline' },
  toast: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[16],
    paddingHorizontal: space[16],
    paddingVertical: space[12],
    borderRadius: radius.tile,
    backgroundColor: color.surfaceInverse,
    maxWidth: size.dialogMax,
    width: '100%',
    ...elevation.lift,
  },
});

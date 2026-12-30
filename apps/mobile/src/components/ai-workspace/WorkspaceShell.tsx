/*
 * 02-SCREEN-SPECS.md section 2 "Workspace (project)", App row: canvas first at the top (about 55
 * percent of the window height inside the safe areas), the version strip under it, the page notes,
 * and the persistent `WorkspaceSheet` over the lower area with the Generate bar pinned as its footer
 * at every snap point. From 768 wide (tablet) the settings become a side column with the same
 * components and no sheet. Light only, on the workspace theme.
 */

import { Icon } from '@tatva/icons/native';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { OfflineStripRoom } from '../OfflineStripRoom';
import { breakpoint, radius, size, space } from '@/theme';
import { workspaceColor as c } from '@/theme/workspace';
import { PageScroll } from './page-scroll';
import { SHEET_PEEK, WorkspaceSheet, snapHeights, type SheetSnap } from './WorkspaceSheet';
import { t } from './workspace-copy';
import { WsText } from './ws-kit';

/** The canvas share of the height on a phone (spec section 7, "about 55 percent"). */
export const CANVAS_SHARE = 0.55;
/** RR-4: while a generated design shows, the picture takes more of the height. */
export const RESULT_CANVAS_SHARE = 0.62;
/** The settings column on a tablet (02-SCREEN-SPECS section 2, design proposal). */
const SIDE_COLUMN = 360;

export interface ShellControls {
  /** Opens the sheet to full (the describe box took focus). */
  openFull: () => void;
  /** Rests the sheet (Generate was pressed), so the picture being made is in view. */
  rest: () => void;
}

export function WorkspaceTopBar({
  title,
  saved,
  onBack,
}: {
  title: ReactNode;
  saved?: string | null;
  onBack: () => void;
}) {
  return (
    <>
      <View style={s.top}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('ws.shell.back')}
          onPress={onBack}
          style={s.back}
          testID="ws-back"
        >
          <Icon name="back" size={size.iconMd} color={c.textPrimary} />
        </Pressable>
        <View style={s.titleBox}>{title}</View>
        {saved ? (
          <WsText variant="caption" tone="secondary" live testID="ws-saved">
            {saved}
          </WsText>
        ) : null}
      </View>
      <OfflineStripRoom />
    </>
  );
}

export function WorkspaceShell({
  topBar,
  canvas,
  strip,
  notes,
  settings,
  generate,
  canvasShare = CANVAS_SHARE,
  footerAvoidsKeyboard = false,
  sheetFollowsEnd = false,
  sheetFollowKey,
  sheetRaiseKey = null,
}: {
  topBar: ReactNode;
  /** AI-02: may take the sheet controls ("Change what stays" on a held design opens the sheet). */
  canvas: ReactNode | ((controls: ShellControls) => ReactNode);
  /** RR-4: may take the sheet controls (the result row's Refine with AI opens the sheet). */
  strip?: ReactNode | ((controls: ShellControls) => ReactNode);
  notes?: ReactNode;
  settings: (controls: ShellControls) => ReactNode;
  /** RR-5: may take the sheet controls (the chat composer in the footer opens the sheet). */
  generate: ReactNode | ((controls: ShellControls) => ReactNode);
  /** The canvas share of the phone height (RR-4: larger while a result shows). */
  canvasShare?: number;
  /** RR-5: the footer holds a text box (the chat composer), so it rises above the keyboard. */
  footerAvoidsKeyboard?: boolean;
  /** AI-08 follow-up: the sheet holds the conversation, so it keeps the newest message in view. */
  sheetFollowsEnd?: boolean;
  /** The member's own newest message; a new one brings the conversation down to it. */
  sheetFollowKey?: string | undefined;
  /** AI-05: a new value lifts a resting sheet to half, because the panel has something to show. */
  sheetRaiseKey?: string | null;
}) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [snap, setSnap] = useState<SheetSnap>('peek');
  const [peek, setPeek] = useState(SHEET_PEEK);
  const [locked, setLocked] = useState(false);
  const scrollRef = useRef<ScrollView>(null);
  // Marking lowers the sheet off the picture; the member's panel comes back up when it ends.
  const beforeMark = useRef<SheetSnap>('peek');
  const latestSnap = useRef(snap);
  useEffect(() => {
    latestSnap.current = snap;
  }, [snap]);
  // A layout effect, so it is known before the marking tools of a new picture mount and ask.
  const raising = useRef(false);
  useLayoutEffect(() => {
    raising.current = sheetRaiseKey !== null;
  }, [sheetRaiseKey]);
  const mark = useCallback((marking: boolean) => {
    if (marking) {
      beforeMark.current = latestSnap.current;
      // The panel has something to say about this very picture ("Applied", Undo): it stays in view.
      setSnap(raising.current ? 'half' : 'peek');
      scrollRef.current?.scrollTo({ y: 0, animated: false });
    } else setSnap(beforeMark.current);
  }, []);
  const show = useCallback(() => {
    setSnap((now) => (now === 'full' ? 'half' : now));
    scrollRef.current?.scrollTo({ y: 0, animated: false });
  }, []);
  // Set while drawing, so the sheet never shows one frame at rest with a chosen object in it.
  const [raised, setRaised] = useState<string | null>(null);
  if (raised !== sheetRaiseKey) {
    setRaised(sheetRaiseKey);
    if (sheetRaiseKey && snap === 'peek') setSnap('half');
  }
  const page = useMemo(
    () => ({ gesture: Gesture.Native(), lock: setLocked, mark, show }),
    [mark, show],
  );
  const controls = useMemo<ShellControls>(
    () => ({ openFull: () => setSnap('full'), rest: () => setSnap('peek') }),
    [],
  );
  // The full sheet covers the page and its bar. A screen reader went on to the picture and the looks
  // behind it instead of the conversation in front (TalkBack, 27 Dec).
  const covered = snap === 'full';
  const tablet = width >= breakpoint.md;
  const canvasHeight = Math.round((height - insets.top - insets.bottom) * canvasShare);
  const restingEdge = Math.max(0, peek - radius.sheet);
  const canvasNode = typeof canvas === 'function' ? canvas(controls) : canvas;
  const stripNode = typeof strip === 'function' ? strip(controls) : strip;
  const generateNode = typeof generate === 'function' ? generate(controls) : generate;

  if (tablet)
    return (
      <View style={[s.root, { paddingTop: insets.top }]} testID="ws-shell-tablet">
        {topBar}
        <View style={s.columns}>
          <View style={s.side}>
            <ScrollView
              contentContainerStyle={s.sideBody}
              keyboardShouldPersistTaps="handled"
              automaticallyAdjustKeyboardInsets
            >
              {settings(controls)}
            </ScrollView>
            <View style={[s.sideFooter, { paddingBottom: Math.max(space[16], insets.bottom) }]}>
              {generateNode}
            </View>
          </View>
          <View style={s.main}>
            <View style={s.flex}>{canvasNode}</View>
            {stripNode ? <View style={s.strip}>{stripNode}</View> : null}
            {notes ? <View style={s.notes}>{notes}</View> : null}
          </View>
        </View>
      </View>
    );

  return (
    <View style={[s.root, { paddingTop: insets.top }]} testID="ws-shell">
      <View
        testID="ws-shell-top"
        accessibilityElementsHidden={covered}
        importantForAccessibility={covered ? 'no-hide-descendants' : 'auto'}
      >
        {topBar}
      </View>
      {/* The whole page scrolls, picture included, and ends above the resting sheet: the result's
          own buttons (Save design, Refine) sat behind it on a phone with no way to reach them. */}
      <PageScroll.Provider value={page}>
        <GestureDetector gesture={page.gesture}>
          <ScrollView
            ref={scrollRef}
            testID="ws-shell-scroll"
            accessibilityElementsHidden={covered}
            importantForAccessibility={covered ? 'no-hide-descendants' : 'auto'}
            // The page stops at the resting sheet (less its round corners). Running on behind it, a
            // screen reader put its focus on Save design while the sheet covered the button.
            style={[s.flex, { marginBottom: restingEdge }]}
            scrollEnabled={!locked}
            // AI-08 (found on the phone, 20 Dec): the page ends above the sheet at its current
            // height, not only at peek, so the result's buttons can scroll into view at half too.
            contentContainerStyle={{
              paddingBottom: snapHeights(height, insets.top, peek)[snap] - restingEdge + space[16],
            }}
            keyboardShouldPersistTaps="handled"
          >
            <View style={{ minHeight: canvasHeight }}>{canvasNode}</View>
            {stripNode ? <View style={s.strip}>{stripNode}</View> : null}
            {notes ? <View style={s.notes}>{notes}</View> : null}
          </ScrollView>
        </GestureDetector>
      </PageScroll.Provider>
      <WorkspaceSheet
        snap={snap}
        onSnap={setSnap}
        onPeek={setPeek}
        footer={generateNode}
        footerAvoidsKeyboard={footerAvoidsKeyboard}
        followEnd={sheetFollowsEnd}
        followKey={sheetFollowKey}
      >
        {settings(controls)}
      </WorkspaceSheet>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: c.bgPage },
  flex: { flex: 1 },
  top: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[8],
    minHeight: size.appBar,
    paddingHorizontal: space[8],
    borderBottomWidth: size.hairline,
    borderColor: c.borderSubtle,
  },
  back: { width: size.touch, height: size.touch, alignItems: 'center', justifyContent: 'center' },
  titleBox: { flex: 1 },
  // The page gutter, so the actions line up with the words under the picture.
  strip: { paddingHorizontal: size.gutter, paddingVertical: space[8] },
  notes: { gap: space[8], paddingHorizontal: size.gutter },
  columns: { flex: 1, flexDirection: 'row' },
  side: {
    width: SIDE_COLUMN,
    backgroundColor: c.bgSubtle,
    borderRightWidth: size.hairline,
    borderColor: c.borderSubtle,
  },
  sideBody: { padding: space[20] },
  sideFooter: {
    paddingTop: space[16],
    paddingHorizontal: space[16],
    borderTopWidth: size.hairline,
    borderColor: c.borderSubtle,
  },
  main: { flex: 1 },
});

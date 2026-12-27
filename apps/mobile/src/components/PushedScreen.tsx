import { useCallback, useEffect, useRef, type ReactNode } from 'react';
import {
  KeyboardAvoidingView,
  RefreshControl,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { Pull } from '@/lib/pull';
import { SheetReveal, type Revealed } from '@/lib/sheet-reveal';
import { useReducedMotion } from '@/lib/use-reduced-motion';
import { color, size, space } from '@/theme';
import { AppBar, type AppBarAction } from './AppBar';

/**
 * A pushed screen as the account sheet draws its sections and A-20 (kit phone with a pushed
 * AppBar): back and a title in the bar, the content on the page ground with 16 between blocks,
 * and the action pinned at the bottom above the keyboard (`footerEdge` adds the 1 pt rule).
 * `appBar={false}` drops the bar for a view that replaces the stack (A-20 scheduled); `center`
 * centres the content vertically. `actions` passes trailing icon actions to the bar, for a screen
 * whose primary action lives in the header (020: "+" to start a new project). `banner` sits under
 * the bar and does not scroll (the screen's own offline line, 086). `sheet` takes the footer's
 * place, edge to edge, for a sheet that stays on the page (008, `DetentSheet`). `pull` reads the
 * page again when it is pulled down (`usePull`).
 */
export function PushedScreen({
  title,
  subtitle,
  backLabel,
  banner,
  children,
  footer,
  footerEdge = false,
  sheet,
  onBack,
  appBar = true,
  center = false,
  actions,
  topOn = 0,
  pull,
}: {
  title?: string;
  subtitle?: string;
  backLabel?: string;
  banner?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  footerEdge?: boolean;
  sheet?: ReactNode;
  onBack?: () => void;
  appBar?: boolean;
  center?: boolean;
  actions?: AppBarAction[];
  /** Raise it to bring the top of the page back into sight, where the answer to a press shows. */
  topOn?: number;
  pull?: Pull;
}) {
  const { height } = useWindowDimensions();
  const reduced = useReducedMotion();
  const body = useRef<ScrollView>(null);
  const inner = useRef<View>(null);
  useEffect(() => {
    if (topOn > 0) body.current?.scrollTo({ y: 0, animated: !reduced });
  }, [topOn, reduced]);
  // As in a sheet (see sheet-reveal): what appears out of sight is scrolled to, with what it is
  // about still showing above it.
  const reveal = useCallback(
    (node: Revealed) => {
      if (!inner.current) return;
      node.measureLayout(inner.current, (_x, y) =>
        body.current?.scrollTo({ y: Math.max(0, y - height * 0.3), animated: !reduced }),
      );
    },
    [height, reduced],
  );
  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom', 'left', 'right']}>
      <KeyboardAvoidingView
        style={styles.flex}
        // Android draws edge to edge, so the window no longer shrinks for the keyboard by itself.
        behavior="padding"
      >
        {appBar ? (
          <AppBar
            variant="back"
            title={title}
            subtitle={subtitle}
            backLabel={backLabel}
            onBack={onBack}
            actions={actions}
          />
        ) : null}
        {banner}
        <ScrollView
          ref={body}
          contentContainerStyle={[styles.scroll, center && styles.center]}
          keyboardShouldPersistTaps="handled"
          refreshControl={
            pull ? (
              <RefreshControl
                // As in `Screen`: `enabled` stops the pull on Android; iOS ignores it.
                enabled={!pull.disabled}
                refreshing={pull.refreshing}
                onRefresh={pull.disabled ? undefined : pull.onRefresh}
                tintColor={color.textSecondary}
              />
            ) : undefined
          }
        >
          <View ref={inner} collapsable={false} style={styles.column}>
            <SheetReveal.Provider value={reveal}>{children}</SheetReveal.Provider>
          </View>
        </ScrollView>
        {sheet ??
          (footer ? (
            <View style={[styles.footer, footerEdge && styles.footerEdge]}>
              <View style={styles.footerColumn}>{footer}</View>
            </View>
          ) : null)}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: color.bgPage },
  flex: { flex: 1 },
  scroll: {
    flexGrow: 1,
    paddingHorizontal: size.gutter,
    paddingTop: space[8],
    paddingBottom: space[24],
  },
  center: { justifyContent: 'center' },
  column: { width: '100%', maxWidth: size.readingMax, alignSelf: 'center', gap: space[16] },
  footer: {
    paddingHorizontal: size.gutter,
    paddingTop: space[12],
    paddingBottom: space[16],
    backgroundColor: color.bgPage,
  },
  footerEdge: { borderTopWidth: size.hairline, borderTopColor: color.borderSubtle },
  footerColumn: { width: '100%', maxWidth: size.readingMax, alignSelf: 'center', gap: space[16] },
});

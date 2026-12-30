import { router } from 'expo-router';
import { BrandMark, type IconName } from '@tatva/icons/native';
import { useContext, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { t } from '@/lib/t';
import { color, size, space } from '@/theme';
import { IconButton } from './IconButton';
import { RootBarContext } from './nav/RootBarContext';
import { OfflineStripRoom } from './OfflineStripRoom';
import { Text } from './Text';

/** Above this text size the text action takes its own row under the title. */
const ACTION_BELOW_SCALE = 1.3;
const WORDMARK_HEIGHT = space[16] + space[2];

/** A trailing icon action. Put any count in the label too: "Notifications, 3 unread". */
export interface AppBarAction {
  icon: IconName;
  label: string;
  onPress: () => void;
  badge?: number;
  badgeCap?: number;
  selected?: boolean;
  /** Drawn but not usable; the screen says why (B-02 Share on an empty board). */
  disabled?: boolean;
}

/** The modal variant's one text action ("Save"). */
export interface AppBarTextAction {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  loading?: boolean;
  testID?: string;
}

export interface AppBarProps {
  /**
   * root: wordmark, then at most two trailing icons (cart when it has items, then bell).
   * back: back button and a title. modal: close, a title and one text action.
   */
  variant?: 'root' | 'back' | 'modal';
  /** A string is the screen's title (title-3, at most two lines); a node fills the title slot,
   * for example ProgressSteps on onboarding. */
  title?: ReactNode;
  /** One quiet line under a string title: where this screen belongs (118, the plan's name). */
  subtitle?: string;
  /** back variant: false hides the back button (the first step of a flow). */
  back?: boolean;
  /** Defaults to router.back(), or home when there is no history. */
  onBack?: () => void;
  /** back variant: what the back button says to a screen reader, when it names the place. */
  backLabel?: string;
  /** modal variant: closes the task. */
  onClose?: () => void;
  /** modal variant: what the close button says to a screen reader, when closing drops something. */
  closeLabel?: string;
  /** At most two trailing icon actions. */
  actions?: AppBarAction[];
  /** modal (and back) variant: one text action. */
  action?: AppBarTextAction;
  /** Extra trailing content before the actions. */
  trailing?: ReactNode;
  /** After scroll: a 1 pt bottom edge. */
  scrolled?: boolean;
  /**
   * root variant: the professional's header avatar, leading (D-70-2, D-A1-08, `useAccountAvatar`).
   * With it the wordmark follows the avatar.
   */
  avatar?: ReactNode;
  /**
   * root variant with an avatar: the verification chip, after the avatar in place of the wordmark
   * until the professional is verified (70.5, D-A1-08).
   */
  status?: ReactNode;
  /** false inside a full-screen Modal, which the app's offline strip is not drawn over. */
  strip?: boolean;
}

function goBack() {
  if (router.canGoBack()) router.back();
  else router.replace('/');
}

/**
 * AppBar (06 §12.3, kit 40.25): 64 high on the page ground, never dark, never a search field.
 * Root screens carry the wordmark and put their title in the page body; pushed screens carry back
 * and a title; modal tasks carry close and one text action. No edge at rest, a 1 pt edge after
 * scroll. The title clamps at two lines (A11Y-20); so does the line under it, because it can end
 * in what matters ("My home, version 14").
 */
export function AppBar({
  variant = 'back',
  title,
  subtitle,
  back = true,
  onBack = goBack,
  backLabel = t('states.denied.back'),
  onClose = goBack,
  closeLabel = 'Close',
  actions = [],
  action,
  trailing: ownTrailing,
  scrolled = false,
  avatar: ownAvatar,
  status,
  strip = true,
}: AppBarProps) {
  // SMC-16: with navigation V3 the tabs layout adds the avatar, Search and Messages to every root bar.
  const { fontScale } = useWindowDimensions();
  const shell = useContext(RootBarContext);
  const extras = variant === 'root' ? shell : null;
  const avatar = ownAvatar ?? extras?.avatar;
  const trailing = ownTrailing ?? extras?.trailing;
  // UX-02 FR-2: the header's one Inbox bell counts updates too, so a screen's own notifications
  // bell is not drawn beside it (Home, Portfolio, Account and the rest build their own bar).
  const icons = (extras?.inbox ? actions.filter((a) => a.icon !== 'notifications') : actions).slice(
    0,
    2,
  );
  const mark = (
    <BrandMark
      kind="wordmark"
      height={WORDMARK_HEIGHT}
      style={[styles.wordmark, avatar ? styles.wordmarkAfter : null]}
    />
  );
  const leading =
    variant === 'root' ? (
      avatar ? (
        <View style={styles.lead}>
          {avatar}
          {status ?? mark}
        </View>
      ) : (
        mark
      )
    ) : variant === 'modal' ? (
      <IconButton icon="close" label={closeLabel} onPress={onClose} />
    ) : back ? (
      <IconButton icon="back" label={backLabel} onPress={onBack} />
    ) : null;
  // At a large text size a long title and the action do not fit side by side: words broke in half.
  const below = !!action && fontScale > ACTION_BELOW_SCALE;
  const textAction = action ? (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={action.label}
      accessibilityState={{ disabled: !!action.disabled, busy: !!action.loading }}
      disabled={action.disabled || action.loading}
      onPress={action.onPress}
      // Drawn at 44, touched over 48.
      hitSlop={space[2]}
      style={styles.textAction}
      testID={action.testID}
    >
      {action.loading ? (
        <ActivityIndicator size="small" color={color.textLink} />
      ) : (
        <Text
          variant="label"
          style={{ color: action.disabled ? color.textDisabled : color.textLink }}
        >
          {action.label}
        </Text>
      )}
    </Pressable>
  ) : null;
  return (
    <>
      <View style={[styles.bar, scrolled && styles.scrolled]}>
        {leading}
        <View style={[styles.title, !leading && styles.titleAlone]}>
          {typeof title === 'string' ? (
            <>
              <Text variant="title3" accessibilityRole="header" numberOfLines={subtitle ? 1 : 2}>
                {title}
              </Text>
              {subtitle ? (
                <Text
                  variant="caption"
                  tone="secondary"
                  numberOfLines={2}
                  testID="app-bar-subtitle"
                >
                  {subtitle}
                </Text>
              ) : null}
            </>
          ) : (
            title
          )}
        </View>
        {trailing}
        {below ? null : textAction}
        {icons.map((a) => (
          <IconButton
            key={a.label}
            icon={a.icon}
            label={a.label}
            onPress={a.onPress}
            badge={a.badge}
            badgeCap={a.badgeCap}
            selected={a.selected}
            disabled={a.disabled}
          />
        ))}
      </View>
      {below ? (
        <View style={styles.actionBelow} testID="app-bar-action-below">
          {textAction}
        </View>
      ) : null}
      {strip ? <OfflineStripRoom /> : null}
    </>
  );
}

const styles = StyleSheet.create({
  bar: {
    minHeight: size.appBar,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: space[8],
    backgroundColor: color.bgPage,
  },
  scrolled: { borderBottomWidth: size.hairline, borderBottomColor: color.borderSubtle },
  wordmark: { marginLeft: space[12] },
  wordmarkAfter: { marginLeft: space[8] },
  lead: { flexDirection: 'row', alignItems: 'center', gap: space[4] },
  title: { flex: 1, minWidth: 0, paddingLeft: space[4], justifyContent: 'center' },
  titleAlone: { paddingLeft: space[12] },
  actionBelow: { alignItems: 'flex-end', paddingHorizontal: space[8] },
  textAction: {
    minHeight: size.target,
    minWidth: size.target,
    paddingHorizontal: space[12],
    alignItems: 'center',
    justifyContent: 'center',
  },
});

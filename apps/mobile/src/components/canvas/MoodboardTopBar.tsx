import { Icon } from '@tatva/icons/native';
import type { IconName } from '@tatva/icons';
import { memo } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useSteady } from '@/lib/use-steady';
import { color, radius, size, space } from '@/theme';
import { Text } from '../Text';
import { MINI_TARGET } from './CanvasChrome';
import { EDITOR_WORDS as W } from './ergonomics-copy';

export type SaveState = 'saved' | 'saving' | 'offline' | 'waiting' | 'viewing' | null;
const STATE: Record<Exclude<SaveState, null>, { words: () => string; icon: IconName | null }> = {
  saved: { words: () => W.saved, icon: 'check' },
  saving: { words: () => W.saving, icon: null },
  offline: { words: () => W.offline, icon: 'offline' },
  waiting: { words: () => W.waiting, icon: 'status-attention' },
  viewing: { words: () => W.viewing, icon: 'show' },
};

/**
 * MB-04 FR-6, FR-8: the top bar of the phone moodboard editor. Undo and redo always stand here; held,
 * they say what they would change. The state chip says whether the work is safe. `extra` is for one
 * more control before More (comments, MB-07).
 */
export function MoodboardTopBar({
  name,
  state,
  undoWhat,
  redoWhat,
  readOnly,
  onBack,
  onUndo,
  onRedo,
  onSay,
  onMore,
  extra,
}: {
  name: string;
  state: SaveState;
  /** What the next undo and redo change; null when there is nothing to undo or redo. */
  undoWhat: string | null;
  redoWhat: string | null;
  readOnly: boolean;
  onBack: () => void;
  onUndo: () => void;
  onRedo: () => void;
  /** Says a line on the screen and to a screen reader. */
  onSay: (words: string) => void;
  onMore: () => void;
  extra?: React.ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const chip = state ? STATE[state] : null;
  return (
    <View style={[styles.bar, { paddingTop: insets.top }]} testID="moodboard-top">
      <View style={styles.row}>
        <BarButton icon="back" label={W.back} onPress={onBack} />
        <View
          style={styles.middle}
          accessible
          accessibilityRole="header"
          accessibilityLiveRegion="polite"
          accessibilityLabel={chip ? `${name}. ${chip.words()}.` : name}
        >
          <Text variant="label" numberOfLines={1}>
            {name}
          </Text>
          {chip ? (
            <View style={styles.chip} testID="save-status">
              {chip.icon ? (
                <Icon name={chip.icon} size={size.iconSm} color={color.textSecondary} />
              ) : (
                <ActivityIndicator size="small" color={color.textSecondary} />
              )}
              <Text variant="caption" tone="secondary" numberOfLines={1} style={styles.words}>
                {chip.words()}
              </Text>
            </View>
          ) : null}
        </View>
        {readOnly ? null : (
          <>
            <BarButton
              icon="undo"
              label={W.undo}
              value={undoWhat}
              disabled={undoWhat === null}
              onPress={onUndo}
              onLongPress={() => undoWhat !== null && onSay(W.undoWhat(undoWhat))}
            />
            <BarButton
              icon="redo"
              label={W.redo}
              value={redoWhat}
              disabled={redoWhat === null}
              onPress={onRedo}
              onLongPress={() => redoWhat !== null && onSay(W.redoWhat(redoWhat))}
            />
          </>
        )}
        {extra}
        <BarButton icon="more" label={W.more} onPress={onMore} />
      </View>
    </View>
  );
}

interface BarButtonProps {
  icon: IconName;
  label: string;
  value?: string | null;
  /** Something new is waiting; the label says so too. */
  dot?: boolean;
  disabled?: boolean;
  onPress: () => void;
  onLongPress?: () => void;
}

/** One 48 pt control of the bar. `value` is said after the name, so a hold is never needed. */
export function BarButton({ onPress, onLongPress, ...shown }: BarButtonProps) {
  const press = useSteady(onPress);
  const hold = useSteady(onLongPress);
  return <BarFace {...shown} onPress={press} onLongPress={onLongPress ? hold : undefined} />;
}

/** Drawn again only when what it shows changes (MB-04 AC-2). */
const BarFace = memo(function BarShown({
  icon,
  label,
  value,
  dot = false,
  disabled = false,
  onPress,
  onLongPress,
}: BarButtonProps) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      // Android keeps the old words when a value is taken away, so an ended step is sent as empty.
      accessibilityValue={value === undefined ? undefined : { text: value ?? '' }}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      onLongPress={onLongPress}
      style={({ pressed }) => [styles.button, pressed && styles.pressed]}
    >
      <Icon
        name={icon}
        size={size.iconLg}
        color={disabled ? color.textDisabled : color.textPrimary}
      />
      {dot ? <View style={styles.dot} testID="bar-dot" /> : null}
    </Pressable>
  );
});

const styles = StyleSheet.create({
  bar: {
    backgroundColor: color.surfaceRaised,
    borderBottomWidth: size.hairline,
    borderBottomColor: color.borderSubtle,
  },
  row: { minHeight: size.appBar, flexDirection: 'row', alignItems: 'center' },
  middle: { flex: 1, minWidth: 0 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: space[4] },
  words: { flexShrink: 1 },
  button: {
    width: MINI_TARGET,
    height: MINI_TARGET,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.float,
  },
  pressed: { backgroundColor: color.surfaceSelected },
  dot: {
    position: 'absolute',
    top: space[8],
    right: space[8],
    width: space[8],
    height: space[8],
    borderRadius: space[4],
    backgroundColor: color.dangerText,
  },
});

import { Icon } from '@tatva/icons/native';
import { useState } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { color, elevation, radius, size, space, typography } from '@/theme';
import { IconButton } from './IconButton';
import { Text } from './Text';

/**
 * SearchField (06 §12.19, kit 40.11): 56 pt pill with search icon, clear button and a searching
 * spinner; bronze edge and halo on focus. `onFilters` adds the separate filter IconButton named
 * with the active count ("Filters, 2 active") and a Badge. Disabled (offline) draws the subtle
 * pill with no shadow and says why under it.
 */
export function SearchField({
  value,
  onChangeText,
  label,
  placeholder,
  searching = false,
  onSubmit,
  disabled = false,
  disabledReason,
  onFilters,
  filterCount = 0,
  autoFocus = false,
  maxLength,
  caption,
  onPressLink,
}: {
  value: string;
  onChangeText: (v: string) => void;
  label: string;
  placeholder?: string;
  searching?: boolean;
  onSubmit?: () => void;
  disabled?: boolean;
  disabledReason?: string;
  onFilters?: () => void;
  filterCount?: number;
  autoFocus?: boolean;
  maxLength?: number;
  /** A note under the field while it is usable ("Type at least 2 characters."). */
  caption?: string;
  /** Resting on H-30 the field is a link with no caret: a tap opens H-31 (field state 1). */
  onPressLink?: () => void;
}) {
  const [focused, setFocused] = useState(false);
  const ink = disabled ? color.textDisabled : color.textSecondary;
  if (onPressLink) {
    return (
      <View style={styles.wrap}>
        <Pressable
          accessibilityRole="search"
          accessibilityLabel={label}
          accessibilityHint={disabled ? disabledReason : undefined}
          accessibilityState={{ disabled }}
          disabled={disabled}
          onPress={onPressLink}
          style={[styles.field, disabled && styles.disabled]}
        >
          <Icon name="search" size={size.iconMd} color={ink} />
          <Text
            variant="bodyLg"
            style={[styles.flex, { color: disabled ? color.textDisabled : color.textTertiary }]}
            numberOfLines={1}
          >
            {placeholder}
          </Text>
        </Pressable>
        {disabled && disabledReason ? (
          <Text variant="caption" tone="tertiary">
            {disabledReason}
          </Text>
        ) : null}
      </View>
    );
  }
  // Android wraps a long hint onto a second, clipped line, whatever the field is told. So it is drawn
  // here on one line that ends in an ellipsis. The label already names the field for TalkBack.
  const drawHint = Platform.OS === 'android' && !!placeholder;
  const field = (
    <View
      // See PhoneField: without this, Android closes the keyboard as it opens.
      collapsable={false}
      style={[styles.field, focused && styles.focused, disabled && styles.disabled]}
      accessibilityRole="search"
    >
      {searching ? (
        <ActivityIndicator size="small" color={color.textSecondary} />
      ) : (
        <Icon name="search" size={size.iconMd} color={ink} />
      )}
      <View style={styles.flex}>
        <TextInput
          value={value}
          onChangeText={onChangeText}
          placeholder={drawHint ? undefined : placeholder}
          placeholderTextColor={disabled ? color.textDisabled : color.textTertiary}
          accessibilityLabel={label}
          accessibilityHint={disabled ? disabledReason : undefined}
          accessibilityState={{ disabled, busy: searching }}
          editable={!disabled}
          returnKeyType="search"
          autoFocus={autoFocus}
          maxLength={maxLength}
          onSubmitEditing={onSubmit}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          style={styles.input}
        />
        {drawHint && value.length === 0 ? (
          <Text
            variant="bodyLg"
            numberOfLines={1}
            pointerEvents="none"
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={[styles.hint, { color: disabled ? color.textDisabled : color.textTertiary }]}
          >
            {placeholder}
          </Text>
        ) : null}
      </View>
      {value.length > 0 && !disabled ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Clear search"
          onPress={() => onChangeText('')}
          style={styles.clear}
        >
          <Icon name="close" size={size.iconMd} color={color.textSecondary} />
        </Pressable>
      ) : null}
    </View>
  );
  return (
    <View style={styles.wrap}>
      {onFilters ? (
        <View style={styles.row}>
          <View style={styles.flex}>{field}</View>
          <IconButton
            icon="filters"
            label={filterCount > 0 ? `Filters, ${filterCount} active` : 'Filters'}
            badge={filterCount}
            disabled={disabled}
            onPress={onFilters}
          />
        </View>
      ) : (
        field
      )}
      {disabled && disabledReason ? (
        <Text variant="caption" tone="tertiary">
          {disabledReason}
        </Text>
      ) : caption && !disabled ? (
        <Text variant="caption" tone="tertiary" accessibilityLiveRegion="polite">
          {caption}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: space[8] },
  row: { flexDirection: 'row', alignItems: 'center', gap: space[8] },
  flex: { flex: 1 },
  field: {
    minHeight: size.search,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[12],
    paddingHorizontal: space[20],
    borderRadius: radius.ctl,
    borderWidth: size.hairline,
    borderColor: color.borderControl,
    backgroundColor: color.surfaceRaised,
    ...elevation.soft,
  },
  focused: {
    borderColor: color.borderSelected,
    shadowColor: color.focusHalo,
    shadowOpacity: 1,
    shadowRadius: size.halo,
    shadowOffset: { width: 0, height: 0 },
  },
  disabled: {
    backgroundColor: color.bgSubtle,
    borderColor: color.borderDefault,
    shadowOpacity: 0,
    elevation: 0,
  },
  input: { ...typography.bodyLg, color: color.textPrimary },
  hint: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, textAlignVertical: 'center' },
  clear: {
    minWidth: size.target,
    minHeight: size.target,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: -space[12],
  },
});

import { Icon, type IconName } from '@tatva/icons/native';
import {
  forwardRef,
  useEffect,
  useId,
  useImperativeHandle,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  ActivityIndicator,
  Keyboard,
  Platform,
  Pressable,
  StyleSheet,
  TextInput,
  View,
  type TextInputProps,
} from 'react-native';
import { color, FONT, radius, size, space, typography } from '@/theme';
import { FieldMessage } from './FieldMessage';
import { Text } from './Text';

/** A control inside the field's right edge with a 44 × 44 target (A11Y-13): "Paste", "Clear link". */
export interface FieldAction {
  label: string;
  onPress: () => void;
  /** Icon only: the label becomes the accessible name. */
  icon?: IconName;
}

export interface TextFieldProps extends Omit<TextInputProps, 'style' | 'multiline'> {
  label: string;
  helper?: string;
  error?: string | null;
  optional?: boolean;
  prefix?: ReactNode;
  suffix?: ReactNode;
  /** Show a counter when the field has a limit (REQ-MSG, REQ-PRO). */
  maxLength?: number;
  showCounter?: boolean;
  /**
   * Counter wording: "7/60" by default, "55 of 60" where the sheet writes it (A-05), "950 / 1,000"
   * with grouped digits (A-22).
   */
  counterStyle?: 'slash' | 'of' | 'spaced';
  /** TextArea variant: at least 140 high, as the kit draws it. */
  multiline?: boolean;
  /**
   * One line of text that may be long (a line item, a title): it wraps and the field grows, so all
   * of it can be read. Android shows only the end of a long single-line value. Return still submits.
   */
  wraps?: boolean;
  /** Read-only: subtle fill, primary text (a value that is set elsewhere). */
  readOnly?: boolean;
  /** Disabled: subtle fill and disabled text; put the reason in `helper`. */
  disabled?: boolean;
  /** Server-side checks: a spinner while validating, a success check and line when accepted. */
  status?: 'validating' | 'success';
  action?: FieldAction;
}

const SHEET_OPEN_MS = 350;

/**
 * TextField and TextArea (06 §12.9, §12.12, kit 40.3 and 40.4): label above in every state,
 * boxed 52 pt field, helper or error beneath with the counter on the same line. Focus: selected
 * border plus halo. Value at body-lg (17) so iOS never zooms. Disabled and read-only differ:
 * read-only keeps the value in primary ink, disabled greys it.
 */
export const TextField = forwardRef<TextInput, TextFieldProps>(function TextField(
  {
    label,
    helper,
    error,
    optional,
    prefix,
    suffix,
    maxLength,
    showCounter,
    counterStyle = 'slash',
    multiline,
    wraps,
    readOnly,
    disabled,
    status,
    action,
    value,
    autoFocus,
    ...input
  },
  ref,
) {
  const [focused, setFocused] = useState(false);
  const id = useId();
  const field = useRef<TextInput>(null);
  useImperativeHandle(ref, () => field.current as TextInput, []);
  // In a sheet Android focuses the field before the sheet's window can take a keyboard, so the
  // field looked ready and nothing opened. Focus follows once the window is up.
  const later = !!autoFocus && Platform.OS === 'android';
  useEffect(() => {
    if (!later) return;
    const t = setTimeout(() => field.current?.focus(), SHEET_OPEN_MS);
    return () => clearTimeout(t);
  }, [later]);
  // Android's back gesture closes the keyboard and leaves the field focused, so what was typed was
  // never taken (a size, a name) and Save stayed off. Closing the keyboard now leaves the field.
  useEffect(() => {
    if (!focused || Platform.OS !== 'android') return;
    const sub = Keyboard.addListener('keyboardDidHide', () =>
      TextInput.State.currentlyFocusedInput()?.blur(),
    );
    return () => sub.remove();
  }, [focused]);
  const length = typeof value === 'string' ? value.length : 0;
  const off = disabled || input.editable === false;
  const over = !!maxLength && length > maxLength;
  const counter =
    showCounter && maxLength
      ? counterStyle === 'of'
        ? `${length} of ${maxLength}`
        : counterStyle === 'spaced'
          ? `${length.toLocaleString('en-IN')} / ${maxLength.toLocaleString('en-IN')}`
          : `${length}/${maxLength}`
      : null;
  const ActionIcon = action?.icon;
  return (
    <View style={styles.wrap}>
      <Text variant="small" tone="secondary" style={styles.label} nativeID={`${id}-label`}>
        {label}
        {optional ? ' (optional)' : ''}
      </Text>
      <View
        // See PhoneField: without this, Android closes the keyboard as it opens.
        collapsable={false}
        style={[
          styles.field,
          multiline && styles.multiline,
          focused && styles.focused,
          !!error && styles.error,
          readOnly && styles.readOnly,
          off && styles.disabled,
        ]}
      >
        {affix(prefix)}
        <TextInput
          ref={field}
          autoFocus={autoFocus && !later}
          value={value}
          maxLength={maxLength}
          multiline={multiline || wraps}
          submitBehavior={wraps ? 'blurAndSubmit' : undefined}
          editable={!readOnly && !off}
          accessibilityLabel={label}
          accessibilityLabelledBy={`${id}-label`}
          accessibilityHint={error ?? helper}
          accessibilityState={{ disabled: off, busy: status === 'validating' }}
          placeholderTextColor={off ? color.textDisabled : color.textTertiary}
          style={[
            styles.input,
            multiline && styles.inputMultiline,
            off && { color: color.textDisabled },
          ]}
          {...input}
          onFocus={(e) => {
            setFocused(true);
            input.onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            input.onBlur?.(e);
          }}
        />
        {status === 'validating' ? (
          <ActivityIndicator size="small" color={color.textTertiary} />
        ) : status === 'success' ? (
          <View accessible accessibilityLabel="Accepted">
            <Icon name="status-success" size={size.iconMd} color={color.successText} />
          </View>
        ) : null}
        {affix(suffix)}
        {action ? (
          <Pressable
            hitSlop={space[2]}
            accessibilityRole="button"
            accessibilityLabel={action.label}
            disabled={off}
            onPress={action.onPress}
            style={styles.action}
          >
            {ActionIcon ? (
              <Icon
                name={ActionIcon}
                size={size.iconMd}
                color={off ? color.textDisabled : color.actionPrimary}
              />
            ) : (
              <Text variant="label" style={{ color: off ? color.textDisabled : color.textLink }}>
                {action.label}
              </Text>
            )}
          </Pressable>
        ) : null}
      </View>
      {error || helper || counter ? (
        <View style={styles.helperRow}>
          <View style={styles.helper}>
            {error ? (
              <FieldMessage message={error} />
            ) : helper ? (
              <Text
                variant="small"
                style={{ color: status === 'success' ? color.successText : color.textTertiary }}
              >
                {helper}
              </Text>
            ) : null}
          </View>
          {counter ? (
            <Text variant="caption" style={[styles.counter, over && styles.counterOver]}>
              {counter}
            </Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );
});

/** A unit given as a word ("ft") is drawn as text: React Native has no bare strings in a view. */
const affix = (node: ReactNode) =>
  typeof node === 'string' ? (
    <Text variant="body" tone="secondary">
      {node}
    </Text>
  ) : (
    node
  );

const styles = StyleSheet.create({
  wrap: { gap: space[8] },
  label: { fontFamily: FONT.textMedium },
  field: {
    minHeight: size.field,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[12],
    paddingHorizontal: space[16],
    borderRadius: radius.field,
    borderWidth: size.hairline,
    borderColor: color.borderControl,
    backgroundColor: color.surfaceRaised,
  },
  multiline: { alignItems: 'flex-start', paddingVertical: space[16], minHeight: size.textArea },
  focused: {
    borderColor: color.borderSelected,
    shadowColor: color.focusHalo,
    shadowOpacity: 1,
    shadowRadius: size.halo,
    shadowOffset: { width: 0, height: 0 },
  },
  error: { borderColor: color.borderError },
  readOnly: { backgroundColor: color.bgSubtle, borderColor: color.borderDefault },
  disabled: { backgroundColor: color.bgSubtle, borderColor: color.borderDefault },
  input: {
    ...typography.bodyLg,
    flex: 1,
    color: color.textPrimary,
    paddingVertical: space[12],
    // Android: with font padding an empty field is taller inside than its box, so it counts as
    // something to scroll and keeps a swipe that starts on it; the page then did not move.
    includeFontPadding: false,
  },
  inputMultiline: {
    minHeight: size.textArea - space[16] * 2,
    textAlignVertical: 'top',
    paddingVertical: 0,
  },
  action: {
    minWidth: size.target,
    minHeight: size.target,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: -space[12],
  },
  helperRow: { flexDirection: 'row', justifyContent: 'space-between', gap: space[8] },
  helper: { flex: 1 },
  counter: { color: color.textTertiary, fontVariant: ['tabular-nums'] },
  counterOver: { color: color.dangerText },
});

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';
import { color, radius, size, space, typography } from '@/theme';
import { Button } from '../Button';
import { IconButton } from '../IconButton';
import { Text } from '../Text';
import { COMPOSER } from './copy';

export const MESSAGE_MAX = 4000;
export const COUNTER_FROM = 3500;

/**
 * A3 (tatva-boards "B-06 / From conversation"): "Message {owner}" returns to the thread with the
 * composer focused. B-06 asks for it before going back; M-02 takes it once when it is in front.
 */
const focusFor = new Set<string>();

export function requestComposerFocus(conversationId: string): void {
  focusFor.add(conversationId);
}

export function takeComposerFocus(conversationId: string): boolean {
  return focusFor.delete(conversationId);
}

/**
 * PR-1 (PR-02 "Ask for changes", D-PR1-41): text to start the composer with, taken once by M-02 when it is
 * in front, with the focus. The reader's own draft stays after it.
 */
const textFor = new Map<string, string>();

export function requestComposerText(conversationId: string, text: string): void {
  textFor.set(conversationId, text);
  focusFor.add(conversationId);
}

export function takeComposerText(conversationId: string): string | null {
  const text = textFor.get(conversationId) ?? null;
  textFor.delete(conversationId);
  return text;
}

/**
 * The composer (kit `textarea`, 51.5): one row of an optional leading button (the Amendment A
 * menu, "Tools" or "More actions", D-NG-21), the field and Send (44 by 44).
 * No attach, camera, emoji or voice. The field grows from one line to six; Send is the button
 * and Return adds a line. The counter shows from 3,500 (D-P9-34) and the field stops at 4,000.
 * When sending is paused (offline, the hourly limit) the reason sits above and the draft stays.
 */
export function Composer({
  value,
  onChange,
  onSend,
  placeholderName,
  notice,
  sendDisabled = false,
  leading,
  placeholder,
  focusSignal = 0,
  actionsBelow = false,
}: {
  value: string;
  onChange: (text: string) => void;
  onSend: (text: string) => void;
  placeholderName: string;
  /** Offline or rate-limit line above the field. */
  notice?: string | null;
  sendDisabled?: boolean;
  leading?: ReactNode;
  /** Replaces "Message {first}" ("Reply to {first}" before a professional's first reply). */
  placeholder?: string;
  /** Each new value focuses the field (B-06 "Message {owner}" returning here). */
  focusSignal?: number;
  /**
   * 079 V7: the thread puts a labelled "Send" button on its own row under the field, instead of the
   * 44 point icon beside it. Other composers (the enquiry and the kit page) keep the icon row.
   */
  actionsBelow?: boolean;
}) {
  const input = useRef<TextInput>(null);
  useEffect(() => {
    if (focusSignal > 0) input.current?.focus();
  }, [focusSignal]);
  const hint = placeholder ?? COMPOSER.placeholder(placeholderName);
  const [emptyTapped, setEmptyTapped] = useState(false);
  const length = value.length;
  const atLimit = length >= MESSAGE_MAX;
  const send = () => {
    if (!value.trim()) {
      setEmptyTapped(true);
      return;
    }
    setEmptyTapped(false);
    onSend(value);
  };
  return (
    <View style={styles.wrap}>
      {notice && !actionsBelow ? (
        <Text variant="small" tone="secondary" accessibilityLiveRegion="polite">
          {notice}
        </Text>
      ) : null}
      {emptyTapped && !value.trim() ? (
        <Text variant="small" tone="danger" accessibilityLiveRegion="polite">
          {COMPOSER.empty}
        </Text>
      ) : null}
      {atLimit ? (
        <Text variant="small" tone="secondary">
          {COMPOSER.limit}
        </Text>
      ) : null}
      <View style={styles.row}>
        {leading}
        <TextInput
          ref={input}
          accessibilityLabel={hint}
          placeholder={hint}
          placeholderTextColor={color.textTertiary}
          value={value}
          onChangeText={(t) => onChange(t.slice(0, MESSAGE_MAX))}
          maxLength={MESSAGE_MAX}
          multiline
          numberOfLines={6}
          dataDetectorTypes="none"
          style={styles.field}
        />
        {actionsBelow ? null : (
          <IconButton
            icon="send"
            label={COMPOSER.send}
            variant="filled"
            onPress={send}
            disabled={sendDisabled}
          />
        )}
      </View>
      {actionsBelow ? (
        <View style={styles.actions}>
          <Button
            label={COMPOSER.send}
            icon="send"
            onPress={send}
            disabled={sendDisabled}
            fullWidth={false}
            testID="composer-send"
          />
        </View>
      ) : null}
      {notice && actionsBelow ? (
        // 080 V6: the reason sits below the Attach and Send row, right aligned under the button it
        // explains, so the field and the actions never move when the connection drops.
        <Text
          variant="small"
          tone="secondary"
          style={styles.notice}
          accessibilityLiveRegion="polite"
          testID="composer-notice"
        >
          {notice}
        </Text>
      ) : null}
      {length >= COUNTER_FROM ? (
        <Text variant="caption" tone="secondary" style={styles.counter}>
          {COMPOSER.counter(length)}
        </Text>
      ) : null}
    </View>
  );
}

const LINE = typography.body.lineHeight ?? 22;

const styles = StyleSheet.create({
  wrap: {
    gap: space[4],
    paddingHorizontal: space[12],
    paddingVertical: space[8],
    borderTopWidth: size.hairline,
    borderTopColor: color.borderSubtle,
    backgroundColor: color.surfaceRaised,
  },
  row: { flexDirection: 'row', alignItems: 'flex-end', gap: space[8] },
  // 079 V7: the action row sits under the field; the send button is pushed to the right.
  actions: { flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center' },
  notice: { textAlign: 'right' },
  field: {
    ...typography.body,
    flex: 1,
    minHeight: size.target,
    maxHeight: LINE * 6 + space[16],
    paddingHorizontal: space[12],
    paddingVertical: space[8],
    borderRadius: radius.card,
    borderWidth: size.hairline,
    borderColor: color.borderControl,
    color: color.textPrimary,
    backgroundColor: color.surfaceRaised,
  },
  counter: { alignSelf: 'flex-end' },
});

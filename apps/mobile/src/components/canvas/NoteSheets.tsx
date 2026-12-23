import type { MoodboardNotesSummary } from '@tatva/contracts';
import { scene } from '@tatva/core';
import * as Clipboard from 'expo-clipboard';
import { useEffect, useState } from 'react';
import { AccessibilityInfo, StyleSheet, View } from 'react-native';
import { commentsApi } from '@/lib/canvas/comments';
import { color, space } from '@/theme';
import { Button } from '../Button';
import { ErrorState, Skeleton } from '../States';
import { Text } from '../Text';
import { TextField } from '../TextField';
import { CanvasSheet } from './CanvasSheet';
import { COMMENT_WORDS as W } from './comments-copy';

/** MB-07 FR-1: the words of a note with a line to an item. */
export function NoteSheet({
  item,
  initial,
  onClose,
  onDone,
}: {
  item: string;
  initial: string;
  onClose: () => void;
  onDone: (words: string) => void;
}) {
  const [text, setText] = useState(initial);
  return (
    <CanvasSheet
      visible
      onClose={onClose}
      title={initial ? W.noteEdit : W.noteTitle(item)}
      footer={
        <Button
          label={W.done}
          disabled={!text.trim()}
          onPress={() => onDone(text.trim())}
          testID="note-done"
        />
      }
    >
      <TextField
        label={W.noteLabel}
        value={text}
        onChangeText={(t) => setText(t.slice(0, scene.CALLOUT_MAX))}
        maxLength={scene.CALLOUT_MAX}
        showCounter
        counterStyle="of"
        helper={W.noteHint}
        wraps
        autoFocus
        testID="note-words"
      />
    </CanvasSheet>
  );
}

/** MB-07 FR-6: notes and open comments as lines, written by code from what people typed. */
export function NotesSummarySheet({
  docId,
  offline,
  onClose,
}: {
  docId: string;
  offline: boolean;
  onClose: () => void;
}) {
  const [data, setData] = useState<MoodboardNotesSummary | 'failed' | null>(null);
  const [tries, setTries] = useState(0);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    let live = true;
    void commentsApi.notes(docId).then(
      (r) => live && setData(r),
      () => live && setData('failed'),
    );
    return () => {
      live = false;
    };
  }, [docId, tries, offline]);
  const lines = data && data !== 'failed' ? data.lines : [];
  return (
    <CanvasSheet
      visible
      onClose={onClose}
      title={W.summary}
      footer={
        lines.length ? (
          <Button
            icon={copied ? 'check' : 'duplicate'}
            label={copied ? W.copied : W.copy}
            onPress={() =>
              void Clipboard.setStringAsync(lines.map((l) => l.line).join('\n')).then(() => {
                setCopied(true);
                AccessibilityInfo.announceForAccessibility(W.copied);
              })
            }
          />
        ) : undefined
      }
    >
      {data === null ? (
        <Skeleton lines={4} />
      ) : data === 'failed' ? (
        <ErrorState
          title={W.summaryFailed}
          message={W.failedBody}
          onRetry={() => {
            setData(null);
            setTries((n) => n + 1);
          }}
        />
      ) : lines.length ? (
        <>
          <Text variant="small" tone="secondary">
            {W.summaryHint}
          </Text>
          <View accessibilityRole="list" testID="notes-lines">
            {lines.map((l, i) => (
              <View
                key={`${l.thread_id ?? l.element_id ?? ''}-${i}`}
                accessible
                accessibilityLabel={l.line}
                style={styles.line}
              >
                <Text variant="label">{l.name}</Text>
                <Text variant="body" selectable>
                  {l.text}
                </Text>
              </View>
            ))}
          </View>
        </>
      ) : (
        <Text tone="secondary">{W.summaryEmpty}</Text>
      )}
    </CanvasSheet>
  );
}

const styles = StyleSheet.create({
  line: {
    gap: space[4],
    paddingVertical: space[12],
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: color.borderSubtle,
  },
});

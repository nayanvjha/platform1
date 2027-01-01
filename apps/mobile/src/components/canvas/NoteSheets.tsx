import type { MoodboardNotesSummary } from '@tatva/contracts';
import { scene } from '@tatva/core';
import * as Clipboard from 'expo-clipboard';
import { useEffect, useState } from 'react';
import { AccessibilityInfo, StyleSheet, View } from 'react-native';
import { router, type Href } from 'expo-router';
import { commentsApi } from '@/lib/canvas/comments';
import { consultationOn } from '@/lib/consultation';
import { useFeatures } from '@/lib/features';
import { discoverHref } from '@/lib/nav-v3';
import { shortlistApi, shortlistOn } from '@/lib/shortlist';
import { color, space } from '@/theme';
import { Button } from '../Button';
import { ListRow } from '../Display';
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
  projectId = null,
  offline,
  onClose,
}: {
  docId: string;
  /** The home the moodboard is in: its saved professionals can be asked with these notes. */
  projectId?: string | null;
  offline: boolean;
  onClose: () => void;
}) {
  const features = useFeatures();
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
          {projectId && consultationOn(features) && shortlistOn(features) ? (
            <AskWithNotes docId={docId} projectId={projectId} offline={offline} onLeave={onClose} />
          ) : null}
        </>
      ) : (
        <Text tone="secondary">{W.summaryEmpty}</Text>
      )}
    </CanvasSheet>
  );
}

/** MB-07 FR-6: the notes become the message of a consultation request (HZ-09), theirs to change. */
function AskWithNotes({
  docId,
  projectId,
  offline,
  onLeave,
}: {
  docId: string;
  projectId: string;
  offline: boolean;
  onLeave: () => void;
}) {
  const [pros, setPros] = useState<{ slug: string; name: string }[] | 'failed' | null>(null);
  const [tries, setTries] = useState(0);
  useEffect(() => {
    if (offline) return;
    let live = true;
    void shortlistApi.list(projectId).then(
      (r) =>
        live &&
        setPros(
          r.entries.flatMap((e) =>
            e.available && e.slug
              ? [{ slug: e.slug, name: e.business_name ?? e.display_name ?? W.askSomeone }]
              : [],
          ),
        ),
      () => live && setPros('failed'),
    );
    return () => {
      live = false;
    };
  }, [projectId, offline, tries]);
  const go = (to: Href) => {
    onLeave();
    router.push(to);
  };
  return (
    <View style={styles.ask} testID="notes-ask">
      <Text variant="title3" accessibilityRole="header">
        {W.ask}
      </Text>
      <Text variant="small" tone="secondary">
        {offline ? W.askOffline : Array.isArray(pros) && !pros.length ? W.askNone : W.askHint}
      </Text>
      {offline ? null : pros === null ? (
        <Skeleton lines={2} />
      ) : pros === 'failed' ? (
        <>
          <Text variant="small">{W.askFailed}</Text>
          <Button
            size="sm"
            variant="secondary"
            fullWidth={false}
            label={W.askRetry}
            onPress={() => {
              setPros(null);
              setTries((n) => n + 1);
            }}
          />
        </>
      ) : pros.length ? (
        pros.map((p) => (
          <ListRow
            key={p.slug}
            title={p.name}
            icon="account"
            onPress={() =>
              go({
                pathname: '/messages/consultation/[slug]',
                params: { slug: p.slug, project: projectId, notes: docId },
              })
            }
          />
        ))
      ) : (
        <Button
          size="sm"
          variant="secondary"
          fullWidth={false}
          label={W.askFind}
          onPress={() => go(discoverHref())}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  ask: { gap: space[8], paddingTop: space[24] },
  line: {
    gap: space[4],
    paddingVertical: space[12],
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: color.borderSubtle,
  },
});

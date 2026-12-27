import type { CanvasThread } from '@tatva/contracts';
import { Icon } from '@tatva/icons/native';
import { useCallback, useState } from 'react';
import { AccessibilityInfo, Pressable, StyleSheet, View } from 'react-native';
import { ApiError } from '@/lib/api';
import { track } from '@/lib/analytics';
import { commentsApi, type CommentAnchor, type Comments } from '@/lib/canvas/comments';
import { inboxTime } from '@/lib/dates';
import { color, radius, size, space } from '@/theme';
import { Button } from '../Button';
import { Avatar, FilterChip } from '../Display';
import { ErrorState, Skeleton } from '../States';
import { useBlockReport } from '../safety/useBlockReport';
import { Text } from '../Text';
import { TextField } from '../TextField';
import { CanvasSheet } from './CanvasSheet';
import { MINI_TARGET } from './CanvasChrome';
import { SHEET_GRID } from './PinnedSheet';
import { COMMENT_WORDS as W } from './comments-copy';

export const COMMENT_MAX = 1000;

/** What the panel shows: everything, one thread, the threads of one item, or a new comment. */
export type CommentsAt =
  | { on: 'all' }
  | { on: 'thread'; id: string }
  | { on: 'pin'; ids: string[] }
  | { on: 'new'; anchor: CommentAnchor; item: string | null };

/**
 * MB-07 (SCR-25): the comments of a moodboard. Newest first; a thread opens with its reply box above
 * the keyboard. Someone who may only look sees the comments and no box.
 */
export function CommentsPanel({
  visible,
  onClose,
  docId,
  comments: c,
  at,
  onAt,
  itemOf,
  canComment,
  offline,
  showResolved,
  onShowResolved,
}: {
  visible: boolean;
  onClose: () => void;
  docId: string;
  comments: Comments;
  at: CommentsAt;
  onAt: (at: CommentsAt) => void;
  /** What the thread is about, or null for a spot on the page. */
  itemOf: (t: CanvasThread) => string | null;
  canComment: boolean;
  offline: boolean;
  showResolved: boolean;
  onShowResolved: (on: boolean) => void;
}) {
  const { seen, unread } = c;
  const safety = useBlockReport('B-04');
  const close = useCallback(() => {
    // FR-5: what was on the screen has been read once the panel closes.
    if (unread && !offline) seen();
    onClose();
  }, [seen, unread, offline, onClose]);
  const threads = c.threads ?? [];
  const thread = at.on === 'thread' ? threads.find((t) => t.id === at.id) : undefined;
  const list = threads
    .filter((t) => (at.on === 'pin' ? at.ids.includes(t.id) : true))
    .filter((t) => showResolved || !t.resolved_at)
    .sort((a, b) => b.last_activity_at.localeCompare(a.last_activity_at));
  const anyResolved = threads.some((t) => t.resolved_at);
  const title =
    at.on === 'new'
      ? at.item
        ? W.onItem(at.item)
        : W.onSpot
      : thread
        ? (itemOf(thread) ?? W.onSpot)
        : W.comments;
  const writing = at.on === 'new' || !!thread;
  return (
    <CanvasSheet
      visible={visible}
      onClose={close}
      title={title}
      opensAt={SHEET_GRID}
      head={
        writing || at.on === 'pin' ? (
          <Button
            size="sm"
            variant="tertiary"
            fullWidth={false}
            icon="back"
            label={W.allComments}
            onPress={() => onAt({ on: 'all' })}
          />
        ) : anyResolved ? (
          <View style={styles.row}>
            <FilterChip
              label={W.showResolved}
              selected={showResolved}
              onPress={() => onShowResolved(!showResolved)}
            />
          </View>
        ) : undefined
      }
      footer={
        writing && canComment ? (
          <Box
            // Another thread is another box; what was typed in this one stays while it is open.
            key={thread?.id ?? 'new'}
            reply={!!thread}
            offline={offline}
            send={async (body) => {
              const made = thread
                ? await commentsApi.reply(thread.id, body)
                : at.on === 'new'
                  ? await commentsApi.start(docId, at.anchor, body)
                  : null;
              if (!made) return;
              track('canvas_comment_added', { kind: thread ? 'reply' : 'thread' });
              c.put(made);
              onAt({ on: 'thread', id: made.id });
            }}
          />
        ) : undefined
      }
    >
      {at.on === 'new' ? null : c.failed ? (
        <ErrorState title={W.failed} message={W.failedBody} onRetry={() => void c.reload()} />
      ) : c.threads === null ? (
        <View testID="comments-loading">
          <Skeleton preset="avatar" />
          <Skeleton preset="avatar" />
          <Skeleton preset="avatar" />
        </View>
      ) : thread ? (
        <Thread
          t={thread}
          canComment={canComment && !offline}
          onChanged={c.put}
          offline={offline}
          onReport={(cm) =>
            safety.open({
              target: {
                kind: 'board_comment',
                first: cm.author_name ?? W.former,
                quote: cm.body ?? '',
              },
              report: { target_type: 'canvas_comment', target_id: cm.id },
              block: { canvas_comment_id: cm.id },
              // It has left this person's list, and may take its thread with it.
              onDone: () => {
                onAt({ on: 'all' });
                void c.reload();
              },
            })
          }
        />
      ) : list.length ? (
        <View accessibilityRole="list">
          {list.map((t) => (
            <Row
              key={t.id}
              t={t}
              item={itemOf(t)}
              onPress={() => onAt({ on: 'thread', id: t.id })}
            />
          ))}
        </View>
      ) : (
        <Text tone="secondary">
          {anyResolved ? W.emptyOpen : canComment ? W.empty : W.emptyViewer}
        </Text>
      )}
      {safety.sheet}
    </CanvasSheet>
  );
}

const nameOf = (c: CanvasThread['comments'][number]) =>
  c.mine ? W.you : (c.author_name ?? W.former);

function Row({ t, item, onPress }: { t: CanvasThread; item: string | null; onPress: () => void }) {
  const first = t.comments[0];
  const replies = Math.max(0, t.comments.length - 1);
  const about = t.orphaned ? W.itemGone : (item ?? W.onSpot);
  const said = [
    t.unread ? W.isNew : null,
    first ? nameOf(first) : null,
    first?.body ?? W.removedComment,
    about,
    W.replies(replies),
    t.resolved_at ? W.resolved : null,
  ];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={said.filter(Boolean).join(', ')}
      onPress={onPress}
      style={({ pressed }) => [styles.thread, pressed && styles.pressed]}
      testID={`thread-${t.id}`}
    >
      <Avatar name={first?.author_name ?? W.former} size="md" />
      <View style={styles.words}>
        <View style={styles.row}>
          <Text variant="label" numberOfLines={1} style={styles.grow}>
            {first ? nameOf(first) : W.former}
          </Text>
          {t.unread ? <View style={styles.dot} testID="thread-new" /> : null}
          <Text variant="caption" tone="secondary">
            {inboxTime(t.last_activity_at)}
          </Text>
        </View>
        <Text variant="body" numberOfLines={2} tone={t.resolved_at ? 'secondary' : 'primary'}>
          {first?.body ?? W.removedComment}
        </Text>
        <View style={styles.row}>
          {t.resolved_at ? (
            <Icon name="check" size={size.iconSm} color={color.textSecondary} />
          ) : null}
          <Text variant="caption" tone="secondary" numberOfLines={1} style={styles.grow}>
            {[t.resolved_at ? W.resolved : null, about, replies ? W.replies(replies) : null]
              .filter(Boolean)
              .join(' · ')}
          </Text>
        </View>
      </View>
    </Pressable>
  );
}

function Thread({
  t,
  canComment,
  onChanged,
  offline,
  onReport,
}: {
  t: CanvasThread;
  canComment: boolean;
  onChanged: (t: CanvasThread) => void;
  offline: boolean;
  onReport: (c: CanvasThread['comments'][number]) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const settle = async () => {
    setBusy(true);
    setNote('');
    try {
      const next = await commentsApi.resolve(t.id, !t.resolved_at);
      onChanged(next);
      AccessibilityInfo.announceForAccessibility(next.resolved_at ? W.resolved : W.reopen);
    } catch {
      setNote(W.failedBody);
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={styles.gap}>
      {t.orphaned ? (
        <Text variant="caption" tone="secondary">
          {W.itemGone}
        </Text>
      ) : null}
      {t.comments.map((cm) => (
        <View key={cm.id}>
          <View accessible style={styles.comment}>
            <Avatar name={cm.author_name ?? W.former} size="md" />
            <View style={styles.words}>
              <View style={styles.row}>
                <Text variant="label" numberOfLines={1} style={styles.grow}>
                  {nameOf(cm)}
                </Text>
                <Text variant="caption" tone="secondary">
                  {inboxTime(cm.created_at)}
                </Text>
              </View>
              <Text variant="body" tone={cm.body ? 'primary' : 'secondary'}>
                {cm.body ?? W.removedComment}
              </Text>
            </View>
          </View>
          {!cm.mine && cm.author_name && cm.body ? (
            <View style={styles.row}>
              <Button
                size="sm"
                variant="tertiary"
                fullWidth={false}
                label={W.report}
                accessibilityLabel={W.reportA11y(cm.author_name)}
                disabled={offline}
                onPress={() => onReport(cm)}
                testID={`comment-report-${cm.id}`}
              />
            </View>
          ) : null}
        </View>
      ))}
      {canComment ? (
        <Button
          size="sm"
          variant="secondary"
          fullWidth={false}
          icon={t.resolved_at ? 'undo' : 'check'}
          label={t.resolved_at ? W.reopen : W.resolve}
          loading={busy}
          onPress={() => void settle()}
        />
      ) : t.resolved_at ? (
        <Text variant="caption" tone="secondary">
          {W.resolved}
        </Text>
      ) : null}
      {note ? (
        <Text variant="caption" tone="danger" accessibilityLiveRegion="polite">
          {note}
        </Text>
      ) : null}
    </View>
  );
}

function Box({
  reply,
  offline,
  send,
}: {
  reply: boolean;
  offline: boolean;
  send: (body: string) => Promise<void>;
}) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const left = COMMENT_MAX - text.length;
  const go = async () => {
    setBusy(true);
    setError(null);
    try {
      await send(text.trim());
      setText('');
    } catch (e) {
      setError(e instanceof ApiError && e.status === 429 ? W.tooMany : W.notSent);
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={styles.box}>
      <TextField
        label={reply ? W.reply : W.write}
        value={text}
        onChangeText={setText}
        wraps
        error={offline ? null : error}
        helper={offline ? W.offline : W.left(left)}
        testID="comment-box"
      />
      <Button
        icon="send"
        label={W.send}
        loading={busy}
        loadingLabel={W.sending}
        disabled={offline || !text.trim() || left < 0}
        onPress={() => void go()}
        testID="comment-send"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space[8] },
  gap: { gap: space[16] },
  grow: { flex: 1, minWidth: 0 },
  words: { flex: 1, minWidth: 0, gap: space[4] },
  thread: {
    minHeight: MINI_TARGET,
    flexDirection: 'row',
    gap: space[12],
    paddingVertical: space[12],
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: color.borderSubtle,
  },
  pressed: { backgroundColor: color.surfaceSelected },
  comment: { flexDirection: 'row', gap: space[12] },
  dot: {
    width: space[8],
    height: space[8],
    borderRadius: radius.round,
    backgroundColor: color.dangerText,
  },
  box: { gap: space[8] },
});

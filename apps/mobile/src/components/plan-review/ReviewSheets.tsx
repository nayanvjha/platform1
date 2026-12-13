import { PLAN_COMMENT_MAX, type PlanComment, type PlanThread } from '@tatva/contracts';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button } from '@/components/Button';
import { StatusPill } from '@/components/Display';
import { BottomSheet, Dialog } from '@/components/Overlays';
import { Banner } from '@/components/States';
import { Text } from '@/components/Text';
import { TextField } from '@/components/TextField';
import { ApiError, NetworkError } from '@/lib/api';
import { planReviewApi } from '@/lib/plan-review';
import { shortDate } from '@/lib/pro-onboarding';
import { space } from '@/theme';
import { PLAN_REVIEW } from './copy';

/** Who wrote a comment, in words: "You", their first name, or "Former member". */
export function authorName(c: PlanComment): string {
  if (c.author.is_me) return PLAN_REVIEW.you;
  return c.author.first_name ?? PLAN_REVIEW.someone;
}

/** A comment's text, or what stands in for it when removed or hidden. */
export function commentText(c: PlanComment): string {
  if (c.body !== null) return c.body;
  return c.state === 'hidden' ? PLAN_REVIEW.hidden : PLAN_REVIEW.removed;
}

/** The words for a comment that did not post: the server's limit, offline, or a plain retry. */
export function commentProblem(e: unknown, fallback: string): string {
  if (e instanceof NetworkError) return PLAN_REVIEW.offline;
  if (e instanceof ApiError && e.code === 'PLAN_COMMENT_LIMIT_REACHED') return PLAN_REVIEW.tooMany;
  return fallback;
}

/**
 * Design parity P2.18: write a new comment, pinned to a spot or on the whole plan. The caller sends
 * it (`POST /plans/:id/threads`); this only holds the words.
 */
export function ComposeDialog({
  visible,
  title,
  label,
  confirmLabel,
  submittingLabel,
  body,
  onSend,
  onCancel,
}: {
  visible: boolean;
  title: string;
  label: string;
  confirmLabel: string;
  submittingLabel: string;
  body?: string;
  /** Resolves with null when sent, or the problem in words. */
  onSend: (text: string) => Promise<string | null>;
  onCancel: () => void;
}) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const close = () => {
    setText('');
    setProblem(null);
    onCancel();
  };
  const send = async () => {
    if (!text.trim() || busy) return;
    setBusy(true);
    setProblem(null);
    const p = await onSend(text.trim());
    setBusy(false);
    if (p) {
      setProblem(p);
      return;
    }
    setText('');
  };
  return (
    <Dialog
      visible={visible}
      title={title}
      body={body}
      confirmLabel={confirmLabel}
      submittingLabel={submittingLabel}
      submitting={busy}
      onConfirm={() => void send()}
      onCancel={close}
      error={problem}
    >
      <TextField
        label={label}
        value={text}
        onChangeText={setText}
        maxLength={PLAN_COMMENT_MAX}
        multiline
        testID="review-compose"
      />
    </Dialog>
  );
}

/**
 * Design parity P2.18: one comment thread, its comments oldest first, a reply, and resolve or
 * reopen. Each write is the existing thread route; the answer is the updated thread.
 */
export function ThreadSheet({
  planId,
  n,
  thread,
  currentVersion,
  onChange,
  onClose,
}: {
  planId: string;
  n: number;
  thread: PlanThread | null;
  currentVersion: number;
  onChange: (t: PlanThread) => void;
  onClose: () => void;
}) {
  const [reply, setReply] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  if (!thread) return null;
  const run = async (write: () => Promise<PlanThread>, fallback: string, after?: () => void) => {
    setBusy(true);
    setProblem(null);
    try {
      onChange(await write());
      after?.();
    } catch (e) {
      setProblem(commentProblem(e, fallback));
    } finally {
      setBusy(false);
    }
  };
  const sendReply = () => {
    const text = reply.trim();
    if (!text) return;
    void run(
      () => planReviewApi.reply(planId, thread.id, text),
      PLAN_REVIEW.replyFailed,
      () => setReply(''),
    );
  };
  return (
    <BottomSheet
      visible
      onClose={onClose}
      title={PLAN_REVIEW.threadTitle(n)}
      footer={
        <View style={styles.footer}>
          <Button
            label={PLAN_REVIEW.reply}
            onPress={sendReply}
            disabled={busy || !reply.trim()}
            loading={busy}
            testID="thread-reply-send"
          />
          <Button
            label={thread.resolved ? PLAN_REVIEW.reopen : PLAN_REVIEW.resolve}
            variant="secondary"
            onPress={() =>
              void run(
                () => planReviewApi.resolve(planId, thread.id, !thread.resolved),
                PLAN_REVIEW.resolveFailed,
              )
            }
            disabled={busy}
            testID="thread-resolve"
          />
        </View>
      }
    >
      <View style={styles.body} testID={`thread-${thread.id}`}>
        <View style={styles.row}>
          <StatusPill
            tone={thread.resolved ? 'success' : 'warning'}
            icon={thread.resolved ? 'status-success' : 'comment'}
            label={thread.resolved ? PLAN_REVIEW.statusResolved : PLAN_REVIEW.statusOpen}
          />
          {thread.anchor.kind === 'plan' ? (
            <Text variant="caption" tone="secondary">
              {PLAN_REVIEW.wholePlan}
            </Text>
          ) : null}
          {thread.made_on_version !== currentVersion ? (
            <Text variant="caption" tone="secondary">
              {PLAN_REVIEW.olderVersion(thread.made_on_version)}
            </Text>
          ) : null}
        </View>
        {thread.orphaned_in_version !== null ? (
          <Text variant="caption" tone="secondary">
            {PLAN_REVIEW.elementGone(thread.orphaned_in_version)}
          </Text>
        ) : null}
        {thread.comments.map((c) => (
          <View key={c.id} style={styles.comment}>
            <Text variant="label">{authorName(c)}</Text>
            <Text variant="body" tone={c.body === null ? 'tertiary' : 'primary'}>
              {commentText(c)}
            </Text>
            <Text variant="caption" tone="tertiary">
              {shortDate(c.created_at)}
            </Text>
          </View>
        ))}
        <TextField
          label={PLAN_REVIEW.replyLabel}
          value={reply}
          onChangeText={setReply}
          maxLength={PLAN_COMMENT_MAX}
          multiline
          testID="thread-reply"
        />
        {problem ? <Banner tone="danger" title={problem} /> : null}
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  body: { gap: space[12] },
  footer: { gap: space[8] },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space[8] },
  comment: { gap: space[4] },
});

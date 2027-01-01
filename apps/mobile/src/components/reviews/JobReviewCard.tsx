import type { JobReview, ReviewDisputeReason } from '@tatva/contracts';
import { useState } from 'react';
import { Share, View, type StyleProp, type ViewStyle } from 'react-native';
import { Button } from '@/components/Button';
import { ListRow } from '@/components/Display';
import { Stack } from '@/components/Layout';
import { BottomSheet, useToast } from '@/components/Overlays';
import { Banner } from '@/components/States';
import { Text } from '@/components/Text';
import { TextField } from '@/components/TextField';
import { messageFor } from '@/lib/errors';
import { useLoad } from '@/lib/design';
import { publicUrl } from '@/lib/share';
import { useFeatures } from '@/lib/features';
import { DISPUTE_LABELS, REVIEW_COPY, reviewRefusal, reviewsApi, reviewsOn } from '@/lib/reviews';
import { ReviewCard, ReviewForm, useReviewDraft, type ReviewDraft } from './ReviewParts';

const toBody = (d: ReviewDraft) => ({
  rating: d.rating,
  body: d.body.trim(),
  answers: d.answers,
  ...(d.title.trim() ? { title: d.title.trim() } : {}),
});

/**
 * HZ-05 (SCR-53 and SCR-66, inside the job screen, P11): the homeowner of a handed-over or closed job
 * writes (or edits) their review here; the professional asks for one by a share link, replies once,
 * or asks Tatva to check it. Draws nothing while `mvx_reviews` is off (legal gate: counsel wording).
 */
export function JobReviewCard({
  projectId,
  jobTitle,
  proName,
  offline,
  requestToken,
  style,
}: {
  style?: StyleProp<ViewStyle>;
  projectId: string;
  jobTitle: string;
  proName?: string | null;
  offline: boolean;
  requestToken?: string;
}) {
  const on = reviewsOn(useFeatures());
  const toast = useToast();
  const state = useLoad(
    async () => (on ? await reviewsApi.state(projectId) : null),
    `job-review:${on}:${projectId}`,
  );
  const [draft, setDraft] = useReviewDraft();
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [reply, setReply] = useState('');
  const [disputing, setDisputing] = useState(false);
  const [local, setLocal] = useState<JobReview | null>(null);
  if (!on || !state.data) return null;
  const s = state.data;
  const review = local ?? s.review;

  const fail = (err: unknown) => toast(reviewRefusal(err) ?? messageFor(err));
  async function run(task: () => Promise<JobReview>, done?: string) {
    setBusy(true);
    try {
      setLocal(await task());
      if (done) toast(done);
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  }

  async function ask() {
    setBusy(true);
    try {
      const link = await reviewsApi.request(projectId);
      await Share.share({
        message: REVIEW_COPY.shareMessage(
          proName ?? 'Your designer',
          jobTitle,
          link.token,
          publicUrl(`/reviews/${link.token}`),
        ),
      });
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  }

  let body;
  if (s.role === 'homeowner') {
    if (!s.eligible && !review) {
      body = (
        <Text variant="small" tone="secondary">
          {REVIEW_COPY.notEligible}
        </Text>
      );
    } else if (!review || editing) {
      body = (
        <Stack gap={12}>
          <Text variant="small" tone="secondary">
            {REVIEW_COPY.writeIntro}
          </Text>
          <ReviewForm
            draft={draft}
            onChange={setDraft}
            offline={offline}
            sending={busy}
            sendLabel={editing ? REVIEW_COPY.save : REVIEW_COPY.send}
            onSend={() =>
              void run(
                () =>
                  editing && review
                    ? reviewsApi.edit(review.id, toBody(draft))
                    : reviewsApi.write(projectId, {
                        ...toBody(draft),
                        ...(requestToken ? { request_token: requestToken } : {}),
                      }),
                editing ? undefined : REVIEW_COPY.sent,
              ).then(() => setEditing(false))
            }
          />
        </Stack>
      );
    } else {
      body = (
        <Stack gap={8}>
          <StatusLine review={review} />
          <ReviewCard review={review} />
          {review.can_edit ? (
            <Button
              label={REVIEW_COPY.edit}
              variant="secondary"
              size="sm"
              fullWidth={false}
              onPress={() => {
                setDraft({
                  rating: review.rating,
                  title: review.title ?? '',
                  body: review.body,
                  answers: review.answers,
                });
                setEditing(true);
              }}
              testID="review-edit"
            />
          ) : null}
        </Stack>
      );
    }
  } else if (!review) {
    body = s.eligible ? (
      <Stack gap={8}>
        <Text variant="small" tone="secondary">
          {REVIEW_COPY.askBody}
        </Text>
        <Button
          label={REVIEW_COPY.ask}
          icon="share"
          variant="secondary"
          loading={busy}
          disabled={offline}
          onPress={() => void ask()}
          testID="review-ask"
        />
      </Stack>
    ) : (
      <Text variant="small" tone="secondary">
        {REVIEW_COPY.notEligible}
      </Text>
    );
  } else {
    body = (
      <Stack gap={8}>
        <StatusLine review={review} />
        <ReviewCard review={review} />
        {review.can_reply ? (
          <Stack gap={8}>
            <TextField
              label={REVIEW_COPY.replyLabel}
              value={reply}
              multiline
              maxLength={500}
              showCounter
              onChangeText={setReply}
              testID="review-reply"
            />
            <Button
              label={REVIEW_COPY.reply}
              size="sm"
              fullWidth={false}
              loading={busy}
              disabled={offline || reply.trim().length === 0}
              onPress={() => void run(() => reviewsApi.reply(review.id, { body: reply.trim() }))}
              testID="review-reply-send"
            />
          </Stack>
        ) : null}
        {review.can_dispute ? (
          <Button
            label={REVIEW_COPY.dispute}
            variant="tertiary"
            size="sm"
            fullWidth={false}
            disabled={offline}
            onPress={() => setDisputing(true)}
          />
        ) : null}
        <BottomSheet
          visible={disputing}
          onClose={() => setDisputing(false)}
          title={REVIEW_COPY.disputeTitle}
        >
          {(Object.keys(DISPUTE_LABELS) as ReviewDisputeReason[]).map((r) => (
            <ListRow
              key={r}
              title={DISPUTE_LABELS[r]}
              onPress={() => {
                setDisputing(false);
                void run(
                  () => reviewsApi.dispute(review.id, { reason_code: r }),
                  REVIEW_COPY.disputed,
                );
              }}
            />
          ))}
        </BottomSheet>
      </Stack>
    );
  }

  return (
    <View style={style} testID="job-review-card">
      <Stack gap={12}>
        <Text variant="title3" accessibilityRole="header">
          {review && !editing
            ? s.role === 'homeowner'
              ? REVIEW_COPY.yours
              : REVIEW_COPY.fromClient
            : s.role === 'homeowner'
              ? REVIEW_COPY.writeTitle
              : REVIEW_COPY.askTitle}
        </Text>
        {body}
      </Stack>
    </View>
  );
}

function StatusLine({ review }: { review: JobReview }) {
  if (review.status === 'held') return <Banner tone="warning" title={REVIEW_COPY.held} />;
  if (review.status === 'removed') return <Banner tone="danger" title={REVIEW_COPY.removed} />;
  if (review.dispute?.status === 'open') return <Banner tone="info" title={REVIEW_COPY.disputed} />;
  return null;
}

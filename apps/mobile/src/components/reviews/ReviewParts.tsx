import {
  RATING_WORDS,
  REVIEW_ANSWER_LABELS,
  REVIEW_BODY_MAX,
  REVIEW_BODY_MIN,
  type PublicReview,
  type ReviewAnswers,
  type ReviewSummary,
} from '@tatva/contracts';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Button } from '@/components/Button';
import { FilterChip, StatusPill } from '@/components/Display';
import { Row, Stack } from '@/components/Layout';
import { Text } from '@/components/Text';
import { TextField } from '@/components/TextField';
import { REVIEW_COPY, reviewDay } from '@/lib/reviews';
import { color, radius, size, space } from '@/theme';

type Rating = 1 | 2 | 3 | 4 | 5;
const STARS: Rating[] = [1, 2, 3, 4, 5];

/** Read-only stars with the value in words for TalkBack. */
export function Stars({ value }: { value: number }) {
  const n = Math.round(value) as Rating;
  return (
    <Row gap={2} accessible accessibilityLabel={REVIEW_COPY.starLabel(n, RATING_WORDS[n] ?? '')}>
      {STARS.map((s) => (
        <Text
          key={s}
          variant="small"
          style={{ color: s <= n ? color.textPrimary : color.textTertiary }}
          importantForAccessibility="no"
        >
          {s <= n ? '\u2605' : '\u2606'}
        </Text>
      ))}
    </Row>
  );
}

/** The 48 dp star row of the write screen: "3 of 5, Good". */
export function StarPicker({ value, onChange }: { value: number; onChange: (r: Rating) => void }) {
  return (
    <Stack gap={4}>
      <Row gap={4} accessibilityRole="radiogroup">
        {STARS.map((s) => (
          <Pressable
            hitSlop={space[2]}
            key={s}
            onPress={() => onChange(s)}
            accessibilityRole="radio"
            accessibilityState={{ checked: value === s }}
            accessibilityLabel={REVIEW_COPY.starLabel(s, RATING_WORDS[s])}
            style={styles.star}
            testID={`star-${s}`}
          >
            <Text
              variant="title1"
              style={{ color: s <= value ? color.actionPrimary : color.textTertiary }}
              importantForAccessibility="no"
            >
              {s <= value ? '\u2605' : '\u2606'}
            </Text>
          </Pressable>
        ))}
      </Row>
      {value > 0 ? (
        <Text variant="small" tone="secondary">
          {REVIEW_COPY.starLabel(value, RATING_WORDS[value as Rating])}
        </Text>
      ) : null}
    </Stack>
  );
}

export interface ReviewDraft {
  rating: number;
  title: string;
  body: string;
  answers: ReviewAnswers;
}

/** The write and edit form. The draft lives in the parent, so going offline keeps the words. */
export function ReviewForm({
  draft,
  onChange,
  onSend,
  sending,
  offline,
  sendLabel = REVIEW_COPY.send,
}: {
  draft: ReviewDraft;
  onChange: (d: ReviewDraft) => void;
  onSend: () => void;
  sending: boolean;
  offline: boolean;
  sendLabel?: string;
}) {
  const bodyLen = draft.body.trim().length;
  const ready = draft.rating > 0 && bodyLen >= REVIEW_BODY_MIN && bodyLen <= REVIEW_BODY_MAX;
  const toggle = (k: keyof ReviewAnswers) =>
    onChange({ ...draft, answers: { ...draft.answers, [k]: !draft.answers[k] } });
  return (
    <Stack gap={16}>
      <Stack gap={8}>
        <Text variant="label">{REVIEW_COPY.ratingLabel}</Text>
        <StarPicker value={draft.rating} onChange={(rating) => onChange({ ...draft, rating })} />
      </Stack>
      <TextField
        label={REVIEW_COPY.titleLabel}
        value={draft.title}
        maxLength={80}
        onChangeText={(title) => onChange({ ...draft, title })}
      />
      <TextField
        label={REVIEW_COPY.bodyLabel}
        helper={REVIEW_COPY.bodyHint}
        value={draft.body}
        multiline
        maxLength={REVIEW_BODY_MAX}
        showCounter
        onChangeText={(body) => onChange({ ...draft, body })}
        testID="review-body"
      />
      <Row gap={8} wrap>
        {(Object.keys(REVIEW_ANSWER_LABELS) as (keyof ReviewAnswers)[]).map((k) => (
          <FilterChip
            key={k}
            label={REVIEW_ANSWER_LABELS[k]}
            selected={!!draft.answers[k]}
            onPress={() => toggle(k)}
          />
        ))}
      </Row>
      <Button
        label={sendLabel}
        loading={sending}
        loadingLabel={REVIEW_COPY.sending}
        disabled={!ready || offline}
        reason={offline ? REVIEW_COPY.offline : undefined}
        onPress={onSend}
        testID="review-send"
      />
    </Stack>
  );
}

/**
 * One review card: stars, date, "Verified job", body, the reply indented, "Edited". The tick answers
 * are not on it: they show only as counts, in `ReviewSummaryBlock` (HZ-05 FR-2).
 */
export function ReviewCard({
  review,
  onReport,
}: {
  review: PublicReview;
  /** HZ-05: "Report this review", offered to a signed-in member who is not the author or the professional. */
  onReport?: (review: PublicReview) => void;
}) {
  return (
    <View style={styles.card} testID={`review-${review.id}`}>
      <Stack gap={8}>
        <Row gap={8} wrap>
          <Stars value={review.rating} />
          <StatusPill tone="success" icon="status-success" label={REVIEW_COPY.verifiedJob} />
        </Row>
        {review.title ? <Text variant="title3">{review.title}</Text> : null}
        <Text variant="body">{review.body}</Text>
        <Text variant="caption" tone="tertiary">
          {[
            review.author_label,
            review.city,
            reviewDay(review.created_at),
            review.edited_at ? REVIEW_COPY.edited(reviewDay(review.edited_at)) : null,
          ]
            .filter(Boolean)
            .join(' · ')}
        </Text>
        {review.reply ? (
          <View style={styles.reply}>
            <Text variant="label">{REVIEW_COPY.replied}</Text>
            <Text variant="small">{review.reply.body}</Text>
          </View>
        ) : null}
        {onReport ? (
          <Button
            label={REVIEW_COPY.report}
            variant="tertiary"
            size="sm"
            fullWidth={false}
            onPress={() => onReport(review)}
            testID={`review-report-${review.id}`}
          />
        ) : null}
      </Stack>
    </View>
  );
}

/**
 * "4.6 (12 reviews)" or "New on Tatva" with the count, bars with text counts, and how many
 * homeowners ticked each answer.
 */
export function ReviewSummaryBlock({ summary }: { summary: ReviewSummary }) {
  const n = summary.review_count;
  const ticked = (Object.keys(REVIEW_ANSWER_LABELS) as (keyof ReviewAnswers)[]).filter(
    (k) => summary.answer_counts[k] > 0,
  );
  return (
    <Stack gap={8} testID="review-summary">
      <Text variant="title3">
        {summary.rating_avg !== null
          ? REVIEW_COPY.ratingLine(summary.rating_avg, n)
          : `${REVIEW_COPY.newOnTatva} · ${REVIEW_COPY.count(n)}`}
      </Text>
      {n > 0
        ? ([5, 4, 3, 2, 1] as const).map((s) => {
            const c = summary.distribution[String(s) as '1'];
            return (
              <Row
                key={s}
                gap={8}
                accessible
                accessibilityLabel={`${s === 1 ? '1 star' : `${s} stars`}, ${c}`}
              >
                <Text variant="small" style={styles.barLabel}>
                  {s}
                </Text>
                <View style={styles.track}>
                  <View style={[styles.fill, { flex: n ? c / n : 0 }]} />
                  <View style={{ flex: n ? 1 - c / n : 1 }} />
                </View>
                <Text variant="small" tone="secondary" style={styles.barLabel}>
                  {c}
                </Text>
              </Row>
            );
          })
        : null}
      {ticked.length ? (
        <Stack gap={4} testID="review-answer-counts">
          <Text variant="label">{REVIEW_COPY.answersTitle}</Text>
          <Text variant="small" tone="secondary">
            {ticked
              .map((k) => `${REVIEW_ANSWER_LABELS[k]}: ${summary.answer_counts[k]}`)
              .join(' · ')}
          </Text>
        </Stack>
      ) : null}
    </Stack>
  );
}

export function useReviewDraft(initial?: Partial<ReviewDraft>) {
  return useState<ReviewDraft>({ rating: 0, title: '', body: '', answers: {}, ...initial });
}

const styles = StyleSheet.create({
  star: {
    minWidth: size.target,
    minHeight: size.target,
    alignItems: 'center',
    justifyContent: 'center',
  },
  card: {
    paddingVertical: space[12],
    borderBottomWidth: size.hairline,
    borderBottomColor: color.borderSubtle,
  },
  reply: {
    marginLeft: space[16],
    paddingLeft: space[12],
    borderLeftWidth: size.indicator,
    borderLeftColor: color.borderDefault,
    gap: space[4],
  },
  barLabel: { width: space[24], textAlign: 'center' },
  track: {
    flex: 1,
    flexDirection: 'row',
    height: space[8],
    borderRadius: radius.ctl,
    overflow: 'hidden',
    backgroundColor: color.bgSunken,
  },
  fill: { backgroundColor: color.textSecondary },
});

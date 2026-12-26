import type { PublicReview, ReviewSummary } from '@tatva/contracts';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Button } from '@/components/Button';
import { Stack } from '@/components/Layout';
import { ErrorState, Skeleton } from '@/components/States';
import { Text } from '@/components/Text';
import { useLoad } from '@/lib/design';
import { useFeatures } from '@/lib/features';
import { REVIEW_COPY, reviewsApi, reviewsOn } from '@/lib/reviews';
import { ReviewCard, ReviewSummaryBlock } from './ReviewParts';
import { onSafetyChange } from '@/lib/safety';

/**
 * HZ-05 (SCR-53 read side, HZ-07 FR-5): a professional's reviews on their profile. The summary with
 * the count always beside the rating ("New on Tatva" below 3 reviews), bars with text counts, the
 * first 3 reviews and "See all". Its own error and retry, so a failure never blanks the profile. Draws
 * nothing while `mvx_reviews` is off.
 */
export function ProfileReviews({
  slug,
  onSummary,
  onReport,
}: {
  slug: string;
  /** HZ-07 FR-2: the header repeats the rating with its count from this one read. */
  onSummary?: (summary: ReviewSummary) => void;
  /** HZ-05: report one review (absent for the owner of the profile). */
  onReport?: (review: PublicReview) => void;
}) {
  const on = reviewsOn(useFeatures());
  const first = useLoad(
    async () => (on ? await reviewsApi.page(slug) : null),
    `reviews:${on}:${slug}`,
  );
  const summary = first.data?.summary;
  useEffect(() => {
    if (summary) onSummary?.(summary);
  }, [summary, onSummary]);
  const [more, setMore] = useState<{ items: PublicReview[]; cursor: string | null } | null>(null);
  const [loading, setLoading] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const { reload } = first;
  // PT-10 FR-3: a reported review leaves this list, so it reads again from the first page.
  useEffect(
    () =>
      onSafetyChange(() => {
        setMore(null);
        reload();
      }),
    [reload],
  );
  if (!on) return null;
  if (!first.data && first.error) {
    return (
      <ErrorState
        title={REVIEW_COPY.loadFailed}
        message="Check your connection and try again."
        error={first.error}
        onRetry={first.reload}
      />
    );
  }
  if (!first.data) return <Skeleton preset="lines" />;
  const page = first.data;
  const shown = expanded ? [...page.data, ...(more?.items ?? [])] : page.data.slice(0, 3);
  const cursor = more ? more.cursor : page.next_cursor;

  async function loadMore() {
    if (!cursor) return;
    setLoading(true);
    try {
      const next = await reviewsApi.page(slug, cursor);
      setMore({ items: [...(more?.items ?? []), ...next.data], cursor: next.next_cursor });
    } finally {
      setLoading(false);
    }
  }

  return (
    <View testID="profile-reviews">
      <Stack gap={12}>
        <Text variant="title2" accessibilityRole="header">
          {REVIEW_COPY.sectionTitle}
        </Text>
        <ReviewSummaryBlock summary={page.summary} />
        {page.summary.review_count === 0 ? (
          <Text variant="small" tone="secondary">
            {REVIEW_COPY.empty}
          </Text>
        ) : (
          shown.map((r) => <ReviewCard key={r.id} review={r} onReport={onReport} />)
        )}
        {!expanded && page.summary.review_count > 3 ? (
          <Button
            label={REVIEW_COPY.seeAll(page.summary.review_count)}
            variant="secondary"
            size="sm"
            fullWidth={false}
            onPress={() => setExpanded(true)}
            testID="reviews-see-all"
          />
        ) : null}
        {expanded && cursor ? (
          <Button
            label="Show more"
            variant="tertiary"
            size="sm"
            fullWidth={false}
            loading={loading}
            onPress={() => void loadMore()}
          />
        ) : null}
      </Stack>
    </View>
  );
}

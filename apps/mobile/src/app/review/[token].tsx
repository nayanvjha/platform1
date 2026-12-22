import { useLocalSearchParams } from 'expo-router';
import { Screen } from '@/components/Screen';
import { ErrorState, Skeleton, useOffline } from '@/components/States';
import { JobReviewCard } from '@/components/reviews/JobReviewCard';
import { useLoad } from '@/lib/design';
import { useFeatures } from '@/lib/features';
import { REVIEW_COPY, reviewRefusal, reviewsApi, reviewsOn } from '@/lib/reviews';

/**
 * HZ-05: `tatva://review/<token>`, the one-time link a professional shares. Signed in as that job's
 * homeowner it opens the write screen with the job title; anyone else reads "This link is for the
 * homeowner of this job". Behind `mvx_reviews`.
 */
export default function ReviewLinkRoute() {
  const { token = '' } = useLocalSearchParams<{ token: string }>();
  const on = reviewsOn(useFeatures());
  const offline = useOffline();
  const view = useLoad(
    async () => (on ? await reviewsApi.open(token) : null),
    `review-link:${on}:${token}`,
  );
  let body;
  if (!on) {
    body = (
      <ErrorState
        variant="not-available"
        title="Not available yet"
        message="Reviews are not open yet."
      />
    );
  } else if (!view.data && view.error) {
    body = (
      <ErrorState
        variant="not-available"
        title={reviewRefusal(view.error) ?? REVIEW_COPY.loadFailed}
        message="Open the job from Projects to see it."
      />
    );
  } else if (!view.data) {
    body = <Skeleton preset="card" />;
  } else {
    body = (
      <JobReviewCard
        projectId={view.data.project_id}
        jobTitle={view.data.project_title}
        proName={view.data.professional_name}
        offline={offline}
        requestToken={view.data.already_reviewed ? undefined : token}
      />
    );
  }
  return (
    <Screen title={view.data?.project_title ?? REVIEW_COPY.writeTitle} appBar={{ variant: 'back' }}>
      {body}
    </Screen>
  );
}

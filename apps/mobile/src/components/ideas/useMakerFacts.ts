import { ProfessionalReviewPage, type ProfessionalProfile } from '@tatva/contracts';
import { usePublicRead } from '@/lib/discovery';
import { useFeatures } from '@/lib/features';
import { REVIEW_COPY, reviewsApi, reviewsOn } from '@/lib/reviews';
import { repliesIn } from '../discovery/copy';
import { DETAIL } from './detail-copy';

/**
 * PT-03 FR-4: what the card says of a maker beside the name and trade: areas, the rating with its
 * count or "New on Tatva" (from the reviews' own read, HZ-05; nothing while off), and reply time.
 */
export function useMakerFacts(slug: string | null, prof: ProfessionalProfile | null): string[] {
  const features = useFeatures();
  const reviews = usePublicRead(
    slug && reviewsOn(features) ? `reviews:${slug}` : null,
    () => reviewsApi.page(slug!),
    ProfessionalReviewPage,
  );
  const summary = reviews.data?.summary;
  return [
    DETAIL.areas((prof?.localities ?? []).map((l) => l.name)),
    summary
      ? summary.rating_avg !== null
        ? REVIEW_COPY.ratingLine(summary.rating_avg, summary.review_count)
        : REVIEW_COPY.newOnTatva
      : null,
    prof ? repliesIn(prof.first_reply_median_s) : null,
  ].filter((v): v is string => !!v);
}

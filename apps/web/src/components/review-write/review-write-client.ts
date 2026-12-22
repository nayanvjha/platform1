import { JobReview, ReviewRequestView, type WriteReview } from '@tatva/contracts';
import { memberFetch } from '@/lib/member-api';

/** HZ-05 (web): the two calls the review link page makes, on the member's own session. */
export const reviewWriteApi = {
  open: (token: string) =>
    memberFetch(`/review-requests/${encodeURIComponent(token)}`, ReviewRequestView),
  write: (projectId: string, body: WriteReview) =>
    memberFetch(`/projects/${encodeURIComponent(projectId)}/review`, JobReview, {
      method: 'POST',
      body,
    }),
};

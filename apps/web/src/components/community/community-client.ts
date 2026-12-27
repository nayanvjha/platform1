import {
  FollowingPage,
  FollowState,
  HomeStoryState,
  Me,
  MyPhotoQuestion,
  MyPhotoQuestionPage,
  ProfessionalList,
  ProPhotoQuestion,
  ProPhotoQuestionPage,
  PublicationList,
  PublicPhotoAnswers,
  type FollowKind,
  type PhotoQuestionStatus,
  type QuestionDeclineReason,
} from '@tatva/contracts';
import { readFeatures } from '@/components/ai-helpers/ai-client';
import { featureState } from '@/components/ai-helpers/ai-model';
import { signInHref } from '@/components/sharing/return-path';
import { csrfToken, memberFetch } from '@/lib/member-api';

/** PT-09 in the browser: follows and private questions with the member's own session. */
const enc = encodeURIComponent;
const query = (q: Record<string, string | null | undefined>) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(q)) if (v) p.set(k, v);
  const s = p.toString();
  return s ? `?${s}` : '';
};

export const communityApi = {
  homeState: (projectId: string) =>
    memberFetch(`/community/homes/${enc(projectId)}`, HomeStoryState),
  following: (cursor?: string) =>
    memberFetch(`/community/following${query({ cursor })}`, FollowingPage),
  suggested: () => memberFetch('/professionals?limit=4', ProfessionalList),
  follow: (id: string, kind: FollowKind = 'professional') =>
    memberFetch(`/follows/${kind}/${enc(id)}`, FollowState, { method: 'PUT' }),
  unfollow: (id: string, kind: FollowKind = 'professional') =>
    memberFetch(`/follows/${kind}/${enc(id)}`, null, { method: 'DELETE' }),
  /** The member's own published pages, so Follow is never offered on them. */
  ownPublications: () => memberFetch('/publications', PublicationList),
  ask: (imageId: string, question: string, key: string) =>
    memberFetch(`/photos/${enc(imageId)}/questions`, MyPhotoQuestion, {
      method: 'POST',
      body: { question },
      headers: { 'Idempotency-Key': key },
    }),
  published: (imageId: string) =>
    memberFetch(`/portfolio-images/${enc(imageId)}/questions`, PublicPhotoAnswers),
  mine: (cursor?: string) => memberFetch(`/me/questions${query({ cursor })}`, MyPhotoQuestionPage),
  forPro: (status: PhotoQuestionStatus | null, cursor?: string) =>
    memberFetch(`/professionals/me/questions${query({ status, cursor })}`, ProPhotoQuestionPage),
  answer: (id: string, answer: string, publish: boolean) =>
    memberFetch(`/questions/${enc(id)}/answer`, ProPhotoQuestion, {
      method: 'POST',
      body: { answer, publish },
    }),
  decline: (id: string, reason: QuestionDeclineReason) =>
    memberFetch(`/questions/${enc(id)}/decline`, ProPhotoQuestion, {
      method: 'POST',
      body: { reason },
    }),
};

/** Signed in as far as this browser knows; the API still decides on every call. */
export const hasSession = () => csrfToken() !== null;

/** To sign in, and back to this very page. */
export const goSignIn = () =>
  window.location.assign(signInHref(window.location.pathname + window.location.search));

/**
 * "New" in Following: the newest home seen on the last visit, kept in this browser per account and
 * never sent anywhere. Storage can be refused (a private window): then nothing is new.
 */
const seenKey = (userId: string) => `tatva.community.following.${userId}`;
export const memberId = async (): Promise<string | null> => {
  const me = await memberFetch('/me', Me);
  return me.ok ? me.data.id : null;
};
export function readSeen(userId: string): string | null {
  try {
    return window.localStorage.getItem(seenKey(userId));
  } catch {
    return null;
  }
}
export function writeSeen(userId: string, before: string | null, newest: string | null): void {
  const at = newest ?? before ?? new Date().toISOString();
  try {
    window.localStorage.setItem(seenKey(userId), before && before > at ? before : at);
  } catch {
    // Nothing to keep it in: the next visit marks nothing as new.
  }
}

/** PT-10: whether the privacy reason is offered. False when the answer is missing, never a guess. */
export async function moderationV2On(): Promise<boolean> {
  const r = await readFeatures();
  return r.ok && featureState(r.data, 'mvx_moderation_v2') === 'on';
}

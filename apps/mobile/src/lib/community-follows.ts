import {
  communitySegment,
  FollowingPage,
  FollowState,
  HomesPage,
  HomeStoryState,
  MyPhotoQuestion,
  MyPhotoQuestionPage,
  ProPhotoQuestion,
  ProPhotoQuestionPage,
  PublicPhotoAnswers,
  type FollowKind,
  type PhotoQuestionStatus,
  type QuestionDeclineReason,
  type RoomType,
} from '@tatva/contracts';
import * as SecureStore from 'expo-secure-store';
import { useSyncExternalStore } from 'react';
import { z } from 'zod';
import { api, ApiError, NetworkError } from './api';
import { featureOn, featureState, type Features } from './features';

/**
 * PT-09 on the phone: homes, private follows and private questions on a photo. Each part shows only
 * while its own switch is on. The words people write to each other are never kept on the phone.
 */
export const followsOn = (f: Features) => featureOn(f, 'mvx_community_follows');
export const questionsOn = (f: Features) => featureOn(f, 'mvx_photo_questions');
/** The legal gate (CQ-05, CQ-07): plainly on, or everything about publishing stays unsaid. */
export const answersPublic = (f: Features) =>
  questionsOn(f) && featureState(f, 'mvx_photo_answers_public') === 'on';

// -----------------------------------------------------------------------------------------------
// The tab's segments

export type HomesSegment = 'homes' | 'following' | 'questions';
export type TabSegment = HomesSegment | 'professionals' | 'projects';

/**
 * What `?segment=` opens. Off: today's two segments. On: Homes takes the place of Projects, and
 * `professionals` still opens the Discover list, because the app's own links lead there.
 */
export function tabSegment(raw: unknown, f: Features): TabSegment {
  if (!followsOn(f)) return communitySegment(raw);
  if (raw === 'professionals' || raw === 'following') return raw;
  if (raw === 'questions' && questionsOn(f)) return raw;
  return 'homes';
}

// -----------------------------------------------------------------------------------------------
// The routes

export interface HomeFilters {
  city: string | null;
  room: RoomType | null;
  style: string | null;
}
export const NO_HOME_FILTERS: HomeFilters = { city: null, room: null, style: null };

const query = (q: Record<string, string | null | undefined>) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(q)) if (v) p.set(k, v);
  const s = p.toString();
  return s ? `?${s}` : '';
};
const enc = encodeURIComponent;

export const communityFollowsApi = {
  homes: (f: HomeFilters, cursor?: string) =>
    api.request(`/community/homes${query({ ...f, cursor })}`, { schema: HomesPage }),
  homeState: (projectId: string) =>
    api.request(`/community/homes/${enc(projectId)}`, { schema: HomeStoryState }),
  following: (cursor?: string) =>
    api.request(`/community/following${query({ cursor })}`, { schema: FollowingPage }),
  follow: (kind: FollowKind, id: string) =>
    api.request(`/follows/${kind}/${enc(id)}`, { method: 'PUT', schema: FollowState }),
  unfollow: (kind: FollowKind, id: string) =>
    api.request(`/follows/${kind}/${enc(id)}`, { method: 'DELETE', schema: z.undefined() }),
  ask: (imageId: string, question: string, idempotencyKey: string) =>
    api.request(`/photos/${enc(imageId)}/questions`, {
      method: 'POST',
      body: { question },
      schema: MyPhotoQuestion,
      idempotencyKey,
    }),
  mine: (cursor?: string) =>
    api.request(`/me/questions${query({ cursor })}`, { schema: MyPhotoQuestionPage }),
  forPro: (status: PhotoQuestionStatus | null, cursor?: string) =>
    api.request(`/professionals/me/questions${query({ status, cursor })}`, {
      schema: ProPhotoQuestionPage,
    }),
  answer: (id: string, answer: string, publish: boolean) =>
    api.request(`/questions/${enc(id)}/answer`, {
      method: 'POST',
      body: { answer, publish },
      schema: ProPhotoQuestion,
    }),
  decline: (id: string, reason: QuestionDeclineReason) =>
    api.request(`/questions/${enc(id)}/decline`, {
      method: 'POST',
      body: { reason },
      schema: ProPhotoQuestion,
    }),
  published: (imageId: string) =>
    api.request(`/portfolio-images/${enc(imageId)}/questions`, { schema: PublicPhotoAnswers }),
};

// -----------------------------------------------------------------------------------------------
// Follows changed somewhere: Following reads again

let revision = 0;
const listeners = new Set<() => void>();
export const followsChanged = () => {
  revision += 1;
  for (const l of listeners) l();
};
export const useFollowsRevision = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => revision,
    () => revision,
  );

// -----------------------------------------------------------------------------------------------
// "New" in Following: the newest home this member had seen, on this phone and per account

const seenKey = (userId: string) => `tatva.community.following.${userId}`;

export const readSeen = (userId: string): Promise<string | null> =>
  SecureStore.getItemAsync(seenKey(userId)).catch(() => null);

/** Keeps the newer of the two; an empty visit counts from now, so the next home is new. */
export function writeSeen(
  userId: string,
  before: string | null,
  newest: string | null,
): Promise<void> {
  const at = newest ?? before ?? new Date().toISOString();
  return SecureStore.setItemAsync(seenKey(userId), before && before > at ? before : at).catch(
    () => undefined,
  );
}

/** Nothing is new on the first visit: there is no last visit to compare with. */
export const isNew = (publishedAt: string, seen: string | null) =>
  seen !== null && publishedAt > seen;

// -----------------------------------------------------------------------------------------------
// Refusals, as the screens word them

export type CommunityProblem =
  | { kind: 'offline' }
  | { kind: 'blocked_text' }
  | { kind: 'too_short'; min: number }
  | { kind: 'too_long'; max: number }
  | { kind: 'question_limit'; limit: number; retryAfterS: number }
  | { kind: 'follow_limit'; limit: number }
  | { kind: 'closed' }
  | { kind: 'gone' }
  | { kind: 'settled' }
  | { kind: 'suspended' }
  | { kind: 'busy' }
  | { kind: 'failed' };

const num = (v: unknown, or: number) => (typeof v === 'number' ? v : or);

export function communityProblem(err: unknown): CommunityProblem {
  if (err instanceof NetworkError) return { kind: 'offline' };
  if (!(err instanceof ApiError)) return { kind: 'failed' };
  const d = err.details;
  switch (err.code) {
    case 'BLOCKED_TEXT':
      return { kind: 'blocked_text' };
    case 'VALIDATION_FAILED':
      if (typeof d.min === 'number') return { kind: 'too_short', min: d.min };
      if (typeof d.max === 'number') return { kind: 'too_long', max: d.max };
      return { kind: 'failed' };
    case 'QUESTION_LIMIT_REACHED':
      return {
        kind: 'question_limit',
        limit: num(d.limit, 3),
        retryAfterS: num(d.retry_after_s, 86_400),
      };
    case 'FOLLOW_LIMIT_REACHED':
      return { kind: 'follow_limit', limit: num(d.limit, 200) };
    case 'QUESTIONS_CLOSED':
      return { kind: 'closed' };
    case 'NOT_FOUND':
    case 'SELF_TARGET':
      return { kind: 'gone' };
    case 'INVALID_STATE':
      return { kind: 'settled' };
    case 'ACCOUNT_SUSPENDED':
      return { kind: 'suspended' };
    case 'RATE_LIMITED':
      return { kind: 'busy' };
    default:
      return { kind: 'failed' };
  }
}

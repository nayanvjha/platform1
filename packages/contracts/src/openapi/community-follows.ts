import type { OpenAPIRegistry, ResponseConfig } from '@asteasolutions/zod-to-openapi';
import {
  FollowingPage,
  FollowingQuery,
  FollowKind,
  FollowState,
  HomesPage,
  HomesQuery,
  HomeStoryState,
} from '../community-follows';
import {
  MyPhotoQuestion,
  MyPhotoQuestionPage,
  PhotoQuestionAnswer,
  PhotoQuestionCreate,
  PhotoQuestionDecline,
  PhotoQuestionsQuery,
  ProPhotoQuestion,
  ProPhotoQuestionPage,
  PublicPhotoAnswers,
} from '../photo-questions';
import { z } from '../zod';

interface Helpers {
  error: (description: string) => ResponseConfig;
  requestIdHeader: Record<string, { schema: { type: 'string' }; description: string }>;
}

/**
 * PT-09: homes and follows (404 while `mvx_community_follows` is off), private questions on a photo
 * (404 while `mvx_photo_questions` is off) and their published answers (404 while
 * `mvx_photo_answers_public` is off). Hidden, blocked, unknown and not the caller's are one 404.
 */
export function registerCommunityFollows(
  registry: OpenAPIRegistry,
  { error, requestIdHeader }: Helpers,
) {
  const tags = ['Community'];
  const session = [{ session: [] }];
  const json = (schema: z.ZodType) => ({ content: { 'application/json': { schema } } });
  const ok = (description: string, schema: z.ZodType) => ({
    description,
    headers: requestIdHeader,
    ...json(schema),
  });
  const params = z.object({ id: z.uuid() });
  const follow = z.object({ kind: FollowKind, id: z.uuid() });
  const mine = registry.register('MyPhotoQuestion', MyPhotoQuestion);
  const pros = registry.register('ProPhotoQuestion', ProPhotoQuestion);
  const common = {
    404: error('Switched off, or not there for this caller'),
    429: error('RATE_LIMITED'),
  };
  const signedIn = { 401: error('Signed out'), ...common };

  registry.registerPath({
    method: 'get',
    path: '/community/homes',
    operationId: 'listCommunityHomes',
    summary: 'PT-09: published homes of verified professionals, newest first',
    tags,
    request: { query: HomesQuery },
    responses: {
      200: ok('Homes', registry.register('HomesPage', HomesPage)),
      400: error('INVALID_CURSOR or VALIDATION_FAILED'),
      ...common,
    },
  });
  registry.registerPath({
    method: 'get',
    path: '/community/homes/{id}',
    operationId: 'getCommunityHomeState',
    summary: 'PT-09: whether the caller follows the professional and may ask about the photos',
    tags,
    request: { params },
    responses: {
      200: ok('State', registry.register('HomeStoryState', HomeStoryState)),
      ...common,
    },
  });
  registry.registerPath({
    method: 'get',
    path: '/community/following',
    operationId: 'listCommunityFollowing',
    summary: 'PT-09: homes from the professionals the caller follows, newest first',
    tags,
    security: session,
    request: { query: FollowingQuery },
    responses: {
      200: ok('Following', registry.register('FollowingPage', FollowingPage)),
      400: error('INVALID_CURSOR'),
      ...signedIn,
    },
  });
  registry.registerPath({
    method: 'put',
    path: '/follows/{kind}/{id}',
    operationId: 'follow',
    summary: 'PT-09: follow a verified professional or a published board; private to the caller',
    tags,
    security: session,
    request: { params: follow },
    responses: {
      200: ok('Following', registry.register('FollowState', FollowState)),
      409: error('FOLLOW_LIMIT_REACHED'),
      422: error('SELF_TARGET'),
      ...signedIn,
    },
  });
  registry.registerPath({
    method: 'delete',
    path: '/follows/{kind}/{id}',
    operationId: 'unfollow',
    summary: 'PT-09: unfollow; the same answer whether or not it was followed',
    tags,
    security: session,
    request: { params: follow },
    responses: { 204: { description: 'Not following' }, ...signedIn },
  });
  registry.registerPath({
    method: 'post',
    path: '/photos/{id}/questions',
    operationId: 'askPhotoQuestion',
    summary: 'PT-09: ask the professional a private question about one published photo',
    tags,
    security: session,
    request: {
      params,
      headers: z.object({ 'idempotency-key': z.uuid() }),
      body: json(PhotoQuestionCreate),
    },
    responses: {
      201: ok('Asked', mine),
      400: error('VALIDATION_FAILED (details.min or details.max)'),
      422: error('BLOCKED_TEXT, SELF_TARGET, or QUESTIONS_CLOSED (offer a consultation instead)'),
      ...signedIn,
      429: error('QUESTION_LIMIT_REACHED or RATE_LIMITED'),
    },
  });
  registry.registerPath({
    method: 'get',
    path: '/me/questions',
    operationId: 'listMyPhotoQuestions',
    summary: "PT-09: the caller's own questions, newest first",
    tags,
    security: session,
    request: { query: PhotoQuestionsQuery },
    responses: {
      200: ok('Questions', registry.register('MyPhotoQuestionPage', MyPhotoQuestionPage)),
      400: error('INVALID_CURSOR'),
      ...signedIn,
    },
  });
  registry.registerPath({
    method: 'get',
    path: '/professionals/me/questions',
    operationId: 'listProfessionalPhotoQuestions',
    summary: "PT-09: questions on the professional's photos, newest first",
    tags,
    security: session,
    request: { query: PhotoQuestionsQuery },
    responses: {
      200: ok('Questions', registry.register('ProPhotoQuestionPage', ProPhotoQuestionPage)),
      400: error('INVALID_CURSOR'),
      403: error('FORBIDDEN'),
      ...signedIn,
    },
  });
  registry.registerPath({
    method: 'post',
    path: '/questions/{id}/answer',
    operationId: 'answerPhotoQuestion',
    summary: 'PT-09: answer within 72 hours, privately or with a wish to publish',
    tags,
    security: session,
    request: { params, body: json(PhotoQuestionAnswer) },
    responses: {
      200: ok('Answered', pros),
      400: error('VALIDATION_FAILED'),
      403: error('FORBIDDEN'),
      409: error('INVALID_STATE (already settled or expired)'),
      422: error('BLOCKED_TEXT'),
      ...signedIn,
    },
  });
  registry.registerPath({
    method: 'post',
    path: '/questions/{id}/decline',
    operationId: 'declinePhotoQuestion',
    summary: 'PT-09: decline with a neutral reason',
    tags,
    security: session,
    request: { params, body: json(PhotoQuestionDecline) },
    responses: {
      200: ok('Declined', pros),
      400: error('VALIDATION_FAILED'),
      403: error('FORBIDDEN'),
      409: error('INVALID_STATE (already settled or expired)'),
      ...signedIn,
    },
  });
  registry.registerPath({
    method: 'get',
    path: '/portfolio-images/{id}/questions',
    operationId: 'listPublicPhotoAnswers',
    summary: 'PT-09: published questions and answers of one photo; the asker is never named',
    tags,
    request: { params },
    responses: {
      200: ok('Answers', registry.register('PublicPhotoAnswers', PublicPhotoAnswers)),
      ...common,
    },
  });
}

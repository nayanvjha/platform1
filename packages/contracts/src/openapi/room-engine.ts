import type { OpenAPIRegistry, ResponseConfig } from '@asteasolutions/zod-to-openapi';
import {
  HomeRoomList,
  HomeRoomPut,
  HomeRoomQuery,
  HomeRoomRead,
  HomeRoomSaved,
  RoomDesigns,
  RoomDesignsAsk,
  RoomDrawingAsk,
  RoomDrawingDone,
  RoomIdeas,
  RoomIdeasAsk,
  RoomPictureAsk,
  RoomPictureState,
  RoomStep,
  RoomStepDone,
} from '../intelligence';
import { ConsultationCreated } from '../consultation';
import {
  QuoteCheckBody,
  QuoteCheckResult,
  RoomSend,
  RoomShareList,
  RoomSharePreview,
  RoomSharePreviewQuery,
  SharedRooms,
} from '../room-send';
import { z } from '../zod';

interface Helpers {
  error: (description: string) => ResponseConfig;
  requestIdHeader: Record<string, { schema: { type: 'string' }; description: string }>;
}

/** A person's own room, a step at a time, and its 3D shapes. */
export function registerRoomEngine(registry: OpenAPIRegistry, { error, requestIdHeader }: Helpers) {
  const route = (
    path: string,
    operationId: string,
    summary: string,
    ask: z.ZodType,
    done: z.ZodType,
  ) =>
    registry.registerPath({
      method: 'post',
      path,
      operationId,
      summary,
      tags: ['Rooms'],
      request: { body: { required: true, content: { 'application/json': { schema: ask } } } },
      responses: {
        200: {
          description: 'Worked out from what was sent; nothing is kept',
          headers: requestIdHeader,
          content: { 'application/json': { schema: done } },
        },
        400: error('VALIDATION_FAILED'),
        404: error('NOT_FOUND (lab_room_page is off)'),
        413: error('PAYLOAD_TOO_LARGE'),
        429: error('RATE_LIMITED'),
        503: error('SERVICE_UNAVAILABLE (the engine service is not set up, busy or away)'),
      },
    });
  route('/room/step', 'takeRoomStep', 'Take one step on a room', RoomStep, RoomStepDone);
  route('/room/drawing', 'drawRoom', 'The shapes of a room in 3D', RoomDrawingAsk, RoomDrawingDone);

  route(
    '/room/designs',
    'designRoom',
    'Three designs for the look of a room, with their reasons',
    RoomDesignsAsk,
    RoomDesigns,
  );

  registry.registerPath({
    method: 'post',
    path: '/room/ideas',
    operationId: 'writeRoomIdeas',
    summary: 'Three ideas for the look of my planned room, written by Tatva AI',
    tags: ['Rooms'],
    security: [{ session: [] }],
    request: {
      body: { required: true, content: { 'application/json': { schema: RoomIdeasAsk } } },
    },
    responses: {
      200: {
        description: 'The ideas, or why there are none',
        headers: requestIdHeader,
        content: { 'application/json': { schema: RoomIdeas } },
      },
      400: error('VALIDATION_FAILED'),
      401: error('UNAUTHENTICATED'),
      404: error('NOT_FOUND (lab_room_ideas is off)'),
      429: error('RATE_LIMITED'),
      503: error('SERVICE_UNAVAILABLE (the engine service is not set up, busy or away)'),
    },
  });

  registry.registerPath({
    method: 'post',
    path: '/room/picture',
    operationId: 'pictureRoom',
    summary: 'A realistic picture of my planned room, for the look only',
    tags: ['Rooms'],
    security: [{ session: [] }],
    request: {
      body: { required: true, content: { 'application/json': { schema: RoomPictureAsk } } },
    },
    responses: {
      200: {
        description: 'How far the picture of this room is. Only `make: true` starts one',
        headers: requestIdHeader,
        content: { 'application/json': { schema: RoomPictureState } },
      },
      400: error('VALIDATION_FAILED'),
      401: error('UNAUTHENTICATED'),
      403: error('AI_CONSENT_REQUIRED'),
      404: error('NOT_FOUND (lab_room_picture is off)'),
      409: error('AI_RUN_IN_PROGRESS'),
      413: error('PAYLOAD_TOO_LARGE'),
      429: error('RATE_LIMITED, AI_LIMIT_REACHED'),
      503: error('AI_DISABLED'),
    },
  });

  const kept = (
    method: 'get' | 'put',
    path: '/home-rooms' | '/home-rooms/{id}',
    operationId: string,
    summary: string,
    done: z.ZodType,
  ) =>
    registry.registerPath({
      method,
      path,
      operationId,
      summary,
      tags: ['Rooms'],
      security: [{ session: [] }],
      request: {
        ...(path === '/home-rooms'
          ? { query: HomeRoomQuery }
          : { params: z.object({ id: z.uuid() }) }),
        ...(method === 'put'
          ? {
              body: { required: true, content: { 'application/json': { schema: HomeRoomPut } } },
            }
          : {}),
      },
      responses: {
        200: {
          description: 'As stored',
          headers: requestIdHeader,
          content: { 'application/json': { schema: done } },
        },
        401: error('UNAUTHENTICATED'),
        404: error("NOT_FOUND (lab_room_save is off, or not the caller's own room)"),
        429: error('RATE_LIMITED'),
        ...(method === 'put'
          ? {
              400: error('VALIDATION_FAILED (a design was changed, left out or wrongly priced)'),
              409: error(
                'DESIGN_VERSION_CONFLICT (saved from elsewhere first), PROJECT_ARCHIVED, PLAN_LOCKED, DESIGN_LIMIT_REACHED',
              ),
              413: error('PAYLOAD_TOO_LARGE'),
              503: error('SERVICE_UNAVAILABLE (the engine service could not check the designs)'),
            }
          : {}),
      },
    });
  kept('get', '/home-rooms', 'listRooms', 'The rooms kept in one of my projects', HomeRoomList);
  kept('get', '/home-rooms/{id}', 'openRoom', 'Open a room I kept', HomeRoomRead);
  kept('put', '/home-rooms/{id}', 'keepRoom', 'Keep a room in my project', HomeRoomSaved);

  /** `off` is the switch that makes it a 404. */
  const shared = (
    r: { method: 'get' | 'post'; path: string; operationId: string; summary: string; off: string },
    send: { query?: z.ZodObject; body?: z.ZodType; done: z.ZodType | null; created?: boolean },
    more: Record<number, ReturnType<typeof error>> = {},
  ) =>
    registry.registerPath({
      method: r.method,
      path: r.path,
      operationId: r.operationId,
      summary: r.summary,
      tags: ['Rooms'],
      security: [{ session: [] }],
      request: {
        params: z.object({ id: z.uuid() }),
        ...(send.query ? { query: send.query } : {}),
        ...(send.body
          ? { body: { required: true, content: { 'application/json': { schema: send.body } } } }
          : {}),
      },
      responses: {
        ...(send.done
          ? {
              [send.created ? 201 : 200]: {
                description: send.created ? 'Sent' : 'As read now',
                headers: requestIdHeader,
                content: { 'application/json': { schema: send.done } },
              },
            }
          : { 204: { description: 'Done', headers: requestIdHeader } }),
        401: error('UNAUTHENTICATED'),
        404: error(`NOT_FOUND (${r.off} is off, or not the caller's own)`),
        429: error('RATE_LIMITED'),
        ...more,
      },
    });
  const away = { 503: error('SERVICE_UNAVAILABLE (the engine service did not answer)') };
  shared(
    {
      method: 'get',
      path: '/home-rooms/{id}/share-preview',
      operationId: 'previewRoomShare',
      summary: 'Everything a professional would see of my room. Shares nothing',
      off: 'lab_send_room',
    },
    { query: RoomSharePreviewQuery, done: RoomSharePreview },
    away,
  );
  shared(
    {
      method: 'post',
      path: '/home-rooms/{id}/send',
      operationId: 'sendRoom',
      summary: 'Send a consultation request with my room',
      off: 'lab_send_room or mvx_consultation',
    },
    { body: RoomSend, done: ConsultationCreated, created: true },
    {
      400: error('VALIDATION_FAILED'),
      409: error('INVALID_STATE (room_changed: not what the person read)'),
      ...away,
    },
  );
  shared(
    {
      method: 'get',
      path: '/home-rooms/{id}/shares',
      operationId: 'listRoomShares',
      summary: 'Who has my room, and who had it',
      off: 'lab_send_room',
    },
    { done: RoomShareList },
  );
  shared(
    {
      method: 'post',
      path: '/room-shares/{id}/withdraw',
      operationId: 'withdrawRoomShare',
      summary: 'Take a room back. Its content is removed at once',
      off: 'lab_send_room',
    },
    { done: null },
  );
  shared(
    {
      method: 'get',
      path: '/conversations/{id}/rooms',
      operationId: 'roomsInConversation',
      summary: 'The rooms shared in a conversation, for either side',
      off: 'lab_send_room',
    },
    { done: SharedRooms },
  );
  shared(
    {
      method: 'post',
      path: '/home-rooms/{id}/quotation-check',
      operationId: 'checkQuotation',
      summary: 'Read a quotation beside my room. The quotation is not kept',
      off: 'lab_quote_check',
    },
    { body: QuoteCheckBody, done: QuoteCheckResult },
    { 400: error('VALIDATION_FAILED'), ...away },
  );
}

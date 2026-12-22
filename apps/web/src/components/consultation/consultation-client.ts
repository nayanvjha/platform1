import {
  type ConsultationCreate,
  ConsultationCreated,
  ConsultationRequest,
  type ConsultationRespond,
  ConversationDetail,
  EnquiryLook,
  MessageList,
  type SendMessage,
  Message,
} from '@tatva/contracts';
import { memberFetch } from '@/lib/member-api';

/**
 * HZ-09 on the web: the structured consultation request (`POST /conversations/consultation`,
 * behind `mvx_consultation`, 404 while off) and the thread reads and writes the web needs to see
 * the reply. One idempotency key per set of answers, so a double click never sends twice.
 */
const enc = encodeURIComponent;
export const consultationApi = {
  create: (body: ConsultationCreate, key: string) =>
    memberFetch('/conversations/consultation', ConsultationCreated, {
      method: 'POST',
      body,
      headers: { 'Idempotency-Key': key },
    }),
};
export const threadApi = {
  messages: (conversationId: string, cursor?: string) =>
    memberFetch(
      `/conversations/${enc(conversationId)}/messages${cursor ? `?cursor=${enc(cursor)}` : ''}`,
      MessageList,
    ),
  detail: (conversationId: string) =>
    memberFetch(`/conversations/${enc(conversationId)}`, ConversationDetail),
  /** The request on the conversation; 404 when there is none. */
  request: (conversationId: string) =>
    memberFetch(`/conversations/${enc(conversationId)}/consultation`, ConsultationRequest),
  /** INT-03: the look sent with it; 404 when there is none. */
  look: (conversationId: string) =>
    memberFetch(`/conversations/${enc(conversationId)}/look`, EnquiryLook),
  /** FR-7: the professional accepts a time or suggests another. */
  respond: (conversationId: string, body: ConsultationRespond) =>
    memberFetch(`/conversations/${enc(conversationId)}/consultation/respond`, ConsultationRequest, {
      method: 'POST',
      body,
    }),
  markRead: (conversationId: string, messageId: string) =>
    memberFetch(`/conversations/${enc(conversationId)}/read`, null, {
      method: 'POST',
      body: { last_read_message_id: messageId },
    }),
  send: (conversationId: string, body: SendMessage) =>
    memberFetch(`/conversations/${enc(conversationId)}/messages`, Message, {
      method: 'POST',
      body,
    }),
};

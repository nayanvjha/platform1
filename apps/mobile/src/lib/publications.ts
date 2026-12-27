import {
  Publication,
  PublicationList,
  PublicPublication,
  PublishedConceptList,
  type BoardItem,
  type EditPublishedBoard,
  type IneligibleReason,
  type PublishRequest,
  type RoomType,
} from '@tatva/contracts';
import { api, ApiError, NetworkError } from './api';

/**
 * PT-08 publishing with rights (`mvx_publish_v2` and `mvx_member_publish`, both off; LEGAL GATE
 * CQ-05 and CQ-07 keep them off in production). Own paths and shapes: older builds never read them.
 */
const enc = encodeURIComponent;

export const publicationsApi = {
  list: () => api.request('/publications', { schema: PublicationList }),
  /** FR-1: the member's published Tatva AI concepts (`list` answers boards only). */
  myConcepts: () => api.request('/publications?kind=ai_concept', { schema: PublicationList }),
  /** FR-5: members' concepts for the "Made with Tatva AI" collection. */
  concepts: (room: RoomType | null, cursor?: string | null) => {
    const q = [room ? `room=${enc(room)}` : '', cursor ? `cursor=${enc(cursor)}` : ''].filter(
      Boolean,
    );
    return api.request(`/publications/concepts${q.length ? `?${q.join('&')}` : ''}`, {
      schema: PublishedConceptList,
    });
  },
  /** What anyone with the link reads. */
  page: (id: string) =>
    api.request(`/publications/${enc(id)}/public`, { schema: PublicPublication }),
  publish: (body: PublishRequest, idempotencyKey: string) =>
    api.request('/publications', {
      method: 'POST',
      body,
      schema: Publication,
      idempotencyKey,
    }),
  /** FR-8: what a published board shows from now on. The link stays the same. */
  edit: (id: string, body: EditPublishedBoard, idempotencyKey: string) =>
    api.request(`/publications/${enc(id)}/items`, {
      method: 'PUT',
      body,
      schema: Publication,
      idempotencyKey,
    }),
  withdraw: (id: string) =>
    api.request(`/publications/${enc(id)}/withdraw`, {
      method: 'POST',
      body: {},
      schema: Publication,
    }),
};

/** Version 1 publishes the member's own notes, colours and labels (the server checks it too). */
const PUBLISHABLE_KINDS = new Set(['note', 'colour_swatch', 'material_swatch', 'label']);

export function isPublishable(item: BoardItem): boolean {
  return item.state === 'ok' && PUBLISHABLE_KINDS.has(item.kind);
}

/** The live (published or held) page of this board or picture, if it has one. */
export function livePublicationFor(
  list: readonly Publication[],
  itemId: string,
): Publication | null {
  return list.find((p) => p.item_id === itemId && p.status !== 'withdrawn') ?? null;
}

export type PublishProblem =
  | { kind: 'offline' }
  | { kind: 'failed' }
  | { kind: 'limit' }
  | { kind: 'too_few' }
  | { kind: 'already' }
  | { kind: 'checking' }
  /** Reports or staff hold the page this was published on. */
  | { kind: 'under_review' }
  /** The page was withdrawn meanwhile, so there is nothing to change. */
  | { kind: 'not_live' }
  | { kind: 'name' }
  | { kind: 'title' }
  | { kind: 'statement' }
  | { kind: 'gone' }
  | { kind: 'ineligible'; items: { item_id: string; reason: IneligibleReason }[] };

/** Reads a failed publish or withdraw into one problem the screen can say in plain words. */
export function publishProblemOf(err: unknown): PublishProblem {
  if (err instanceof NetworkError) return err.timedOut ? { kind: 'failed' } : { kind: 'offline' };
  if (!(err instanceof ApiError)) return { kind: 'failed' };
  if (err.status === 429) return { kind: 'limit' };
  if (err.status === 404) return { kind: 'gone' };
  if (err.code === 'AI_OUTPUT_UNDER_REVIEW') return { kind: 'checking' };
  if (err.code === 'CANNOT_PUBLISH') {
    const reason = err.details.reason;
    if (reason === 'too_few_items') return { kind: 'too_few' };
    if (reason === 'already_published') return { kind: 'already' };
    if (reason === 'under_review') return { kind: 'under_review' };
    if (reason === 'not_live') return { kind: 'not_live' };
    const items = Array.isArray(err.details.items)
      ? (err.details.items as { item_id: string; reason: IneligibleReason }[])
      : [];
    return { kind: 'ineligible', items };
  }
  if (err.code === 'VALIDATION_FAILED') {
    const fields = Array.isArray(err.details.fields)
      ? (err.details.fields as { path?: string }[])
      : [];
    if (fields.some((f) => f.path === 'display_name')) return { kind: 'name' };
    if (fields.some((f) => f.path === 'title')) return { kind: 'title' };
    if (fields.some((f) => f.path === 'statement_version')) return { kind: 'statement' };
  }
  return { kind: 'failed' };
}

/** A WhatsApp share address that opens the app where installed and the web otherwise. */
export function whatsAppUrl(message: string): string {
  return `https://wa.me/?text=${enc(message)}`;
}

import {
  Publication,
  PublicationList,
  type BoardItem,
  type IneligibleReason,
  type PublishBoard,
} from '@tatva/contracts';
import { api, ApiError, NetworkError } from './api';

/**
 * PT-08 publishing with rights (`mvx_publish_v2` and `mvx_member_publish`, both off; LEGAL GATE
 * CQ-05 and CQ-07 keep them off in production). Own paths and shapes: older builds never read them.
 */
const enc = encodeURIComponent;

export const publicationsApi = {
  list: () => api.request('/publications', { schema: PublicationList }),
  publish: (body: PublishBoard, idempotencyKey: string) =>
    api.request('/publications', {
      method: 'POST',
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

/** The live (published or held) page of this board, if it has one. */
export function livePublicationFor(
  list: readonly Publication[],
  boardId: string,
): Publication | null {
  return list.find((p) => p.item_id === boardId && p.status !== 'withdrawn') ?? null;
}

export type PublishProblem =
  | { kind: 'offline' }
  | { kind: 'failed' }
  | { kind: 'limit' }
  | { kind: 'too_few' }
  | { kind: 'already' }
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
  if (err.code === 'CANNOT_PUBLISH') {
    const reason = err.details.reason;
    if (reason === 'too_few_items') return { kind: 'too_few' };
    if (reason === 'already_published') return { kind: 'already' };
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

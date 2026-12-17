import {
  BoardCheckResult,
  CanvasDocument,
  CanvasDocumentFull,
  CanvasDocumentList,
  CanvasFocus,
  CanvasOpResult,
  CanvasPasteResult,
  CanvasThread,
  CanvasThreadList,
  CanvasVersion,
  CanvasVersionList,
  CanvasVersionRestored,
  type BoardCheckBody,
  type CanvasOp,
  type CanvasPasteBody,
} from '@tatva/contracts';
import { z } from 'zod';
import { api } from '../api';

/**
 * G-17: the canvas routes the phone uses (the same ones as the web: G-13 documents and ops, G-15
 * threads and versions). Screen id B-04, the canvas editor.
 */
const enc = encodeURIComponent;
const S = 'B-04' as const;

export const canvasDocsApi = {
  list: () => api.request('/canvas/documents', { schema: CanvasDocumentList, screenId: S }),
  /** A new canvas in a home project the member may edit. */
  create: (title: string, homeProjectId: string, key: string) =>
    api.request('/canvas/documents', {
      method: 'POST',
      idempotencyKey: key,
      body: { title, home_project_id: homeProjectId },
      schema: CanvasDocument,
      screenId: S,
    }),
  rename: (id: string, title: string) =>
    api.request(`/canvas/documents/${enc(id)}`, {
      method: 'PATCH',
      body: { title },
      schema: CanvasDocument,
      screenId: S,
    }),
  /** The owner only. */
  remove: (id: string) =>
    api.request(`/canvas/documents/${enc(id)}`, {
      method: 'DELETE',
      schema: NoContent,
      screenId: S,
    }),
  read: (id: string) =>
    api.request(`/canvas/documents/${enc(id)}`, { schema: CanvasDocumentFull, screenId: S }),
  ops: (id: string, baseVersion: number, ops: CanvasOp[]) =>
    api.request(`/canvas/documents/${enc(id)}/ops`, {
      method: 'POST',
      body: { base_version: baseVersion, ops },
      schema: CanvasOpResult,
      screenId: S,
    }),
  /** SMC-09: Check this board. Reads only; nothing on the canvas changes. */
  check: (id: string, body: BoardCheckBody = {}) =>
    api.request(`/canvas/documents/${enc(id)}/check`, {
      method: 'POST',
      body,
      schema: BoardCheckResult,
      screenId: S,
    }),
  /** SMC-04: items copied from another canvas; the server checks every picture again. */
  paste: (id: string, body: CanvasPasteBody) =>
    api.request(`/canvas/documents/${enc(id)}/paste`, {
      method: 'POST',
      body,
      schema: CanvasPasteResult,
      screenId: S,
    }),
  /** SMC-04: the part of a picture worth keeping, for a suggested crop. */
  focus: (id: string, fileId: string) =>
    api.request(`/canvas/documents/${enc(id)}/files/${enc(fileId)}/focus`, {
      schema: CanvasFocus,
      screenId: S,
    }),
  threads: (id: string) =>
    api.request(`/canvas/documents/${enc(id)}/threads`, { schema: CanvasThreadList, screenId: S }),
  createThread: (
    id: string,
    anchor: { kind: 'point'; x: number; y: number } | { kind: 'element'; element_id: string },
    body: string,
  ) =>
    api.request(`/canvas/documents/${enc(id)}/threads`, {
      method: 'POST',
      body: { anchor, body },
      schema: CanvasThread,
      screenId: S,
    }),
  reply: (threadId: string, body: string) =>
    api.request(`/canvas/threads/${enc(threadId)}/comments`, {
      method: 'POST',
      body: { body },
      schema: CanvasThread,
      screenId: S,
    }),
  resolve: (threadId: string, resolved: boolean) =>
    api.request(`/canvas/threads/${enc(threadId)}/resolve`, {
      method: 'POST',
      body: { resolved },
      schema: CanvasThread,
      screenId: S,
    }),
  versions: (id: string) =>
    api.request(`/canvas/documents/${enc(id)}/versions`, {
      schema: CanvasVersionList,
      screenId: S,
    }),
  /** The canvas as the server holds it now, kept under a number so it can be brought back. */
  saveVersion: (id: string) =>
    api.request(`/canvas/documents/${enc(id)}/versions`, {
      method: 'POST',
      body: {},
      schema: CanvasVersion,
      screenId: S,
    }),
  restore: (id: string, n: number) =>
    api.request(`/canvas/documents/${enc(id)}/versions/${n}/restore`, {
      method: 'POST',
      body: {},
      schema: CanvasVersionRestored,
      screenId: S,
    }),
};

/** The canvas a migrated A4 board became (J-56), or null while it has not moved yet. */
export async function canvasForBoard(boardId: string): Promise<string | null> {
  const list = await canvasDocsApi.list();
  return list.data.find((d) => d.source_board_id === boardId)?.id ?? null;
}

export const NoContent = z.undefined();

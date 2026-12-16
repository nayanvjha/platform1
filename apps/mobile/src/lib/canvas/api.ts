import {
  BoardBriefList,
  BoardPlanStartResult,
  CanvasDocument,
  CanvasDocumentFull,
  CanvasDocumentList,
  CanvasOpResult,
  CanvasSlotFillResult,
  CanvasTemplateFull,
  CanvasTemplateList,
  CanvasThread,
  CanvasThreadList,
  CanvasVersionList,
  CanvasVersionRestored,
  type BoardPlanStartBody,
  type CanvasOp,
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
  read: (id: string) =>
    api.request(`/canvas/documents/${enc(id)}`, { schema: CanvasDocumentFull, screenId: S }),
  ops: (id: string, baseVersion: number, ops: CanvasOp[]) =>
    api.request(`/canvas/documents/${enc(id)}/ops`, {
      method: 'POST',
      body: { base_version: baseVersion, ops },
      schema: CanvasOpResult,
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
  restore: (id: string, n: number) =>
    api.request(`/canvas/documents/${enc(id)}/versions/${n}/restore`, {
      method: 'POST',
      body: {},
      schema: CanvasVersionRestored,
      screenId: S,
    }),
  // SMC-06: the web's own routes (T-12), nothing phone-only.
  briefs: (id: string) =>
    api.request(`/canvas/documents/${enc(id)}/briefs`, { schema: BoardBriefList, screenId: S }),
  toPlan: (id: string, body: BoardPlanStartBody) =>
    api.request(`/canvas/documents/${enc(id)}/to-plan`, {
      method: 'POST',
      body,
      schema: BoardPlanStartResult,
      screenId: S,
    }),
  fillFromBoard: (id: string, boardId: string, apply: boolean) =>
    api.request(`/canvas/documents/${enc(id)}/fill-from-board`, {
      method: 'POST',
      body: { board_id: boardId, apply },
      schema: CanvasSlotFillResult,
      screenId: S,
    }),
  templates: (boardId?: string) =>
    api.request(`/canvas/templates${boardId ? `?board_id=${enc(boardId)}` : ''}`, {
      schema: CanvasTemplateList,
      screenId: S,
    }),
  template: (id: string) =>
    api.request(`/canvas/templates/${enc(id)}`, { schema: CanvasTemplateFull, screenId: S }),
  applyTemplate: (id: string, projectId: string, idempotencyKey: string) =>
    api.request(`/canvas/templates/${enc(id)}/apply`, {
      method: 'POST',
      body: { home_project_id: projectId },
      schema: CanvasDocument,
      idempotencyKey,
      screenId: S,
    }),
};

/** The canvas a migrated A4 board became (J-56), or null while it has not moved yet. */
export async function canvasForBoard(boardId: string): Promise<string | null> {
  const list = await canvasDocsApi.list();
  return list.data.find((d) => d.source_board_id === boardId)?.id ?? null;
}

export const NoContent = z.undefined();

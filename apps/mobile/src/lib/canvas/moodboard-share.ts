import {
  CanvasExport,
  CanvasShareCreated,
  CanvasShareState,
  type CanvasExportCreate,
  type CanvasShareCreate,
} from '@tatva/contracts';
import { scene } from '@tatva/core';
import { randomUUID } from 'expo-crypto';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { z } from 'zod';
import { api } from '../api';
import { publicUrl } from '../share';

/** MB-09 (`mvx_moodboard_share`): share a link, make a file, present. */
const enc = encodeURIComponent;
const S = 'B-04' as const;
const NoContent = z.undefined();

export const moodboardShareApi = {
  state: (docId: string) =>
    api.request(`/canvas/documents/${enc(docId)}/share-state`, {
      schema: CanvasShareState,
      screenId: S,
    }),
  link: (docId: string, body: CanvasShareCreate, key: string) =>
    api.request(`/canvas/documents/${enc(docId)}/shares`, {
      method: 'POST',
      idempotencyKey: key,
      body,
      schema: CanvasShareCreated,
      screenId: S,
    }),
  stop: (shareId: string) =>
    api.request(`/canvas/shares/${enc(shareId)}`, {
      method: 'DELETE',
      schema: NoContent,
      screenId: S,
    }),
  make: (docId: string, body: CanvasExportCreate, key: string) =>
    api.request(`/canvas/documents/${enc(docId)}/exports`, {
      method: 'POST',
      idempotencyKey: key,
      body,
      schema: CanvasExport,
      screenId: S,
    }),
  file: (exportId: string) =>
    api.request(`/canvas/exports/${enc(exportId)}`, { schema: CanvasExport, screenId: S }),
  cancel: (exportId: string) =>
    api.request(`/canvas/exports/${enc(exportId)}/cancel`, {
      method: 'POST',
      schema: CanvasExport,
      screenId: S,
    }),
};

/** The address a link opens at: the read-only web page. */
export const moodboardLink = (token: string) => publicUrl(`/shared/canvas/${enc(token)}`);
export const shareMessage = (url: string) => `My moodboard: ${url}`;

export type FileFormat = 'png' | 'jpg' | 'pdf';
export type PageShape = '4_3' | 'a4' | '9_16';
/** Everything a file for other people has: the footer, and for a PDF the page of what is on it. */
export const fileBody = (format: FileFormat, size: PageShape): CanvasExportCreate => ({
  format,
  scope: { kind: 'board' },
  scale: 1,
  save_to_project: false,
  size,
  footer: true,
  ...(format === 'pdf' ? { item_list: true } : {}),
});

const POLL_MS = 1500;
/** A small picture, made and then handed to the phone's own share menu (MB-05 "Share palette"). */
export async function shareSelection(docId: string, ids: string[], title: string): Promise<void> {
  let f = await moodboardShareApi.make(
    docId,
    { format: 'png', scope: { kind: 'selection', ids }, scale: 2, save_to_project: false },
    randomUUID(),
  );
  for (let n = 0; n < 40 && f.status !== 'ready'; n++) {
    if (f.status === 'failed' || f.status === 'cancelled') break;
    await new Promise((r) => setTimeout(r, POLL_MS));
    f = await moodboardShareApi.file(f.id);
  }
  if (!f.download_url) throw new Error('not ready');
  await handFile(f.download_url, 'png', title);
}

const MIME: Record<FileFormat, { mimeType: string; UTI: string }> = {
  png: { mimeType: 'image/png', UTI: 'public.png' },
  jpg: { mimeType: 'image/jpeg', UTI: 'public.jpeg' },
  pdf: { mimeType: 'application/pdf', UTI: 'com.adobe.pdf' },
};
/** Fetches a made file and opens the phone's share menu; closing the menu is not an error. */
export async function handFile(url: string, type: FileFormat, title: string): Promise<void> {
  const kept = new File(Paths.cache, `${title}.${type}`);
  if (kept.exists) kept.delete();
  await File.downloadFileAsync(url, kept);
  await Sharing.shareAsync(kept.uri, { ...MIME[type], dialogTitle: title }).catch(() => undefined);
}

export interface PresentPage {
  id: string;
  name: string | null;
  rect: scene.Rect;
  sc: Map<string, scene.SceneElement>;
  tatvaAi: boolean;
}

/**
 * The pages of a moodboard as other people may see them: its frames in reading order, or everything
 * on it as one page when there are none. What lies loose over a page is on it, as in a made file. Notes, empty places and hidden things are not on them.
 */
export function presentPages(all: readonly scene.SceneElement[]): PresentPage[] {
  const shown = scene.outside(all);
  const sc = new Map(shown.map((e) => [e.id, e]));
  const page = (
    id: string,
    name: string | null,
    roots: scene.SceneElement[],
    loose: scene.SceneElement[] = [],
  ): PresentPage[] => {
    const rect = scene.unionRect(roots.map((e) => ({ x: e.x, y: e.y, w: e.w, h: e.h })));
    if (!rect) return [];
    const on = new Map<string, scene.SceneElement>();
    const add = (e: scene.SceneElement) => {
      on.set(e.id, e);
      scene.childrenOf(sc, e.id).forEach(add);
    };
    [...roots, ...loose].forEach(add);
    return [{ id, name, rect, sc: on, tatvaAi: scene.hasTatvaAiItem([...on.values()]) }];
  };
  const top = scene.childrenOf(sc, null);
  const frames = top
    .filter((e) => e.type === 'frame')
    .sort((a, b) => (Math.abs(a.y - b.y) > 40 ? a.y - b.y : a.x - b.x));
  if (!frames.length) return page('all', null, top);
  return frames.flatMap((f) =>
    page(
      f.id,
      typeof f.props.name === 'string' ? f.props.name : null,
      [f],
      top.filter((e) => e.type !== 'frame' && scene.intersects(e, f)),
    ),
  );
}

import { Directory, File, Paths } from 'expo-file-system';
import { Image } from 'react-native';
import type { PhotoResult } from '@/components/ai/room-copy';
import { aiApi } from './ai';
import { ApiError } from './api';
import { deviceCheck } from './room-photo';
import { roomsApi } from './rooms';
import { uploadFile, UploadFailed, type PickedImage } from './upload';

/**
 * ARD 04B: the shared room photo intake on the phone, moved out of `RoomPhoto.tsx` (AI-02) so the
 * room photo screen and the AI Redesign workspace use one path, as the web does with
 * `ai-helpers/photo-intake.ts` (04A). One photo is checked on the phone (type and size), uploaded as
 * a private `ai_input` file with a real percentage and Cancel, checked by the server
 * (`POST /ai/room-photos`, once more after 5 s while the scan is still running), and saved as a
 * room (`POST /rooms/photo-sets`). A refused photo is deleted by the server in the same request.
 * "Not set up" (no photo check service yet) keeps the photo in a saved room.
 */

/** A photo still being scanned is checked once more after 5 s (D-TB-22). */
export const STILL_CHECKING_RETRY_MS = 5_000;

export interface SavedRoom {
  setId: string;
  lowResolution: boolean;
}

export type IntakeOutcome =
  /** The server checked the photo (`good` or a warning) and the room is saved when it could be. */
  | { kind: 'checked'; fileId: string; result: PhotoResult; room: SavedRoom | null }
  /**
   * The photo check is not set up, or Tatva AI cannot check photos right now
   * (`checkUnavailable`); either way the photo is kept in a saved room.
   */
  | { kind: 'saved'; fileId: string; room: SavedRoom; checkUnavailable?: true }
  /** Tatva AI cannot check photos right now and the room could not be saved either. */
  | { kind: 'unavailable' }
  | { kind: 'refused'; reason: PhotoResult }
  | { kind: 'failed'; progress: number }
  /** The account is on its professional side; room redesign is for the homeowner side (403 ROLE_REQUIRED). */
  | { kind: 'needs_homeowner' }
  | { kind: 'aborted' };

/** What happens to a picked photo before anything is sent (the offline queue rule). */
export function intakeStart(
  picked: PickedImage,
  offline: boolean,
): { kind: 'refused'; reason: PhotoResult } | { kind: 'queued' } | { kind: 'upload' } {
  const refused = deviceCheck(picked);
  if (refused) return { kind: 'refused', reason: refused };
  if (offline) return { kind: 'queued' };
  return { kind: 'upload' };
}

/** Saves the room with its main photo; any failure answers null (the caller decides). */
export async function saveRoom(fileId: string): Promise<SavedRoom | null> {
  try {
    const saved = await roomsApi.createSet([fileId]);
    const main = saved.photos[0];
    return { setId: saved.id, lowResolution: !!main?.warnings.includes('low_resolution') };
  } catch {
    return null;
  }
}

const wait = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(t);
        resolve();
      },
      { once: true },
    );
  });

export interface IntakeOptions {
  signal?: AbortSignal;
  /** The file record exists (so the caller can delete it on Cancel). */
  onCreated?: (fileId: string) => void;
  /** 0 to 1 during the transfer to storage (the upload task's real progress). */
  onProgress?: (progress: number) => void;
  /** The upload finished and the server check started. */
  onChecking?: () => void;
  /** Test seam: how long to wait before the one re-check. */
  retryMs?: number;
  /** AHS-P08.5: the long edge the photo is resized to before it is sent (default 3,000 px). */
  maxEdge?: number;
  /** AI-01: the size the phone aims for before it is sent. */
  aimBytes?: number;
}

/** Upload, check and save one photo. The steps and their order are AI-02's, unchanged. */
export async function intakePhoto(
  picked: PickedImage,
  o: IntakeOptions = {},
): Promise<IntakeOutcome> {
  const { signal } = o;
  let progress = 0;
  let fileId: string;
  try {
    const up = await uploadFile(picked, 'ai_input', {
      signal,
      ...(o.maxEdge ? { maxEdge: o.maxEdge } : {}),
      ...(o.aimBytes ? { aimBytes: o.aimBytes } : {}),
      onCreated: o.onCreated,
      onProgress: (p) => {
        progress = p;
        if (!signal?.aborted) o.onProgress?.(p);
      },
    });
    fileId = up.fileId;
  } catch (err) {
    if (signal?.aborted) return { kind: 'aborted' };
    if (err instanceof UploadFailed && err.kind === 'too_large')
      return { kind: 'refused', reason: 'too_large' };
    return { kind: 'failed', progress };
  }
  o.onChecking?.();
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const check = await aiApi.checkRoomPhoto(fileId);
      if (signal?.aborted) return { kind: 'aborted' };
      const room = await saveRoom(fileId);
      if (signal?.aborted) return { kind: 'aborted' };
      return {
        kind: 'checked',
        fileId,
        room,
        result: check.result === 'ok' ? 'good' : (check.reasons[0] ?? 'good'),
      };
    } catch (err) {
      if (signal?.aborted) return { kind: 'aborted' };
      // A professional account on its professional side may not start a room redesign: say so,
      // instead of the connection message every other failure shows (found on the RMX3782).
      if (err instanceof ApiError && err.code === 'ROLE_REQUIRED')
        return { kind: 'needs_homeowner' };
      if (err instanceof ApiError && err.code === 'AI_PHOTO_REFUSED') {
        const reason = (err.details.reason as PhotoResult | undefined) ?? 'wrong_file';
        return { kind: 'refused', reason };
      }
      // EC-008 (spec 12.4 item 1, D-EC-02): no provider key yet, or Tatva AI cannot check photos
      // right now (unavailable, paused, switched off). The photo is kept in a room either way, and
      // the member is told the true reason, never "check your connection" (RMX3782, 20 Dec 2026:
      // a rejected provider key showed the connection line).
      if (err instanceof ApiError && err.code === 'AI_DISABLED') {
        const notSetUp = err.details.reason === 'not_set_up' || err.details.reason === 'no_adapter';
        const room = await saveRoom(fileId);
        if (signal?.aborted) return { kind: 'aborted' };
        if (room)
          return notSetUp
            ? { kind: 'saved', fileId, room }
            : { kind: 'saved', fileId, room, checkUnavailable: true };
        return notSetUp ? { kind: 'failed', progress } : { kind: 'unavailable' };
      }
      if (
        err instanceof ApiError &&
        err.code === 'AI_PHOTO_UNCLEAR' &&
        err.details.reason === 'still_checking' &&
        attempt === 0
      ) {
        await wait(o.retryMs ?? STILL_CHECKING_RETRY_MS, signal);
        if (signal?.aborted) return { kind: 'aborted' };
        continue;
      }
      return { kind: 'failed', progress };
    }
  }
  return { kind: 'failed', progress };
}

// ---- bundled sample rooms (04B E.Components.5) -------------------------------------------------

/**
 * A Tatva-owned sample photo bundled with the app (the same four files as the web's
 * `/wall-samples`), as a picked photo the member uploads as their own. The asset URI is resolved
 * with `Image.resolveAssetSource`; a remote URI (a development server) is first downloaded to the
 * cache, because the image manipulator reads local files. `fallbackUrl` is the same file on the web
 * host, used only when the bundled asset cannot be read (recorded in the decision register).
 */
export async function sampleAsPicked(
  asset: number,
  file: string,
  fallbackUrl: string | null,
  /** Skip the bundled file (the manipulator refused it once) and use the web host's copy. */
  useFallback = false,
): Promise<PickedImage> {
  const src = Image.resolveAssetSource(asset);
  const local = async (url: string) => {
    if (!/^https?:/i.test(url)) return url;
    const dest = new File(new Directory(Paths.cache), `ws-sample-${file}`);
    const got = await File.downloadFileAsync(url, dest, { idempotent: true });
    return got.uri;
  };
  // An installed Android build packs the picture and only names it, so its bytes cannot be read: the
  // web host's copy is the same file. The server reads a sample it knows by its bytes only once.
  if (!useFallback && fallbackUrl && src?.uri && !/^(https?|file):/i.test(src.uri)) {
    try {
      return await sampleAsPicked(asset, file, fallbackUrl, true);
    } catch {
      // No connection to the web host: the packed picture, prepared as before.
    }
  }
  try {
    if (useFallback || !src?.uri) throw new Error('no asset uri');
    return {
      uri: await local(src.uri),
      width: src.width,
      height: src.height,
      mimeType: 'image/jpeg',
      fileSize: null,
      asIs: true,
    };
  } catch (err) {
    if (!fallbackUrl) throw err;
    return {
      uri: await local(fallbackUrl),
      width: src?.width ?? 0,
      height: src?.height ?? 0,
      mimeType: 'image/jpeg',
      fileSize: null,
      asIs: true,
    };
  }
}

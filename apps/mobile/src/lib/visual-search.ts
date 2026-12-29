import {
  VISUAL_SEARCH_MAX_EDGE,
  VisualSearchResult,
  VisualSearchStatus,
  type ImageCrop,
  type RoomType,
  type VisualSearchCrop,
} from '@tatva/contracts';
import { File } from 'expo-file-system';
import { useEffect, useState } from 'react';
import { api } from './api';
import { useAuth } from './auth';
import { featureOn, useFeatures } from './features';
import { prepareImage, type PickedImage } from './upload';

/**
 * PT-07 "Find this look" (`mvx_visual_search`). The crop is cut and the photo made at most 512 px
 * on the long edge on the phone; only that copy is sent, and its file is deleted straight after.
 */

export async function searchByPhoto(
  picked: PickedImage,
  rect: VisualSearchCrop | null,
  room: RoomType | null,
): Promise<VisualSearchResult> {
  const prepared = await prepareImage(
    { ...picked, crop: rect as ImageCrop | null, asIs: false },
    false,
    VISUAL_SEARCH_MAX_EDGE,
  );
  const file = new File(prepared.uri);
  try {
    return await api.request('/ideas/visual-search', {
      method: 'POST',
      body: {
        mime: prepared.mime,
        image_base64: await file.base64(),
        ...(room ? { room } : {}),
      },
      schema: VisualSearchResult,
    });
  } finally {
    try {
      file.delete();
    } catch {
      // The cache copy is cleared by the system if it cannot be removed now.
    }
  }
}

/**
 * Whether this person may use it: the switch is on, they are signed in, and the server says so
 * (FR-9: our own accounts first, so the switch alone is not enough). `null` while it is being asked.
 */
export function useVisualSearchAccess(): boolean | null {
  const on = featureOn(useFeatures(), 'mvx_visual_search');
  const { state } = useAuth();
  const me = state.kind === 'signed_in' ? (state.me?.id ?? null) : null;
  const [answer, setAnswer] = useState<{ me: string; ok: boolean } | null>(null);
  useEffect(() => {
    if (!on || !me) return;
    let live = true;
    api.request('/ideas/visual-search', { schema: VisualSearchStatus }).then(
      () => live && setAnswer({ me, ok: true }),
      () => live && setAnswer({ me, ok: false }),
    );
    return () => {
      live = false;
    };
  }, [on, me]);
  if (!on || !me) return false;
  return answer?.me === me ? answer.ok : null;
}

/** Whether to draw a way in: nothing shows until the server has said yes. */
export const useVisualSearchAvailable = (): boolean => useVisualSearchAccess() === true;

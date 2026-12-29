import { VISUAL_SEARCH_COPY, type CanvasDocument } from '@tatva/contracts';
import * as Crypto from 'expo-crypto';
import { useEffect, useState } from 'react';
import { canvasDocsApi } from '@/lib/canvas/api';
import { importsApi } from '@/lib/canvas/imports';
import { uploadFile, type PickedImage } from '@/lib/upload';
import { ListRow } from '../Display';
import { BottomSheet } from '../Overlays';
import { Skeleton } from '../States';
import { Text } from '../Text';

export const SAVE_PHOTO = {
  rights: 'Save only a photo you took, or one you have permission to use.',
  none: 'You have no moodboard yet. Make one first, then save this photo to it.',
  saving: 'Saving your photo',
  saved: 'Photo saved. It shows once it has been checked.',
  failed: 'The photo could not be saved. Try again.',
} as const;

/**
 * PT-07 FR-4: the only way a query photo is kept, and only on this tap. It goes up through the
 * moodboard's own photo upload (checked and stripped of location by the server like any other).
 * Mounted while open.
 */
export function SavePhotoSheet({ photo, onClose }: { photo: PickedImage; onClose: () => void }) {
  const [boards, setBoards] = useState<CanvasDocument[] | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    canvasDocsApi.list().then(
      (r) => live && setBoards(r.data),
      () => live && setSaid(SAVE_PHOTO.failed),
    );
    return () => {
      live = false;
    };
  }, []);

  const save = async (docId: string) => {
    setBusy(true);
    setSaid(SAVE_PHOTO.saving);
    try {
      const up = await uploadFile(photo, 'canvas_asset');
      await importsApi.add(
        docId,
        { source: 'file', file_id: up.fileId, x: 0, y: 0 },
        Crypto.randomUUID(),
      );
      setSaid(SAVE_PHOTO.saved);
      setBoards([]);
    } catch {
      setSaid(SAVE_PHOTO.failed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <BottomSheet visible title={VISUAL_SEARCH_COPY.save_photo} onClose={onClose}>
      <Text variant="body" tone="secondary">
        {SAVE_PHOTO.rights}
      </Text>
      {said ? (
        <Text variant="body" accessibilityLiveRegion="polite">
          {said}
        </Text>
      ) : null}
      {boards === null && !said ? <Skeleton preset="row" lines={2} /> : null}
      {boards && boards.length === 0 && !said ? (
        <Text variant="body">{SAVE_PHOTO.none}</Text>
      ) : null}
      {(boards ?? []).map((b) => (
        <ListRow key={b.id} title={b.title} disabled={busy} onPress={() => void save(b.id)} />
      ))}
    </BottomSheet>
  );
}

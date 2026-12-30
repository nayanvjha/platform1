import { ProfessionalPhotoChecks, type MissingItem, type WaitingPhotoKind } from '@tatva/contracts';
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { api } from './api';
import { MISSING_LABEL } from './professional';
import { t } from './t';

export const PHOTO_CHECKS_PATH = '/professionals/me/photo-checks';

/**
 * The pictures Tatva has not finished checking. Read each time the screen comes to the front; while
 * it cannot be read the screens say what they said without it.
 */
export function usePhotoChecks() {
  const [checks, setChecks] = useState<ProfessionalPhotoChecks | null>(null);
  useFocusEffect(
    useCallback(() => {
      let active = true;
      api
        .request(PHOTO_CHECKS_PATH, { schema: ProfessionalPhotoChecks })
        .then((next) => {
          if (active) setChecks(next);
        })
        .catch(() => undefined);
      return () => {
        active = false;
      };
    }, []),
  );
  return checks;
}

/** Asks the server to use this picture as soon as it is approved, whatever screen is open then. */
export const applyWhenApproved = (kind: WaitingPhotoKind, fileId: string) =>
  api.request(`${PHOTO_CHECKS_PATH}/${kind}`, {
    method: 'PUT',
    body: { file_id: fileId },
    schema: ProfessionalPhotoChecks,
  });

/** True while enough project photos are sent and only the check is missing. */
export function projectPhotosWaiting(checks: ProfessionalPhotoChecks | null): boolean {
  if (!checks) return false;
  const { ready, waiting, needed } = checks.project_photos;
  return waiting > 0 && ready < needed && ready + waiting >= needed;
}

/** What a missing item asks for; photos that were sent are being checked, not missing. */
export const missingLabel = (item: MissingItem, checks: ProfessionalPhotoChecks | null): string =>
  item === 'portfolio_images' && projectPhotosWaiting(checks)
    ? t('home.pro.add.photos_checking')
    : MISSING_LABEL[item];

import {
  REVIEW_RATING_MIN_COUNT,
  type ShortlistEntry,
  type ShortlistFaces,
} from '@tatva/contracts';
import { useEffect, useMemo, useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { monogram } from '@/components/discovery/copy';
import { Text } from '@/components/Text';
import { useFailedPhoto } from '@/lib/failed-photo';
import { REVIEW_COPY } from '@/lib/reviews';
import { shortlistApi } from '@/lib/shortlist';
import { color, radius, space } from '@/theme';

const SAMPLE = 'Sample';
type Face = ShortlistFaces['faces'][number];
const NONE: ReadonlyMap<string, Face> = new Map();

/**
 * HZ-08 section 6: the photo and rating of who is on the list, read beside it. An extra: while it
 * loads, or when it cannot be read, each row shows initials and says nothing about reviews. Someone
 * no longer available (a block, a closed profile) loses their photo with their name, at once.
 */
export function useShortlistFaces(
  /** The project whose list this is, or '' for the member's saved list. */
  projectId: string,
  entries: readonly ShortlistEntry[] | null,
): ReadonlyMap<string, Face> {
  const [faces, setFaces] = useState(NONE);
  // Read again when somebody is added, removed or no longer available; not for a changed note.
  const who = (entries ?? [])
    .filter((e) => e.available)
    .map((e) => e.professional_id)
    .join(',');
  useEffect(() => {
    if (!who) return;
    let live = true;
    shortlistApi
      .faces(projectId)
      .then((r) => live && setFaces(new Map(r.faces.map((f) => [f.professional_id, f]))))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [projectId, who]);
  return useMemo(() => {
    const now = new Set(who.split(','));
    return new Map([...faces].filter(([id]) => now.has(id)));
  }, [faces, who]);
}

/** "Sample" first on a sample's line, so a list never passes one off as a real professional. */
export const sampleWord = (face: Face | undefined): string | null =>
  face?.is_sample ? SAMPLE : null;

/** "4.3 from 4 reviews", or "New on Tatva" below the review minimum; nothing while reviews are off. */
export function ratingWords(face: Face | undefined): string | null {
  if (!face || face.review_count === null) return null;
  return face.rating_avg !== null && face.review_count >= REVIEW_RATING_MIN_COUNT
    ? REVIEW_COPY.ratingLine(face.rating_avg, face.review_count)
    : REVIEW_COPY.newOnTatva;
}

const BOX = space[48];

/** The professional's cover photo, else their initials. Decoration: the row says who it is. */
export function ShortlistPhoto({ name, face }: { name: string; face: Face | undefined }) {
  const [failed, setFailed] = useFailedPhoto<boolean>(false);
  const uri = face?.photo?.url ?? null;
  return (
    <View
      style={styles.box}
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      testID="shortlist-photo"
    >
      {uri && !failed ? (
        <Image
          source={{ uri }}
          style={styles.fill}
          onError={() => setFailed(true)}
          accessibilityIgnoresInvertColors
        />
      ) : (
        <Text variant="small" tone="secondary">
          {monogram(name)}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    width: BOX,
    height: BOX,
    borderRadius: radius.img,
    overflow: 'hidden',
    backgroundColor: color.bgSunken,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fill: { width: '100%', height: '100%' },
});

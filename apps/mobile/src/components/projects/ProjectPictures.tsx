import type { ProjectAsset } from '@tatva/contracts';
import { router } from 'expo-router';
import { Image, Pressable, StyleSheet, View } from 'react-native';
import { imageUri } from '@/lib/collections';
import { assetMeta, assetRoute, pictureOfAsset } from '@/lib/project-spine';
import { color, radius, space } from '@/theme';
import { PrivateImage } from '../ai/PrivateImage';
import { Text } from '../Text';

/** A saved thing with a picture this person may see, and a page of its own to open. */
export const isPicture = (a: ProjectAsset): boolean =>
  pictureOfAsset(a) !== null && assetRoute(a) !== undefined;

/**
 * The project's saved pictures, two to a row and close together, each with its name and where it
 * came from under it. Nothing is written over a photo, and "Made with Tatva AI" and a photo credit
 * are never cut short.
 */
export function ProjectPictures({
  assets,
  idPrefix,
}: {
  assets: ProjectAsset[];
  idPrefix: string;
}) {
  const rows: ProjectAsset[][] = [];
  for (let i = 0; i < assets.length; i += 2) rows.push(assets.slice(i, i + 2));
  return (
    <View style={styles.grid}>
      {rows.map((row) => (
        <View key={row[0]!.id} style={styles.row}>
          {row.map((a) => (
            <Picture key={a.id} asset={a} testID={`${idPrefix}${a.id}`} />
          ))}
          {row.length === 1 ? <View style={styles.cell} /> : null}
        </View>
      ))}
    </View>
  );
}

function Picture({ asset: a, testID }: { asset: ProjectAsset; testID: string }) {
  const meta = assetMeta(a);
  const open = () => {
    const to = assetRoute(a);
    if (to) router.push(to);
  };
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${a.title}. ${meta}`}
      onPress={open}
      style={({ pressed }) => [styles.cell, pressed && styles.pressed]}
      testID={testID}
    >
      <View style={styles.photo}>
        {pictureOfAsset(a) === 'public' ? (
          <Image
            source={{ uri: imageUri(a.file_id!) ?? undefined }}
            style={StyleSheet.absoluteFill}
            resizeMode="cover"
            accessible={false}
            accessibilityIgnoresInvertColors
          />
        ) : (
          <PrivateImage
            fileId={a.file_id!}
            variant="thumb"
            via={`/home-projects/${a.project_id}/assets/${a.id}/link`}
            style={StyleSheet.absoluteFill}
            resizeMode="cover"
            label={a.title}
            spokenByParent
          />
        )}
      </View>
      <View style={styles.words}>
        <Text variant="label" numberOfLines={2}>
          {a.title}
        </Text>
        <Text variant="caption" tone="tertiary">
          {meta}
        </Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  grid: { gap: space[16] },
  row: { flexDirection: 'row', gap: space[2] },
  cell: { flex: 1, minWidth: 0 },
  photo: {
    width: '100%',
    aspectRatio: 1,
    borderRadius: radius.img,
    backgroundColor: color.bgSunken,
    overflow: 'hidden',
  },
  words: { gap: space[2], paddingTop: space[8], paddingRight: space[8] },
  pressed: { opacity: 0.6 },
});

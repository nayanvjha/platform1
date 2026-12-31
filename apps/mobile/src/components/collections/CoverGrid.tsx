import { router } from 'expo-router';
import { useState } from 'react';
import { Image, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { imageUri } from '@/lib/collections';
import { color, radius, size, space } from '@/theme';
import { Button } from '../Button';
import { Text } from '../Text';
import { COLLECTIONS } from './copy';

export interface CoverEntry {
  /** Below `/collections/`: `rooms/kitchen` or `c/sofas`. */
  path: string;
  title: string;
  count?: number;
}

/** How many covers a section shows before "Show all": a cheap phone never holds forty at once. */
export const COVERS_SHOWN = 6;

/**
 * Design Library: a section's entries two in a row, each a cover with its name below. The cover is
 * the 640 px thumb, never the full display size. At large text the names need the whole width, so
 * the entries stand one in a row.
 */
export function CoverGrid({
  entries,
  covers,
}: {
  entries: readonly CoverEntry[];
  covers: ReadonlyMap<string, string>;
}) {
  const { fontScale } = useWindowDimensions();
  const [all, setAll] = useState(false);
  const shown =
    all || entries.length <= COVERS_SHOWN + 2 ? entries : entries.slice(0, COVERS_SHOWN);
  return (
    <View style={styles.wrap}>
      <View style={styles.grid}>
        {shown.map((e) => {
          const cover = covers.get(e.path);
          const uri = cover ? imageUri(cover, 'thumb') : null;
          return (
            <Pressable
              key={e.path}
              accessibilityRole="link"
              accessibilityLabel={
                e.count === undefined ? e.title : `${e.title}, ${COLLECTIONS.designs(e.count)}`
              }
              style={[styles.entry, fontScale >= 1.6 && styles.wide]}
              onPress={() => router.push(`/collections/${e.path}`)}
            >
              {uri ? (
                <Image
                  source={{ uri }}
                  style={styles.cover}
                  resizeMode="cover"
                  resizeMethod="resize"
                  accessible={false}
                  testID={`cover-${e.path}`}
                />
              ) : null}
              <Text variant="label">{e.title}</Text>
              {e.count === undefined ? null : (
                <Text variant="caption" tone="secondary">
                  {COLLECTIONS.designs(e.count)}
                </Text>
              )}
            </Pressable>
          );
        })}
      </View>
      {shown.length < entries.length ? (
        <Button
          label={COLLECTIONS.showAll(entries.length)}
          variant="tertiary"
          onPress={() => setAll(true)}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: space[12] },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: space[16],
  },
  entry: { width: '48%', minHeight: size.target, justifyContent: 'center', gap: space[2] },
  wide: { width: '100%' },
  cover: {
    width: '100%',
    aspectRatio: 3 / 2,
    borderRadius: radius.img,
    backgroundColor: color.bgSunken,
    marginBottom: space[4],
  },
});

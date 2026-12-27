import type { Idea } from '@tatva/contracts';
import { router, type Href } from 'expo-router';
import { useEffect, useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { CANVAS_FIRST_PAGE_CACHE, loadCanvasFirstPage, splitCanvasPage } from '@/lib/canvas-feed';
import { formatTime } from '@/lib/dates';
import { useFailedPhoto } from '@/lib/failed-photo';
import { peekIdea } from '@/lib/idea-peek';
import { IDEAS_FIRST_PAGE_CACHE, loadFirstPage } from '@/lib/ideas';
import { dropCache } from '@/lib/offline-cache';
import { onSafetyChange } from '@/lib/safety';
import { useStudioStatus } from '@/lib/studio';
import { color, radius, size, space } from '@/theme';
import { Bone, Bones } from '../pro/parts';
import { Text } from '../Text';
import { HOME_BLOCKS_COPY, SectionHead } from './HomeBlocks';

/** UX-04 FR-1: at most eight; the rest are one tap away in the feed. */
export const IDEAS_RAIL_MAX = 8;
const TILE = 152;

interface Shown {
  ideas: Idea[];
  /** When the copy on this phone was read; null for a live answer. */
  savedAt: string | null;
}

/**
 * UX-04 FR-1: "Saved for you", the last region of the homeowner Home: the first ideas of the
 * member's own Ideas feed, in the order the server gives them (their taste decides while the feed
 * is personalised, PT-02). It is the same first page the Ideas screen opens on, so it is also the
 * page kept for reading offline. Bones while it loads; with nothing to show, or a failed read with
 * nothing kept, the rail is left out and the rest of Home still works (section 6).
 */
export function IdeasRail({
  refreshKey,
  offline,
  allIdeas,
}: {
  /** Reads again on each change: coming back to Home, or a pull to refresh. */
  refreshKey: number;
  offline: boolean;
  /** Where "See all" goes: the Ideas feed, as the intent tile opens it. */
  allIdeas: Href;
}) {
  const studio = useStudioStatus();
  // null while the first answer is awaited; what is on screen stays during a later read.
  const [shown, setShown] = useState<Shown | null>(null);
  // A report or a block anywhere takes its photos out of the feed, so the rail reads it again. What
  // is on screen and the page kept on this phone go first: if that read fails, neither comes back.
  const [again, setAgain] = useState(0);
  useEffect(
    () =>
      onSafetyChange(() => {
        dropCache(IDEAS_FIRST_PAGE_CACHE);
        dropCache(CANVAS_FIRST_PAGE_CACHE);
        setShown(null);
        setAgain((n) => n + 1);
      }),
    [],
  );
  const { settled, enabled } = studio;
  useEffect(() => {
    if (!settled) return;
    let live = true;
    const read = enabled
      ? loadCanvasFirstPage().then((p) => ({ ...p, ideas: splitCanvasPage(p.value).ideas }))
      : loadFirstPage().then((p) => ({ ...p, ideas: p.value.data }));
    read.then(
      (p) =>
        live &&
        setShown({
          ideas: p.ideas.slice(0, IDEAS_RAIL_MAX),
          savedAt: p.fromCache ? p.loadedAt : null,
        }),
      () => live && setShown((was) => was ?? { ideas: [], savedAt: null }),
    );
    return () => {
      live = false;
    };
  }, [settled, enabled, refreshKey, again, offline]);

  if (shown?.ideas.length === 0) return null;
  return (
    <View style={styles.section} testID="home-ideas">
      <View>
        <SectionHead
          title={HOME_BLOCKS_COPY.ideas}
          chevron={!offline}
          onSeeAll={shown ? () => router.navigate(allIdeas) : undefined}
        />
        <Text variant="caption" tone="tertiary">
          {shown?.savedAt
            ? HOME_BLOCKS_COPY.lastUpdated(formatTime(shown.savedAt))
            : HOME_BLOCKS_COPY.ideasSub}
        </Text>
      </View>
      {shown ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.bleed}
          contentContainerStyle={styles.rail}
          accessibilityRole="list"
          accessibilityLabel={HOME_BLOCKS_COPY.ideas}
        >
          {shown.ideas.map((idea) => (
            <IdeaTile key={idea.id} idea={idea} />
          ))}
        </ScrollView>
      ) : (
        <Bones label={HOME_BLOCKS_COPY.ideas}>
          <View style={styles.rail}>
            <Bone width={TILE} height={TILE} />
            <Bone width={TILE} height={TILE} />
          </View>
        </Bones>
      )}
    </View>
  );
}

function IdeaTile({ idea }: { idea: Idea }) {
  const [failed, setFailed] = useFailedPhoto<boolean>(false);
  const uri = idea.image.thumb ?? idea.image.display;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${idea.image.alt}. ${idea.professional.display_name}`}
      onPress={() => {
        peekIdea(idea.id, uri, idea.image);
        router.push(`/ideas/${idea.id}`);
      }}
      style={({ pressed }) => [styles.tile, pressed && styles.pressed]}
    >
      <View style={styles.image}>
        {failed ? (
          <Text variant="caption" tone="secondary" style={styles.noPicture}>
            {HOME_BLOCKS_COPY.pictureNotLoaded}
          </Text>
        ) : (
          <Image
            source={{ uri }}
            style={styles.fill}
            onError={() => setFailed(true)}
            accessibilityIgnoresInvertColors
            accessible={false}
          />
        )}
      </View>
      <Text variant="caption" tone="secondary" numberOfLines={1}>
        {idea.professional.display_name}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  section: { gap: space[12], paddingTop: space[24] },
  bleed: { marginRight: -size.gutter },
  rail: { flexDirection: 'row', gap: space[12], paddingRight: size.gutter },
  tile: { width: TILE, gap: space[4] },
  pressed: { opacity: 0.85 },
  image: {
    width: TILE,
    height: TILE,
    borderRadius: radius.img,
    overflow: 'hidden',
    backgroundColor: color.bgSunken,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fill: { width: '100%', height: '100%' },
  noPicture: { textAlign: 'center', padding: space[8] },
});

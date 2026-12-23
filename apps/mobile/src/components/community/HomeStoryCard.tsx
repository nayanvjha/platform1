import type { HomeStory } from '@tatva/contracts';
import { ROOM_LABEL } from '@tatva/core';
import { router } from 'expo-router';
import { Image, Pressable, StyleSheet, View } from 'react-native';
import { Button } from '@/components/Button';
import { PROFILE } from '@/components/discovery/copy';
import { Bone, Bones } from '@/components/pro/parts';
import { Text } from '@/components/Text';
import { useFailedPhoto } from '@/lib/failed-photo';
import { color, radius, space } from '@/theme';
import { HOMES } from './homes-copy';

/** "navi-mumbai" as "Navi Mumbai", when no list names the city. */
export const cityWords = (slug: string) =>
  slug
    .split('-')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');

export const storyHref = (s: { project_id: string; professional: { slug: string } }) =>
  `/professionals/${encodeURIComponent(s.professional.slug)}/work/${s.project_id}` as const;

const placeOf = (s: HomeStory) =>
  [s.area?.name, s.city_slug ? cityWords(s.city_slug) : null].filter(Boolean).join(', ');

/** PT-09 FR-2: one home as a story: a large cover, its title, place and professional. */
export function HomeStoryCard({ story, fresh = false }: { story: HomeStory; fresh?: boolean }) {
  const [failed, setFailed] = useFailedPhoto<boolean>(false);
  const line = [
    story.room_type ? ROOM_LABEL[story.room_type] : null,
    placeOf(story) || null,
    PROFILE.photos(story.photo_count),
  ]
    .filter(Boolean)
    .join(' · ');
  const by = HOMES.by(story.professional.display_name);
  const sample = story.professional.is_sample ? HOMES.sample : null;
  return (
    <Pressable
      testID="home-story"
      accessibilityRole="link"
      accessibilityLabel={[fresh ? HOMES.new : null, story.title, line, by, sample]
        .filter(Boolean)
        .join(', ')}
      onPress={() => router.push(storyHref(story))}
      style={({ pressed }) => [styles.card, pressed && styles.pressed]}
    >
      <View style={styles.cover}>
        {failed ? null : (
          <Image
            source={{ uri: story.cover.url }}
            style={styles.fill}
            onError={() => setFailed(true)}
            accessibilityIgnoresInvertColors
            accessible={false}
          />
        )}
      </View>
      {fresh ? (
        <Text variant="eyebrow" tone="link" testID="home-story-new">
          {HOMES.new}
        </Text>
      ) : null}
      <Text variant="title2">{story.title}</Text>
      <Text variant="small" tone="secondary">
        {line}
      </Text>
      <Text variant="small" tone="secondary">
        {[by, sample].filter(Boolean).join(' · ')}
      </Text>
    </Pressable>
  );
}

/** The shape of a story while it loads: its photo, title and one line. */
export function HomeStoryBones({ label }: { label: string }) {
  return (
    <Bones label={label}>
      {[0, 1].map((i) => (
        <View key={i} style={styles.bone} testID="home-story-bone">
          <View style={styles.cover} />
          <Bone width="60%" height={space[24]} />
          <Bone width="45%" height={space[16]} />
        </View>
      ))}
    </Bones>
  );
}

/** "Show more", and the plain line when it could not load. */
export function MoreButton({
  pages,
  disabled,
}: {
  pages: { hasMore: boolean; status: 'idle' | 'loading' | 'failed'; more: () => Promise<void> };
  disabled: boolean;
}) {
  if (!pages.hasMore) return null;
  return (
    <View style={styles.more}>
      {pages.status === 'failed' ? (
        <Text variant="small" tone="secondary" accessibilityLiveRegion="polite">
          {HOMES.moreFailed}
        </Text>
      ) : null}
      <Button
        label={HOMES.more}
        variant="secondary"
        loading={pages.status === 'loading'}
        disabled={disabled}
        reason={disabled ? HOMES.offlineAction : undefined}
        onPress={() => void pages.more()}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: space[4] },
  pressed: { opacity: 0.7 },
  cover: {
    width: '100%',
    aspectRatio: 4 / 3,
    borderRadius: radius.img,
    overflow: 'hidden',
    backgroundColor: color.bgSunken,
    marginBottom: space[8],
  },
  fill: { width: '100%', height: '100%' },
  bone: { gap: space[8], paddingBottom: space[16] },
  more: { gap: space[8] },
});

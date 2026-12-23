import type { PublicProjectSummary } from '@tatva/contracts';
import { ROOM_LABEL } from '@tatva/core';
import { Image, Pressable, StyleSheet, View } from 'react-native';
import { Text } from '@/components/Text';
import { useFailedPhoto } from '@/lib/failed-photo';
import { color, radius, space } from '@/theme';
import { monogram, PROFILE } from './copy';

/** "Kitchen · 8 photos": the profile's project summary carries no locality or year (D-P8-78). */
export function summaryMeta(p: Pick<PublicProjectSummary, 'room_type' | 'image_count'>): string {
  return [p.room_type ? ROOM_LABEL[p.room_type] : null, PROFILE.photos(p.image_count)]
    .filter(Boolean)
    .join(' · ');
}

/** A published project: cover, title, room and photo count (H-32, and SMC-16 Community). */
export function ProjectCard({
  project,
  trade,
  compact,
  by,
  onPress,
}: {
  project: PublicProjectSummary;
  trade: string;
  compact: boolean;
  /** "by Studio Aangan", where the card stands outside its professional's own profile. */
  by?: string;
  onPress: () => void;
}) {
  const [failed, setFailed] = useFailedPhoto<boolean>(false);
  const uri = !failed ? project.cover?.url : undefined;
  const meta = [summaryMeta(project), by].filter(Boolean).join(' · ');
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={`${project.title}, ${meta}${project.ai_edited ? `, ${PROFILE.aiShort}` : ''}`}
      onPress={onPress}
      style={({ pressed }) => [
        styles.project,
        compact && styles.projectCompact,
        pressed && styles.pressed,
      ]}
    >
      <View style={[styles.cover43, !uri && styles.coverMark]}>
        {uri ? (
          <Image
            source={{ uri }}
            style={styles.fill}
            onError={() => setFailed(true)}
            accessibilityIgnoresInvertColors
            accessible={false}
          />
        ) : (
          <Text variant="title2" tone="secondary" accessible={false}>
            {monogram(trade)}
          </Text>
        )}
      </View>
      <Text variant={compact ? 'label' : 'title3'} numberOfLines={2}>
        {project.title}
      </Text>
      <Text variant="caption" tone="tertiary" style={styles.tabular}>
        {meta}
      </Text>
      {project.ai_edited ? (
        <Text variant="caption" tone="secondary">
          {PROFILE.aiShort}
        </Text>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  project: { gap: space[8] },
  projectCompact: { gap: space[4] },
  pressed: { transform: [{ scale: 0.98 }] },
  cover43: {
    width: '100%',
    aspectRatio: 4 / 3,
    borderRadius: radius.img,
    overflow: 'hidden',
    backgroundColor: color.bgSunken,
    alignItems: 'center',
    justifyContent: 'center',
  },
  coverMark: { backgroundColor: color.bgSubtle },
  fill: { width: '100%', height: '100%' },
  tabular: { fontVariant: ['tabular-nums'] },
});

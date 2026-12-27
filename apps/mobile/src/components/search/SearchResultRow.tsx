import { Icon } from '@tatva/icons/native';
import { Image, Pressable, StyleSheet, View } from 'react-native';
import { PrivateImage } from '@/components/ai/PrivateImage';
import { Avatar, VerifiedBadge } from '@/components/Display';
import { Text } from '@/components/Text';
import { useFailedPhoto } from '@/lib/failed-photo';
import type { SearchEntityKind, SearchHit } from '@/lib/universal-search';
import { color, radius, size, space } from '@/theme';

const KIND_ICON: Record<
  SearchEntityKind,
  'project' | 'file-upload' | 'image' | 'people' | 'dashboard' | 'furniture-seating'
> = {
  projects: 'project',
  items: 'file-upload',
  products: 'furniture-seating',
  ideas: 'image',
  people: 'people',
  collections: 'dashboard',
};

/**
 * One search result or recent item (design parity 038, 039): its picture, title and a line saying
 * what it is. People are round, everything else is a square photo at one size, so a face and a
 * room never look alike. With no picture, or one that fails, a person shows initials and the rest
 * their group's icon. Sample and the output level are plain words under the title, so a long title
 * keeps the full width. The row is one control, so the picture is never read out twice.
 */
export function SearchResultRow({
  kind,
  hit,
  line,
  onPress,
  testID,
}: {
  kind: SearchEntityKind;
  hit: SearchHit;
  line: string | null;
  onPress: () => void;
  testID?: string;
}) {
  const [failed, setFailed] = useFailedPhoto<boolean>(false);
  const spoken = [
    hit.title,
    line,
    hit.note,
    hit.level,
    hit.verified ? (hit.verifiedSince ? `Verified ${hit.verifiedSince}` : 'Verified') : null,
    hit.sample ? 'Sample' : null,
  ];
  const under = [hit.sample ? 'Sample' : null, line].filter(Boolean).join(' · ');
  return (
    <Pressable
      hitSlop={space[2]}
      accessibilityRole="button"
      accessibilityLabel={spoken.filter(Boolean).join(', ')}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
      testID={testID}
    >
      {kind === 'people' ? (
        <Avatar name={hit.title} uri={hit.image} size="lg" />
      ) : hit.image && !failed ? (
        <Image
          source={{ uri: hit.image }}
          accessible={false}
          onError={() => setFailed(true)}
          style={styles.thumb}
          testID={testID ? `${testID}-image` : undefined}
        />
      ) : (
        <View style={[styles.thumb, styles.tile]}>
          <Icon name={KIND_ICON[kind]} size={size.iconMd} color={color.textSecondary} />
          {hit.member ? (
            <PrivateImage
              fileId={hit.member.fileId}
              via={hit.member.via}
              variant="thumb"
              resizeMode="cover"
              style={StyleSheet.absoluteFill}
              label={hit.title}
            />
          ) : null}
        </View>
      )}
      <View style={styles.text}>
        <Text variant="body">{hit.title}</Text>
        {under ? (
          <Text variant="small" tone="tertiary">
            {under}
          </Text>
        ) : null}
        {hit.note ? (
          <Text variant="small" tone="tertiary">
            {hit.note}
          </Text>
        ) : null}
        {hit.level ? (
          <Text variant="small" tone="tertiary">
            {hit.level}
          </Text>
        ) : null}
      </View>
      {hit.verified ? <VerifiedBadge compact since={hit.verifiedSince} /> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[12],
    minHeight: size.target,
    paddingVertical: space[12],
  },
  pressed: { backgroundColor: color.bgSubtle },
  thumb: { width: size.avatar.lg, height: size.avatar.lg, borderRadius: radius.img },
  tile: {
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    backgroundColor: color.bgSunken,
  },
  text: { flex: 1, minWidth: 0, gap: space[2] },
});

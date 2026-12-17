import { Icon } from '@tatva/icons/native';
import { useState } from 'react';
import { Image, Pressable, StyleSheet, View } from 'react-native';
import { Avatar, SampleTag, VerifiedBadge } from '@/components/Display';
import { Text } from '@/components/Text';
import type { SearchEntityKind, SearchHit } from '@/lib/universal-search';
import { color, radius, size, space } from '@/theme';

const KIND_ICON: Record<SearchEntityKind, 'project' | 'image' | 'people' | 'dashboard'> = {
  projects: 'project',
  ideas: 'image',
  people: 'people',
  collections: 'dashboard',
};

/**
 * One search result or recent item (design parity 038, 039): its picture, title and a line saying
 * what it is. With no picture, or one that fails, a person shows initials and the rest their
 * group's icon. The row is one control, so the picture is never read out twice.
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
  const [failed, setFailed] = useState(false);
  const spoken = [hit.title, line, hit.verified ? 'Verified' : null, hit.sample ? 'Sample' : null];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={spoken.filter(Boolean).join(', ')}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
      testID={testID}
    >
      {kind === 'people' ? (
        <Avatar name={hit.title} uri={hit.image} />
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
        </View>
      )}
      <View style={styles.text}>
        <Text variant="body">{hit.title}</Text>
        {line ? (
          <Text variant="small" tone="tertiary">
            {line}
          </Text>
        ) : null}
      </View>
      {hit.sample ? <SampleTag /> : null}
      {hit.verified ? <VerifiedBadge compact /> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[12],
    minHeight: size.target,
    paddingVertical: space[8],
  },
  pressed: { backgroundColor: color.bgSubtle },
  thumb: { width: size.avatar.md, height: size.avatar.md, borderRadius: radius.ctl },
  tile: { alignItems: 'center', justifyContent: 'center', backgroundColor: color.bgSunken },
  text: { flex: 1, minWidth: 0 },
});

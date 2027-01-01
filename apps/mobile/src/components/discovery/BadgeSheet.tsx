import type { TrustBadge } from '@tatva/contracts';
import { Icon } from '@tatva/icons/native';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { BottomSheet } from '@/components/Overlays';
import { Text } from '@/components/Text';
import { badgeDay } from '@/lib/trust-badges';
import { color, size, space } from '@/theme';

/** HZ-11 FR-3: what one badge means, the numbers behind it, and when it was given. */
export function BadgeSheet({ badge, onClose }: { badge: TrustBadge | null; onClose: () => void }) {
  // The sheet leaves with its words still in it.
  const [last, setLast] = useState(badge);
  if (badge && badge !== last) setLast(badge);
  const b = badge ?? last;
  return (
    <BottomSheet visible={badge !== null} onClose={onClose} title={b?.label ?? ''} quick>
      {b ? (
        <View style={styles.sheet}>
          <Text variant="body">{b.meaning}</Text>
          {b.basis.map((line) => (
            <Text key={line.label} variant="body">
              {line.label}: {line.value}
            </Text>
          ))}
          <Text variant="small" tone="secondary">
            Given by Tatva on {badgeDay(b.granted_at)}. Badges cannot be bought.
          </Text>
        </View>
      ) : null}
    </BottomSheet>
  );
}

/**
 * HZ-11 FR-3 on a card: its badges, each its own target that opens the sheet. Drawn beside the
 * card's link and never inside it, so a tap on a badge does not open the profile.
 */
export function CardBadgeRow({ badges, name }: { badges: readonly TrustBadge[]; name: string }) {
  const [open, setOpen] = useState<TrustBadge | null>(null);
  return (
    <View style={styles.row} testID="card-badges">
      {badges.map((b) => (
        <Pressable
          key={b.code}
          accessibilityRole="button"
          accessibilityLabel={`${b.label}, badge for ${name}`}
          accessibilityHint="Says what it means"
          onPress={() => setOpen(b)}
          hitSlop={{ top: space[2], bottom: space[2] }}
          style={({ pressed }) => [styles.badge, pressed && styles.pressed]}
        >
          <Text variant="caption" tone="secondary" style={styles.label}>
            {b.label}
          </Text>
          <Icon name="status-info" size={size.iconSm} color={color.textTertiary} />
        </Pressable>
      ))}
      <BadgeSheet badge={open} onClose={() => setOpen(null)} />
    </View>
  );
}

const styles = StyleSheet.create({
  sheet: { gap: space[8], paddingBottom: space[16] },
  row: { flexDirection: 'row', flexWrap: 'wrap', columnGap: space[16] },
  badge: {
    minHeight: size.target,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[4],
    maxWidth: '100%',
  },
  pressed: { opacity: 0.6 },
  label: { flexShrink: 1 },
});

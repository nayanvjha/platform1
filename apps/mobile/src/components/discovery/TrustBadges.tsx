import type { MyBadges, TrustBadge } from '@tatva/contracts';
import { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { ListRow } from '@/components/Display';
import { BottomSheet } from '@/components/Overlays';
import { Text } from '@/components/Text';
import { badgeDay, fetchMyBadges, useBadgesOn } from '@/lib/trust-badges';
import { space } from '@/theme';

/**
 * HZ-11 FR-3: the profile's badges; a tap says what one means and the numbers behind it. The verified
 * one is not repeated here: the row above already carries the mark, its date and its own sheet.
 */
export function ProfileBadges({ badges: held }: { badges: TrustBadge[] }) {
  const badges = held.filter((b) => b.code !== 'verified');
  const [open, setOpen] = useState<TrustBadge | null>(null);
  if (badges.length === 0) return null;
  return (
    <View>
      {badges.map((b) => (
        <ListRow key={b.code} title={b.label} onPress={() => setOpen(b)} />
      ))}
      <BottomSheet visible={open !== null} onClose={() => setOpen(null)} title={open?.label ?? ''}>
        {open ? (
          <View style={styles.sheet}>
            <Text variant="body">{open.meaning}</Text>
            {open.basis.map((line) => (
              <Text key={line.label} variant="body">
                {line.label}: {line.value}
              </Text>
            ))}
            <Text variant="small" tone="secondary">
              Given by Tatva on {badgeDay(open.granted_at)}. Badges cannot be bought.
            </Text>
          </View>
        ) : null}
      </BottomSheet>
    </View>
  );
}

/** HZ-11 FR-4: on the professional Home, what is held and how to earn the rest. */
export function MyTrustBadges({ held }: { held?: number }) {
  const on = useBadgesOn();
  const [data, setData] = useState<MyBadges | null>(null);
  const [failed, setFailed] = useState(false);
  useFocusEffect(
    useCallback(() => {
      if (on)
        fetchMyBadges()
          .then(setData)
          .catch(() => setFailed(true));
    }, [on]),
  );
  if (!on) return null;
  // `held`: last visit's height, empty until the answer. No badge is shown from an old copy.
  if (!data) return held && !failed ? <View style={{ height: held }} /> : null;
  return (
    <View style={styles.column}>
      <Text variant="label" accessibilityRole="header">
        How to earn badges
      </Text>
      {data.held.map((b) => (
        <ListRow key={b.code} title={b.label} supporting={`Held since ${badgeDay(b.granted_at)}`} />
      ))}
      {data.to_earn.map((b) => (
        <ListRow key={b.code} title={b.label} supporting={b.how} />
      ))}
      {data.removed.map((b) => (
        <ListRow
          key={b.code}
          title={b.label}
          supporting={`Removed by Tatva until ${badgeDay(b.held_until)}: ${b.reason}`}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  column: { gap: space[8], paddingHorizontal: space[16] },
  sheet: { gap: space[8], paddingBottom: space[16] },
});
